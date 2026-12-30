# Deployment

How to put the content calendar online at no cost. Allow about 30 minutes the first time.

You need three free accounts: **GitHub** (hosts the site), **Google** (holds the lead list) and **Cloudflare** (the spam check). Nothing here needs a card.

## Before you start: decide the address

A GitHub Pages address is always:

```
https://<account>.github.io/<repository>/
```

- `<account>` is the GitHub user or organisation that owns the repository. For the address to begin with `socialvert.github.io`, the repository has to belong to an account or organisation named exactly `socialvert`. A repository under any other account gets that account's name instead.
- `<repository>` can be anything. The build reads the name from GitHub, so nothing in the code needs changing. If the name you wanted is already used by another repository in the account, choose a different one, for example `content-calendar`.
- On GitHub's free plan the repository must be **public** for Pages to work. That is fine: the repository contains no secrets.

Write down the hostname, `<account>.github.io`. Steps 1 and 2 ask for it.

## Step 1. Cloudflare Turnstile

1. Sign in at <https://dash.cloudflare.com> and open **Turnstile**.
2. **Add widget**. Name it, for example, `Content Calendar`.
3. **Hostnames**: add `<account>.github.io`. Add `localhost` too if you want to test on your own computer with the real keys.
4. **Widget mode**: Managed.
5. Create it. Cloudflare shows two keys:
   - **Site key**: public. It goes into GitHub in step 3.
   - **Secret key**: private. It goes into Google Apps Script in step 2, and nowhere else.

More detail, including test keys: [SPAM_PROTECTION.md](SPAM_PROTECTION.md).

## Step 2. Google Sheet and Apps Script

Follow [GOOGLE_SHEETS_SETUP.md](GOOGLE_SHEETS_SETUP.md). In summary:

1. Create a sheet, open **Extensions > Apps Script**, paste in `apps-script/Code.gs`.
2. Add Script Properties: `TURNSTILE_SECRET` (the secret key from step 1) and `ALLOWED_HOSTNAMES` (`<account>.github.io`).
3. Run `setup` once and approve the permissions.
4. **Deploy > New deployment > Web app**, execute as **Me**, access **Anyone**.
5. Copy the web app URL ending in `/exec`.

## Step 3. GitHub

### 3a. Create the repository and enable Pages

In the GitHub website:

1. Create a new **public** repository. Do not add a README or licence; the project has its own files.
2. **Settings > Pages > Build and deployment > Source**: choose **GitHub Actions**.
3. **Settings > Secrets and variables > Actions > Variables** tab > **New repository variable**, twice:

| Name | Value |
| --- | --- |
| `VITE_APPS_SCRIPT_URL` | The `/exec` URL from step 2 |
| `VITE_TURNSTILE_SITE_KEY` | The **site** key from step 1 |

Use the **Variables** tab, not Secrets. Both values are public by nature: they are compiled into the JavaScript that every visitor downloads. Do **not** add the Turnstile secret key to GitHub in any form.

Do 2 and 3 before the first push. If Pages is not enabled, the first run fails at "Configure Pages". If the variables are missing, the site deploys but the form says sign-up is not switched on.

### 3b. Push the project

From the project folder:

```bash
git init -b main
git add .
git commit -m "SocialVert content calendar"
git remote add origin https://github.com/<account>/<repository>.git
git push -u origin main
```

`.gitignore` already excludes `node_modules`, `dist`, `.env` files and test artifacts.

### The same with the GitHub CLI

```bash
git init -b main && git add . && git commit -m "SocialVert content calendar"
gh repo create <account>/<repository> --public --source . --remote origin
gh api --method POST repos/<account>/<repository>/pages -f build_type=workflow
gh variable set VITE_APPS_SCRIPT_URL --body "https://script.google.com/macros/s/…/exec"
gh variable set VITE_TURNSTILE_SITE_KEY --body "0x4AAAA…"
git push -u origin main
```

### What happens on push

Every push to `main` runs [.github/workflows/deploy.yml](../.github/workflows/deploy.yml):

1. Installs dependencies with `npm ci`
2. Runs the lead-endpoint tests (`npm run test:backend`); a failure stops the deployment
3. Type-checks and builds, with the base path set from the repository name
4. Publishes `dist/` to GitHub Pages

Watch it under the repository's **Actions** tab. It takes one to two minutes. The address is printed on the finished "deploy" job and shown under **Settings > Pages**.

