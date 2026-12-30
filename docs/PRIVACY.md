# Privacy

Two parts: the notice visitors see, and what Socialvert takes on by running this tool.

## The notice shown to visitors

This text appears at the top of the in-app privacy page:

> Your calendar entries are stored locally in your browser. Socialvert does not receive your calendar content. Your onboarding information, including your name, email and social media account details, is submitted to Socialvert for lead management.

The sign-up form has no privacy box and no consent checkbox. It links to the privacy page below the form. The endpoint still requires a `consent` field, so the app sends it with every sign-up and the sheet's "Consent status" column reads "Consented" on every row. That value no longer records a choice the visitor made.

The full in-app notice (`#/privacy`, linked from the form, the sidebar and Settings) covers the points below. Its source is [src/pages/Privacy.tsx](../src/pages/Privacy.tsx).

### What stays on the visitor's device

Calendar entries (titles, captions, hashtags, notes, links, dates, statuses), content ideas and display preferences. They are saved in the browser's local storage. None of it is transmitted to Socialvert or anyone else. There is no account, no cloud copy and no synchronisation.

### What is sent to Socialvert

Once, when the sign-up form is completed:

- Full name
- Email address
- Business or brand name
- Main social media platform and the handle on it
- Any other platforms selected
- The time of sign-up

Later edits to the profile inside the app are not sent.

### What is never asked for

Social media passwords or any other login details. The tool does not connect to, post to or read from social media accounts.

### The calendar can be lost

Clearing browsing data, using a private window, switching device or browser, or a browser clearing storage for sites not visited recently all remove the calendar. Socialvert cannot restore it, because Socialvert never had it. The app repeats this on the dashboard and in Settings.

### No login, no access control

There are no accounts. Anyone who can use the same browser profile on the same device can open and change the calendar stored there. The name and email personalise the workspace; they do not protect it.

### Third parties

- **Cloudflare Turnstile** runs on the sign-up form to tell people from bots. Cloudflare processes technical information about the visitor's browser and connection, such as the IP address.
- **Google** receives the sign-up details through Apps Script and stores them in Google Sheets on Socialvert's behalf.
- **GitHub** serves the site's files and, like any web host, sees the IP addresses that request them.

The app has no advertising trackers, no analytics and sets no cookies of its own.

### Visitors' choices

Visitors can delete the calendar and profile from their browser under **Settings > Your data**. To see, correct or delete the sign-up details Socialvert holds, they contact Socialvert.

## Where each piece of data lives

| Data | Visitor's browser | Google Sheet | Cloudflare | GitHub |
| --- | --- | --- | --- | --- |
| Calendar entries, ideas | Yes | No | No | No |
| Preferences, workspace ID | Yes | No | No | No |
| Name, email, brand, platform, handle | Yes | Yes | No | No |
| Time of sign-up | Yes | Yes | No | No |
| Turnstile token | Briefly | No (verified, not stored) | Yes | No |
| IP address and browser details | | No (Apps Script does not expose them) | Yes | Yes (server logs) |

The workspace ID is a random value created in the browser. It is not sent to Socialvert and does not appear in the sheet, so a lead row cannot be linked to a browser.

## How "Socialvert does not receive your calendar content" is enforced

- One function, in [src/lib/leads.ts](../src/lib/leads.ts), makes the app's only network request, and its payload lists each field.
- The Apps Script endpoint refuses any request containing a field it does not expect.
- The built site carries a Content-Security-Policy that limits connections to the site itself, Cloudflare and Google Apps Script.
- Fonts and icons are served from the site, not from a third party.
- The browser tests record all traffic and fail if calendar text or the workspace ID appears in any request, or if any request is made after sign-up.

## What Socialvert takes on as the operator

This section is practical guidance, not legal advice. Which laws apply depends on where Socialvert and its visitors are.

1. **You hold personal data.** The lead sheet contains names and email addresses. Share it only with people who need it, and keep the owning Google account secure with two-step verification.
2. **Use it for what the policy says.** The privacy page tells visitors their details are used to manage the registration and to contact them about Socialvert's services. Visitors are not asked to tick a box, and some laws require that before marketing email is sent. Selling or passing the list on is outside what the policy says.
3. **Honour requests.** When someone asks what you hold, or asks for correction or deletion, do it in the sheet. Deleting the row is enough; no copy exists elsewhere in this system. Every marketing email should offer a way to opt out.
4. **Give people a way to reach you.** The in-app notice says "contact Socialvert through its official channels". Replace that sentence in [src/pages/Privacy.tsx](../src/pages/Privacy.tsx) with a specific email address or page before promoting the tool.
5. **Decide how long to keep leads** and remove rows you no longer need.
6. **Link your main privacy policy** if Socialvert has one, and mention this tool in it.
7. **Keep the promise when changing the code.** Adding analytics, a tracking pixel, cloud sync or any new field to the sign-up payload would make the notice untrue. Update the notice and this document first, or do not make the change.
8. **Do not add a password or access code** and describe it as protection. On a static site it would not be.
