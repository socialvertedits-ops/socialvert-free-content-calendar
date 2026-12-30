# SocialVert Content Calendar

A free social media content calendar from SocialVert. Anyone can open it, tell us who they are, and start planning posts. There is no account, no password and no paid backend.

- **The calendar lives in the visitor's browser.** Entries, ideas, pillars and campaigns are saved in `localStorage` and are never sent anywhere.
- **Only the sign-up details reach SocialVert.** Name, email, brand, platform and handle go to a Google Sheet through a Google Apps Script endpoint, once, with consent.
- **It costs nothing to run.** Static files on GitHub Pages, a Google Sheet, Apps Script and the free tier of Cloudflare Turnstile.

## How it fits together

```
 Visitor's browser                                   SocialVert
┌────────────────────────────────────┐
│ React app (static files from       │   sign-up form only, once
│ GitHub Pages)                      │ ───────────────────────────►  Google Apps Script  ──►  Google Sheet
│                                    │   name, email, brand,          (validates, verifies      "Leads" tab
│ localStorage                       │   platform, handle,            Turnstile with the
│  ├─ profile + workspace id         │   consent, Turnstile token     secret, rate-limits,
│  ├─ calendar entries               │                                de-duplicates)
│  ├─ ideas, pillars, campaigns      │                                       │
│  └─ preferences                    │                                       ▼
│      (never leaves the device)     │                              Cloudflare siteverify
└────────────────────────────────────┘
```

## Features

| Area | What is included |
| --- | --- |
| Onboarding | "Let's Build Your Content Calendar." form, validation, consent, Turnstile, retry without losing input |
| Dashboard | Welcome with name and brand, platform labels, total / upcoming / published / in-progress counts, weekly overview, up next |
| Calendar | Month, week and list views, previous / next / today, add, edit, delete, duplicate, drag-and-drop rescheduling (mouse and touch), platform filter, status filter, search |
| Content item | Title, platform, format, date, time, caption, hashtags, creative notes, reference links, status, optional pillar and campaign |
| Ideas | Capture ideas, then schedule them onto the calendar |
| Pillars | Themes with colour and share-of-calendar |
| Campaigns | Goal, dates, linked content and progress |
| Settings | Profile, default view, week start, time format, delete all local data |
| Responsive | Sidebar on desktop, top bar and bottom navigation on phones and tablets, bottom-sheet forms |

Formats: Reel, Carousel, Static image, Story, Short-form video, Long-form video, Other.
Statuses: Idea, In Progress, Ready, Published.

## What this tool is not

- **It is not secure multi-user software.** There is no login. A name and an email personalise the workspace; they do not protect it. Anyone who can use the same browser profile on the same device can open the calendar stored there. A client-side password or access code would not change that, so none is offered.
- **It is not a backup.** Clearing browser data, private browsing, or switching device or browser means the calendar is gone. SocialVert cannot restore it because SocialVert never had it. The app says this on the dashboard, in Settings and in the privacy notice.
- **It does not connect to social media accounts** and never asks for their passwords.

## Run it locally

Requires Node 20 or newer.

```bash
npm install
npm run dev
```

With no `.env.local`, the dev server runs in **development mode**: the form works but nothing is submitted, so you can explore the app straight away.

To exercise the real sign-up flow locally, without touching Google:

```bash
cp .env.example .env.local
# set VITE_APPS_SCRIPT_URL=http://localhost:8787/exec in .env.local
npm run mock:endpoint     # terminal 1: the real Code.gs with an in-memory sheet
npm run dev               # terminal 2
```

The mock endpoint runs `apps-script/Code.gs` unmodified and verifies tokens with Cloudflare's real API using Cloudflare's published test keys. View what the "sheet" received at <http://localhost:8787/__rows>.

## Configuration

Two build-time values, both **public** (they are compiled into the JavaScript every visitor downloads):

| Variable | What it is |
| --- | --- |
| `VITE_APPS_SCRIPT_URL` | The Apps Script web app URL, ending in `/exec` |
| `VITE_TURNSTILE_SITE_KEY` | The Cloudflare Turnstile **site** key |

The Turnstile **secret** key is not a build value. It is stored only in the Apps Script project's Script Properties. Never put it in `.env` files, GitHub variables, GitHub secrets or source code.

If either value is missing in a production build, the onboarding form says sign-up is not switched on and cannot be submitted.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type-check, then production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run mock:endpoint` | Local stand-in for the Apps Script endpoint |
| `npm run test:backend` | Tests for `apps-script/Code.gs` (Node, no browser) |
| `npm run test:e2e` | Browser tests on desktop, tablet and phone sizes (needs Chrome or Edge, and internet) |
| `npm test` | Both |

## Project layout

```
apps-script/Code.gs          Lead endpoint: paste into Google Apps Script
apps-script/appsscript.json  Optional manifest with narrow permissions
src/lib/leads.ts             The only code that sends data off the device
src/lib/storage.ts           Versioned localStorage, with repair of damaged data
src/state/store.tsx          App state and auto-save
src/pages/                   Onboarding, Dashboard, Calendar, Ideas, Pillars, Campaigns, Settings, Privacy
src/components/              Layout, content editor, Turnstile widget, drag-to-reschedule
tests/                       Backend tests, mock endpoint, browser tests
.github/workflows/deploy.yml Build and publish to GitHub Pages on push to main
docs/                        Deployment, Google Sheets, spam protection, privacy
```

## Deploying

Full instructions: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. In short:

1. Create a Turnstile widget in Cloudflare ([docs/SPAM_PROTECTION.md](docs/SPAM_PROTECTION.md)).
2. Create the Google Sheet and deploy the Apps Script ([docs/GOOGLE_SHEETS_SETUP.md](docs/GOOGLE_SHEETS_SETUP.md)).
3. Push this project to a public GitHub repository, add the two repository variables, and set Pages to deploy from GitHub Actions.

The site URL is `https://<account>.github.io/<repository>/`. The base path is taken from the repository name automatically, so the repository can be called anything. For the URL to begin with `socialvert.github.io`, the repository must belong to a GitHub account or organisation named exactly `socialvert`.

## How the privacy promise is enforced

It is not only a statement in the UI:

- `src/lib/leads.ts` is the single place that makes a network request, and its payload type lists every field sent.
- The Apps Script endpoint rejects any request containing a field it does not know, so calendar content could not be stored even if someone tried to send it.
- Production builds carry a Content-Security-Policy that only allows connections to the site itself, Cloudflare Turnstile and Google Apps Script.
- Fonts and icons are bundled. There are no analytics, no tracking scripts and no cookies set by the app.
- The browser tests record every request the page makes and fail if calendar text appears in any of them, or if any request leaves the site after sign-up.

The full notice shown to visitors is in [docs/PRIVACY.md](docs/PRIVACY.md).

## Limits worth knowing

- A public Apps Script URL can be called by anyone, not only by this site. Protection is layered (Turnstile verified server-side, honeypot, validation, rate limits, duplicate detection) and its limits are documented honestly in [docs/SPAM_PROTECTION.md](docs/SPAM_PROTECTION.md).
- Apps Script has daily quotas. The defaults cap accepted leads at 500 per day; raise `DAILY_LIMIT` if needed.
- `localStorage` holds roughly 5 MB per site, which is thousands of entries. The app warns if it ever fills up.