To redeploy without a code change (for example after editing a variable): **Actions > Deploy to GitHub Pages > Run workflow**.

## Step 4. Check the live site

Do not treat the site as live until these pass on the real address.

| # | Check | Expected |
| --- | --- | --- |
| 1 | Open the site address | The purple "Let's Build Your Content Calendar." page, styled, no blank screen |
| 2 | Look at the form | A Cloudflare widget appears above the button and shows success. No amber "Sign-up isn't switched on yet" box. |
| 3 | Open the `/exec` URL in a private window | `{"ok":true,"service":"socialvert-content-calendar-leads"}`, not a Google sign-in page |
| 4 | Submit the form with a real email of your own | You land on the dashboard with your name |
| 5 | Open the Google Sheet | One new row with your details, "Consented", "Accepted" |
| 6 | Add a calendar entry, then refresh the page | The entry is still there |
| 7 | Look at the sheet again | Still one row. Nothing about the calendar entry. |
| 8 | Open the site in a private window and sign up with the **same** email | You get in, and the sheet still has one row for that email |
| 9 | Open the site on a phone | Layout fits, bottom navigation works, you see the sign-up form (a separate, empty workspace) |
| 10 | In the Apps Script editor, open **Executions** | Completed runs, no failures |

If check 2 or 4 fails, see Troubleshooting below. After the checks pass, delete your test rows from the sheet if you do not want them in the lead list.

## Updating the site

Commit and push to `main`. The workflow redeploys. Visitors' calendars are unaffected by a redeploy, because they live in each visitor's browser, keyed to the site address.

Changing the **address** (a new repository name, a different account, or a custom domain) is different: browsers treat it as a new site, so existing visitors will not see their old calendar at the new address. Decide the address before promoting the link.

## Custom domain (optional)

To serve the calendar from, say, `calendar.example.com`:

1. At your DNS provider, add a `CNAME` record for `calendar` pointing to `<account>.github.io`.
2. **Settings > Pages > Custom domain**: enter the domain, save, wait for the check, then tick **Enforce HTTPS**.
3. Add the new hostname to the Turnstile widget (Cloudflare) and to `ALLOWED_HOSTNAMES` (Apps Script).
4. Run the workflow again. The base path becomes `/` automatically.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Workflow fails at "Configure Pages" | Pages is not enabled. **Settings > Pages > Source: GitHub Actions**, then re-run. |
| Workflow fails at "Test the lead endpoint logic" | A change to `apps-script/Code.gs` broke a rule. Run `npm run test:backend` locally to see which. |
| Blank page, 404s for `.js` / `.css` in the browser console | The site was built for a different path. Make sure it was built by the workflow, not uploaded by hand from a local `dist/`. |
| "Sign-up isn't switched on yet" | One or both repository variables are missing or misspelt, or were added after the last build. Fix them, then run the workflow again. |
| Turnstile shows an error instead of a checkbox | The site's hostname is not in the widget's hostname list in Cloudflare, or the site key is wrong. |
| "The spam check didn't pass" on every attempt | Site key and secret are from different widgets, the secret in Script Properties is wrong, or `ALLOWED_HOSTNAMES` does not contain the site's hostname. |
| "We couldn't reach the server" | The Apps Script deployment is not set to access **Anyone**, or the URL variable is wrong. Repeat check 3. |
| The form works but no row appears | Look at **Executions** in Apps Script. If the email was already in the sheet, no new row is the intended result. |
| You changed `Code.gs` in Google and nothing changed | Deploy a **new version** of the existing deployment. See [GOOGLE_SHEETS_SETUP.md](GOOGLE_SHEETS_SETUP.md). |
| You created a *new* Apps Script deployment and sign-up broke | A new deployment has a new URL. Update `VITE_APPS_SCRIPT_URL` and run the workflow. |

## What it costs

| Service | Plan | Limit that matters here |
| --- | --- | --- |
| GitHub Pages | Free, public repository | Soft limits of 100 GB bandwidth a month and 1 GB site size. The built site is under 1 MB. |
| GitHub Actions | Free for public repositories | None in practice |
| Google Apps Script and Sheets | Free with a Google account | Daily quotas. See [SPAM_PROTECTION.md](SPAM_PROTECTION.md). |
| Cloudflare Turnstile | Free plan | No charge per challenge |

Providers change their limits. Check their current pages if the calendar becomes popular.
