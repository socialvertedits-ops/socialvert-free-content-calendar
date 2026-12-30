# Spam protection

The sign-up form is public and the endpoint behind it is public. This document explains what stops fake and repeated submissions, how to configure it, and where the protection ends.

## The short version

- Every check that matters runs **in Google Apps Script**, on Google's servers. The browser also validates the form, but only to help genuine visitors; the server trusts none of it.
- The Cloudflare Turnstile **secret** exists in exactly one place: the Script Properties of the Apps Script project. It is not in the repository, not in GitHub, not in the website.
- There is no shared password between the website and the script. Anything shipped in a static site can be read by anyone, so such a "secret" would protect nothing.

## What happens to a submission

The script handles each request in this order and stops at the first failure. Cheap checks come first so that junk costs almost nothing.

| # | Check | On failure |
| --- | --- | --- |
| 1 | Body is present and at most 4,096 characters | `invalid` |
| 2 | Fewer than 60 requests reached the script in the last minute | `rate_limited` |
| 3 | Body is one flat JSON object with only the expected field names | `invalid` |
| 4 | The hidden honeypot field is empty | Replies `ok` and stores nothing |
| 5 | Every field is valid: types, lengths, email format, known platform, consent is `true`, no markup or links in text fields | `invalid` |
| 6 | The same email was not handled in the last 60 seconds | `cooldown` |
| 7 | Today's limit of accepted leads (default 500) is not used up | `daily_limit` |
| 8 | `TURNSTILE_SECRET` is configured | `server_misconfigured` (fails closed) |
| 9 | Fewer than 30 Turnstile verifications in the last minute, and fewer than 5,000 today | `rate_limited` |
| 10 | Cloudflare confirms the Turnstile token, for the expected action, from an allowed hostname | `captcha_failed` |
| 11 | The script gets exclusive access to the sheet within 10 seconds | `busy` |
| 12 | The email is not already in the sheet | Replies `ok` and adds no row |
| 13 | One row is appended and today's counter goes up by one | |

## The twelve measures

| Requirement | Where it is done |
| --- | --- |
| 1. Turnstile challenge before submission | [src/components/Turnstile.tsx](../src/components/Turnstile.tsx). The form will not send a request until the widget has returned a token; it asks the visitor to complete the check instead. |
| 2. Server-side Turnstile verification | `verifyTurnstile_` in [apps-script/Code.gs](../apps-script/Code.gs) calls Cloudflare's `siteverify` and also checks the token's action and hostname. |
| 3. Secret in Script Properties | Read from `TURNSTILE_SECRET` at request time. |
| 4. Secret never in frontend code | The website only knows the site key. The browser tests search the built files for the secret and fail if it is found. |
| 5. Hidden honeypot | A `website` field that people cannot see or tab to. Bots that fill it get a fake success and no row. |
| 6. Email format | Checked in the browser and again in the script with the same rule. |
| 7. Payload size | 4,096 characters for the whole body, plus a limit on every field. |
| 8. Duplicate emails | Exact-match search of the Email column inside a lock, so two simultaneous requests cannot both be written. |
| 9. Cooldown | 60 seconds per email after it was handled. The form shows a countdown. |
| 10. Daily limit | `DAILY_LIMIT` accepted leads per day, counted in Script Properties, reset at midnight in the script's time zone. |
| 11. Malformed and suspicious requests | Unknown fields, wrong types, control characters, `<`, `>` and `://` in text fields are refused. Values that start with `=`, `+`, `-` or `@` are stored as plain text so they cannot run as spreadsheet formulas. |
| 12. Accidental double submission | The button is disabled and shows a spinner while a request is in flight; the token is single-use and is reset after any failure. |

Two further properties:

- **Same answer for new and existing emails.** A duplicate gets `ok`, exactly like a new lead, so the endpoint cannot be used to test which addresses are on the list.
- **Failures do not start the cooldown.** A visitor whose spam check failed, or who hit a busy moment, can retry at once.

## Setting up Turnstile

1. In the Cloudflare dashboard open **Turnstile > Add widget**.
2. **Hostnames**: the site's hostname only, for example `<account>.github.io`. Add `localhost` for local testing with real keys.
3. **Widget mode**: Managed. Most visitors see a brief "Verifying…" and no puzzle.
4. Copy the **site key** into the GitHub repository variable `VITE_TURNSTILE_SITE_KEY`.
5. Copy the **secret key** into the Apps Script property `TURNSTILE_SECRET`.
6. Set the Apps Script property `ALLOWED_HOSTNAMES` to the same hostname(s), separated by commas.

