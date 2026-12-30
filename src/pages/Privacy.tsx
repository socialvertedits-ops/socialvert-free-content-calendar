import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/Layout';
import { turnstileEnabled, usesLeadWebhook } from '../lib/config';

const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: 'What stays on your device',
    body: (
      <>
        <p>
          Everything you create in the calendar is saved in your browser's local storage on the device you
          are using. That includes calendar entries (titles, captions, hashtags, notes, links, dates and
          statuses), content ideas, content pillars, campaigns and your display preferences.
        </p>
        <p>
          None of it is transmitted to SocialVert or to anyone else. There is no account, no cloud copy and
          no synchronisation between devices.
        </p>
      </>
    ),
  },
  {
    title: 'What is sent to SocialVert',
    body: (
      <>
        <p>When you complete the sign-up form, and only then, these details are sent to SocialVert once:</p>
        <ul>
          <li>Your full name</li>
          <li>Your email address</li>
          <li>Your business or brand name</li>
          <li>Your main social media platform and your username or handle on it</li>
          <li>Any other platforms you selected</li>
          <li>The fact that you gave consent, and the time of submission</li>
        </ul>
        <p>
          They are stored in a Google Sheet owned by SocialVert and used for lead management, which means
          SocialVert may contact you about its services. Changes you later make to your profile inside the
          app are not sent.
        </p>
      </>
    ),
  },
  {
    title: 'What we never ask for',
    body: (
      <p>
        We never ask for your social media passwords or any other login details. This tool does not connect
        to, post to or read from your social media accounts. Platform names shown in the app are labels you
        chose, nothing more.
      </p>
    ),
  },
  {
    title: 'Your calendar can be lost',
    body: (
      <>
        <p>Because the calendar lives only in your browser:</p>
        <ul>
          <li>Clearing your browsing data or site data deletes it.</li>
          <li>Private or incognito windows forget it when closed.</li>
          <li>It will not appear on another device or in another browser.</li>
          <li>Some browsers remove stored data from sites you have not visited for a while.</li>
          <li>SocialVert cannot recover it, because SocialVert never had it.</li>
        </ul>
      </>
    ),
  },
  {
    title: 'No login, no access control',
    body: (
      <p>
        This is a free tool without accounts. It does not provide secure sign-in or multi-user access
        control. Anyone who can use your browser profile on your device can open and change the calendar
        stored there. Your name and email personalise the workspace; they do not protect it.
      </p>
    ),
  },
  {
    title: 'Spam protection and third parties',
    body: (
      <>
        <p>
          {turnstileEnabled &&
            'The sign-up form uses Cloudflare Turnstile to tell people from bots. To do that, Cloudflare processes technical information about your browser and connection, such as your IP address, when the form loads. '}
          {usesLeadWebhook
            ? "The form is sent to SocialVert's automation server, which adds the sign-up details to SocialVert's lead list."
            : "The form is received by Google Apps Script and stored in Google Sheets, so Google processes the sign-up details on SocialVert's behalf."}
        </p>
        <p>
          The app does not use advertising trackers, analytics scripts or tracking cookies. After sign-up,
          using the calendar makes no further requests that carry your data.
        </p>
      </>
    ),
  },
  {
    title: 'Your choices',
    body: (
      <p>
        You can delete the calendar and profile from your browser at any time under Settings, Your data. To
        ask what sign-up details SocialVert holds about you, or to have them corrected or deleted, contact
        SocialVert through its official channels.
      </p>
    ),
  },
];

export function Privacy({ standalone }: { standalone: boolean }) {
  const content = (
    <article className="mx-auto w-full max-w-3xl">
      {standalone && (
        <a
          href="#/dashboard"
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to sign-up
        </a>
      )}
      <h1 className="text-2xl font-extrabold md:text-[28px]">Privacy notice</h1>
      <p className="mt-1 text-sm text-ink-500">SocialVert Content Calendar</p>

      <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50 p-5">
        <p className="text-[15px] leading-relaxed font-medium text-brand-950">
          Your calendar entries are stored locally in your browser. SocialVert does not receive your
          calendar content. Your onboarding information, including your name, email and social media
          account details, is submitted to SocialVert for lead management.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        {SECTIONS.map((section) => (
          <section key={section.title} className="card p-5 md:p-6">
            <h2 className="text-base font-bold">{section.title}</h2>
            <div className="mt-2 space-y-3 text-sm leading-relaxed text-ink-700 [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-5">
              {section.body}
            </div>
          </section>
        ))}
      </div>
    </article>
  );

  if (!standalone) return content;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-ink-200/70 bg-white px-4 py-4 md:px-8">
        <a href="#/dashboard" aria-label="SocialVert Content Calendar">
          <Logo />
        </a>
      </header>
      <main className="px-4 py-8 md:px-8 md:py-12">{content}</main>
    </div>
  );
}
