import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/Layout';
import { turnstileEnabled } from '../lib/config';

const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: 'Information we collect',
    body: (
      <>
        <p>When you sign up, we collect the details you enter in the form:</p>
        <ul>
          <li>Your name and email address</li>
          <li>Your business or brand name</li>
          <li>Your social media platforms and handle</li>
          <li>Your consent and the time you gave it</li>
        </ul>
        <p>We never ask for social media passwords or other login details.</p>
      </>
    ),
  },
  {
    title: 'How we use it',
    body: (
      <p>
        We use your sign-up details to manage your registration and to contact you about SocialVert's
        services. We do not sell your information. SocialVert may use service providers to process it on
        our behalf.
        {turnstileEnabled &&
          ' The sign-up form uses Cloudflare Turnstile to prevent spam, which processes technical information such as your IP address.'}
      </p>
    ),
  },
  {
    title: 'Your calendar content',
    body: (
      <p>
        Your calendar entries and content ideas are stored in your browser on this device. They are not
        sent to SocialVert. Clearing your browser data removes them, and they cannot be recovered. The
        tool has no accounts or passwords, so anyone using this browser can open the calendar.
      </p>
    ),
  },
  {
    title: 'Cookies and tracking',
    body: <p>This tool does not use advertising trackers, analytics scripts or tracking cookies.</p>,
  },
  {
    title: 'Your rights',
    body: (
      <p>
        You can delete your calendar and profile from this browser at any time in Settings. To access,
        correct or delete your sign-up details, contact SocialVert through its official channels.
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
      <h1 className="text-2xl font-extrabold md:text-[28px]">Privacy Policy</h1>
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