`ALLOWED_HOSTNAMES` matters. Without it, a token solved on any site that uses your site key would be accepted. Cloudflare's own hostname list already limits where the widget runs; this is a second check on your side.

### Test keys

Cloudflare publishes keys for automated testing. This project's tests use them.

| Key | Value | Behaviour |
| --- | --- | --- |
| Site key | `1x00000000000000000000AA` | Always passes, visible widget |
| Secret key | `1x0000000000000000000000000000000AA` | Always passes |
| Secret key | `2x0000000000000000000000000000000AA` | Always fails |

Tokens from the test site key report the hostname `example.com`, so leave `ALLOWED_HOSTNAMES` unset while using them. **Never use test keys on the live site**: the "always passes" secret accepts anything.

## Settings you can change

| Setting | Where | Default |
| --- | --- | --- |
| `DAILY_LIMIT` | Script Property | 500 accepted leads per day |
| `ALLOWED_HOSTNAMES` | Script Property | Not set (any hostname accepted) |
| `MAX_REQUESTS_PER_MINUTE` | `CONFIG` in `Code.gs` | 60 |
| `MAX_VERIFICATIONS_PER_MINUTE` | `CONFIG` in `Code.gs` | 30 |
| `MAX_VERIFICATIONS_PER_DAY` | `CONFIG` in `Code.gs` | 5,000 |
| `EMAIL_COOLDOWN_SECONDS` | `CONFIG` in `Code.gs` | 60 |
| `MAX_BODY_CHARS` | `CONFIG` in `Code.gs` | 4,096 |

Script Properties take effect immediately. Changes to `Code.gs` need a new version of the deployment.

## Limits of a public Apps Script endpoint

Be clear-eyed about these. None of them can be fixed without a paid service or a server, which this project deliberately avoids.

1. **Anyone can call the URL.** It is in the site's JavaScript. Hiding it is not possible and not relied on. What stops abuse is that a row is only written after Cloudflare confirms a fresh, single-use token.
2. **The script cannot see the caller's IP address.** Apps Script does not provide it. So there is no per-visitor rate limit. All rate limits are global or per email.
3. **Global limits can be used against you.** Someone who sends a flood of junk can use up the per-minute allowance, and real visitors arriving in that minute are told to try again shortly. Someone willing to solve Turnstile repeatedly with different made-up emails could add junk rows up to `DAILY_LIMIT` and block real sign-ups for the rest of that day. Turnstile makes this slow and costly, not impossible.
4. **Turnstile is not perfect.** It stops ordinary bots. Paid solving services and determined people can get through. A person can always type a false name and somebody else's email address; nothing here verifies that the email belongs to the visitor (that would need sending email, which is another quota and another system).
5. **Every request starts a script run, even junk.** Rejected requests are cheap but not free, and they count toward Google's limits on simultaneous runs.
6. **Rate-limit counters are approximate.** The per-minute counters live in Apps Script's cache, which is not atomic. Under heavy parallel load a few extra requests can slip past a counter. The duplicate check and the daily cap are exact, because they run inside a lock.
7. **Apps Script always answers HTTP 200.** Outcomes are in the JSON body. Monitoring tools that only look at status codes will not notice refusals.
8. **Google can throttle or pause a script** that behaves abusively from its point of view, and can change quotas without notice. There is no uptime guarantee on the free tier.
9. **No email enumeration, but no feedback either.** Because duplicates and honeypot hits get the same answer as success, a genuine visitor who signs up twice is not told "you are already on the list". That is intended.

## Google Apps Script quotas

Figures for a free Google account, with Google Workspace in brackets, as published by Google at the time of writing. **Check the current values** at <https://developers.google.com/apps-script/guides/services/quotas>; Google changes them.

| Quota | Free (Workspace) | How this script uses it |
| --- | --- | --- |
| URL Fetch calls per day | 20,000 (100,000) | One per Turnstile verification. Capped by the script at 5,000 a day. |
| Properties read/write per day | 50,000 (500,000) | Up to two reads and one write per submission that passes validation. Junk that fails earlier checks uses none. |
| Simultaneous executions per user | 30 | Each request is one execution for well under a second, longer when it calls Cloudflare. A burst above this gets errors from Google, and the site shows "couldn't reach the server, try again". |
| Run time per execution | 6 minutes | Not a factor. A request takes about a second. |
| Spreadsheet size | 10 million cells | Nine cells per lead. Not a factor. |

