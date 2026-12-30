# Google Sheets and Apps Script setup

This sets up where sign-ups (leads) are stored. It takes about ten minutes and needs a Google account. Do it signed in as the account that should **own the lead list**, because the script runs as that account.

You will end with one URL (ending in `/exec`) to give to the website.

## What ends up in the sheet

One row per new lead, in a tab called `Leads`. The script creates the tab and the header row itself the first time it runs.

| Column | Example |
| --- | --- |
| Timestamp | 2026-01-15 12:00:00 |
| Full name | Jordan Lee |
| Email | jordan@example.com |
| Brand name | Lee Studio |
| Social media platform | Instagram |
| Social media handle | @leestudio |
| Secondary platforms | TikTok, YouTube |
| Consent status | Consented |
| Submission status | Accepted |

Calendar content is never written here. The website does not send it, and the script rejects any request that contains fields other than the ones above.

## 1. Create the sheet and the script

1. Go to <https://sheets.new> to create a blank spreadsheet. Name it, for example, `SocialVert Content Calendar Leads`.
2. In the menu choose **Extensions > Apps Script**. A code editor opens in a new tab.
3. Delete everything in the editor, then paste the full contents of [`apps-script/Code.gs`](../apps-script/Code.gs).
4. Click the save icon. Name the project, for example, `Content Calendar Leads`.

Creating the script from inside the sheet "binds" it to that sheet, so no sheet ID is needed.

## 2. Add the Script Properties

Script Properties are private settings stored with the script. This is where the Turnstile secret lives.

1. In the Apps Script editor, click the gear icon, **Project Settings**.
2. Scroll to **Script Properties** and click **Add script property** for each of these:

| Property | Required | Value |
| --- | --- | --- |
| `TURNSTILE_SECRET` | Yes, unless `TURNSTILE_MODE` is `off` | The Turnstile **secret** key from Cloudflare (see [SPAM_PROTECTION.md](SPAM_PROTECTION.md)) |
| `TURNSTILE_MODE` | No | Set to `off` to accept sign-ups **without** the Cloudflare check. Weaker protection; see [SPAM_PROTECTION.md](SPAM_PROTECTION.md#running-without-cloudflare-turnstile). |
| `ALLOWED_HOSTNAMES` | Recommended | The site's hostname, for example `socialvert.github.io`. Several are separated with commas. |
| `DAILY_LIMIT` | No | Maximum new leads accepted per day. Default `500`. |
| `SHEET_ID` | No | Only if the script is *not* bound to the sheet. The long ID from the sheet's URL. |

3. Click **Save script properties**.

If `TURNSTILE_SECRET` is missing and `TURNSTILE_MODE` is not `off`, the script refuses every submission. That is deliberate: it never accepts leads without the spam check.

`ALLOWED_HOSTNAMES` makes the script reject Turnstile tokens that were solved on a different website. Leave it unset while testing with Cloudflare's test keys, because test tokens report the hostname `example.com`.

## 3. Run the setup check once

1. Back in the **Editor**, pick the function `setup` in the dropdown next to **Debug**, then click **Run**.
2. Google asks for permission the first time. Choose your account. On the "Google hasn't verified this app" screen click **Advanced**, then **Go to (project name)**, then **Allow**. This screen appears for every personal script; you are granting your own script access to your own sheet.
3. Open **Execution log**. It should say `Sheet ready: "Leads" with 1 row(s).` and `Configuration looks complete.` If it lists something to fix, fix it and run `setup` again.

The permissions requested are: view and manage spreadsheets, and connect to an external service (the call to Cloudflare).

## 4. Deploy as a web app

1. Click **Deploy > New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Set:
   - **Description**: `v1`
   - **Execute as**: **Me**
   - **Who has access**: **Anyone**
4. Click **Deploy**, then copy the **Web app URL**. It looks like
   `https://script.google.com/macros/s/AKfy…/exec`

"Anyone" is required because visitors are not signed in to Google. It means the URL is public, which is why the script checks everything it receives. See [SPAM_PROTECTION.md](SPAM_PROTECTION.md).

Give this URL to the website as `VITE_APPS_SCRIPT_URL` (see [DEPLOYMENT.md](DEPLOYMENT.md)). The URL is not a secret.

## 5. Check that it responds

Open the `/exec` URL in a browser. You should see:

```json
{"ok":true,"service":"socialvert-content-calendar-leads"}
```

From a terminal, a deliberately incomplete request should be refused:

```bash
curl -L -H "Content-Type: text/plain" -d '{"fullName":"Test"}' "PASTE_THE_EXEC_URL_HERE"
# {"ok":false,"code":"invalid"}
```

A real row only appears after a submission from the website with a valid Turnstile token.

## Changing the script later

Editing the code does **not** change what is live. After any change:

1. **Deploy > Manage deployments**
2. Click the pencil icon on the existing deployment
3. **Version**: **New version**, then **Deploy**

Doing it this way keeps the same URL. Choosing "New deployment" instead creates a different URL, and the website would have to be rebuilt with it.

## Optional: narrower permissions

By default Google grants the script access to all of the account's spreadsheets. To restrict it to only the sheet it is bound to:

1. **Project Settings** > tick **Show "appsscript.json" manifest file in editor**
2. Replace the contents of `appsscript.json` with [`apps-script/appsscript.json`](../apps-script/appsscript.json)
3. Run `setup` again to re-approve, then deploy a new version

Do not do this if you use `SHEET_ID`, because opening a sheet by ID needs the broader permission.

## Response codes

The script always answers with HTTP 200 and a small JSON body (Apps Script cannot set status codes).

| Body | Meaning |
| --- | --- |
| `{"ok":true}` | Accepted. Also returned when the email was already on the list, so the reply cannot be used to probe which emails are known. |
| `{"ok":false,"code":"invalid"}` | Malformed, oversized, unknown fields, failed validation, or no consent |
| `{"ok":false,"code":"captcha_failed"}` | Cloudflare did not confirm the Turnstile token |
| `{"ok":false,"code":"cooldown"}` | Same email accepted less than 60 seconds ago |
| `{"ok":false,"code":"rate_limited"}` | Too many requests in the last minute, or too many verifications today |
| `{"ok":false,"code":"daily_limit"}` | The day's limit of accepted leads was reached |
| `{"ok":false,"code":"busy"}` | Could not get exclusive access to the sheet within 10 seconds |
| `{"ok":false,"code":"server_misconfigured"}` | `TURNSTILE_SECRET` is not set |
| `{"ok":false,"code":"server_error"}` | Unexpected error. Details are in **Executions** in the Apps Script editor. |

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| The site says "couldn't reach the server" | Deployment access is not "Anyone", the URL is wrong, or the script threw before answering. Open the `/exec` URL in a private window: you should see the JSON above, not a Google sign-in page. |
| Every submission says the spam check didn't pass | Wrong secret, a site key and secret from different widgets, or `ALLOWED_HOSTNAMES` does not include the site's hostname |
| "Sign-up is temporarily unavailable" | `TURNSTILE_SECRET` is missing |
| Changes to the code have no effect | A new version was not deployed (see "Changing the script later") |
| No rows, no errors | Look at **Executions** in the Apps Script editor for the reason each request was refused |

## Looking after the lead list

- Share the spreadsheet only with people who need the leads. It contains personal data.
- You can sort, filter and add your own columns **to the right** of the existing ones. Keep the first nine columns and the `Leads` tab name as they are; duplicate detection reads the Email column (column C).
- To remove someone on request, delete their row.