Quotas reset roughly every 24 hours. If one is used up, the script throws, the visitor sees a retry message with their details intact, and the cause appears under **Executions** in the Apps Script editor.

With the defaults, the script cannot use more than a quarter of the free URL Fetch quota in a day, whatever is thrown at it.

## If the form is being abused

Work down this list. The first two take a minute and need no code.

1. **Look at Executions** in the Apps Script editor to see the volume and which refusal codes are being logged.
2. **Lower `DAILY_LIMIT`** in Script Properties to a little above a normal day's sign-ups. It applies at once.
3. **Tighten the widget in Cloudflare**: confirm the hostname list contains only your site, and consider switching the widget mode to one that always shows an interactive check.
4. **Check `ALLOWED_HOSTNAMES`** is set.
5. **Rotate the Turnstile secret** if it may have been exposed (below).
6. **Pause sign-ups entirely**: **Deploy > Manage deployments**, archive the deployment. The site then tells visitors it cannot reach the server. Existing visitors keep using their calendars, which never needed the endpoint. To resume, create a new deployment and update `VITE_APPS_SCRIPT_URL`.
7. **Clean the sheet**: delete junk rows. They do not affect anything else.

## Rotating the Turnstile secret

1. Cloudflare dashboard > **Turnstile** > the widget > **Settings** > rotate the secret key.
2. Paste the new secret into the `TURNSTILE_SECRET` Script Property and save.

No redeploy is needed on either side: the script reads the property on each request, and the site key does not change.

## How this was tested

- `npm run test:backend` runs the real `Code.gs` in Node with Google's services replaced by in-memory stand-ins and Cloudflare simulated. Its 31 tests cover the checks in the tables above, including the failure paths (Cloudflare outage, missing secret, busy sheet).
- `npm run test:e2e` drives a real browser against the built site and a local stand-in for the endpoint that runs the same `Code.gs` and calls Cloudflare's **real** verification API with the test keys.

Neither test touches a real Google Sheet or a real Apps Script deployment. Those are checked by hand after deployment: see step 4 of [DEPLOYMENT.md](DEPLOYMENT.md).

## Running without Cloudflare Turnstile

The Cloudflare check can be switched off, for example to launch before a Cloudflare account exists.

- **In Apps Script:** add the Script Property `TURNSTILE_MODE` with the value `off`. `TURNSTILE_SECRET` and `ALLOWED_HOSTNAMES` are then not needed.
- **On the website:** leave the repository variable `VITE_TURNSTILE_SITE_KEY` unset. The form then shows no widget and sends no token.

Only the script's owner can switch it off; nothing a visitor sends changes it. If the website has no site key but the script still requires Turnstile, every sign-up is refused.

What still protects the sheet in this mode: the payload size limit, the unknown-field check, field validation, the honeypot, duplicate-email detection, the per-email cooldown, the 60 requests per minute limit and the daily limit.

What is lost: nothing checks that a real browser filled in the form. A script can post made-up but valid-looking sign-ups straight to the endpoint until the daily limit is reached (500 by default). Consider a lower `DAILY_LIMIT` while Turnstile is off, and switch Turnstile on before promoting the site widely. To switch it on, delete `TURNSTILE_MODE`, add `TURNSTILE_SECRET` and `ALLOWED_HOSTNAMES`, set `VITE_TURNSTILE_SITE_KEY` and redeploy the site.

## Sending sign-ups to a webhook instead (for example n8n)

Set the repository variable `VITE_LEAD_WEBHOOK_URL` to the webhook's production URL. The site then posts each sign-up there as ordinary form fields and does not use Apps Script or Turnstile.

Fields sent: `submittedAt`, `fullName`, `email`, `brandName`, `platform`, `handle`, `secondaryPlatforms`, `consent`, `source`. Calendar content is never sent.

The webhook must accept `POST`, allow requests from the site's origin (CORS), and answer with any 2xx status. An answer of `{"ok": false}` is treated as a refusal.

None of the checks in this document apply in this mode. The webhook URL is public, because it is in the JavaScript every visitor downloads, so anyone can post to it. The form still validates fields and drops honeypot submissions, but that is in the browser only and a script can skip it. Duplicate detection, rate limits and validation have to be built into the workflow that receives the webhook.
