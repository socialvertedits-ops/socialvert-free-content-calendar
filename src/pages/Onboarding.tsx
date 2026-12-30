import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CalendarCheck, CircleAlert, HardDrive, Lock, Sparkles } from 'lucide-react';
import { Logo, StorageBanner } from '../components/Layout';
import { Turnstile, type TurnstileHandle } from '../components/Turnstile';
import { Button, Field, PlatformDot, cx } from '../components/ui';
import { LIMITS, PLATFORMS } from '../constants';
import { config, devSkipLeadCapture, leadCaptureConfigured } from '../lib/config';
import { submitLead } from '../lib/leads';
import { navigate } from '../lib/router';
import {
  EMPTY_ONBOARDING,
  normalizeHandle,
  validateOnboarding,
  type OnboardingErrors,
  type OnboardingValues,
} from '../lib/validation';
import { useStore } from '../state/store';
import type { PlatformId, Profile } from '../types';

const DRAFT_KEY = 'socialvert-cc:onboarding-draft';

/** Keeps a half-filled form across an accidental refresh. Session-only, this tab only. */
function loadDraft(): OnboardingValues {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return EMPTY_ONBOARDING;
    const data = JSON.parse(raw) as Partial<OnboardingValues>;
    const ids = PLATFORMS.map((p) => p.id);
    return {
      fullName: typeof data.fullName === 'string' ? data.fullName : '',
      email: typeof data.email === 'string' ? data.email : '',
      brandName: typeof data.brandName === 'string' ? data.brandName : '',
      primaryPlatform: ids.includes(data.primaryPlatform as PlatformId)
        ? (data.primaryPlatform as PlatformId)
        : '',
      handle: typeof data.handle === 'string' ? data.handle : '',
      secondaryPlatforms: Array.isArray(data.secondaryPlatforms)
        ? data.secondaryPlatforms.filter((p) => ids.includes(p))
        : [],
      consent: false,
    };
  } catch {
    return EMPTY_ONBOARDING;
  }
}

function saveDraft(values: OnboardingValues) {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...values, consent: false }));
  } catch {
    // Storage is optional here.
  }
}

function clearDraft() {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}

const FIELD_ORDER: Array<keyof OnboardingValues> = [
  'fullName',
  'email',
  'brandName',
  'primaryPlatform',
  'handle',
  'consent',
];

export function Onboarding() {
  const { actions } = useStore();
  const [values, setValues] = useState<OnboardingValues>(loadDraft);
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const [honeypot, setHoneypot] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inFlight = useRef(false);
  const turnstile = useRef<TurnstileHandle | null>(null);

  useEffect(() => saveDraft(values), [values]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const set = <K extends keyof OnboardingValues>(key: K, value: OnboardingValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };

  const toggleSecondary = (id: PlatformId) =>
    setValues((v) => ({
      ...v,
      secondaryPlatforms: v.secondaryPlatforms.includes(id)
        ? v.secondaryPlatforms.filter((p) => p !== id)
        : [...v.secondaryPlatforms, id],
    }));

  const finish = () => {
    const primary = values.primaryPlatform as PlatformId;
    const profile: Profile = {
      fullName: values.fullName.trim(),
      email: values.email.trim().toLowerCase(),
      brandName: values.brandName.trim(),
      primaryPlatform: primary,
      handle: normalizeHandle(values.handle),
      secondaryPlatforms: values.secondaryPlatforms.filter((p) => p !== primary),
      consentAt: new Date().toISOString(),
    };
    actions.startWorkspace(profile);
    clearDraft();
    navigate('dashboard');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current || cooldown > 0) return;

    const cleaned = { ...values, handle: normalizeHandle(values.handle) };
    if (cleaned.handle !== values.handle) setValues(cleaned);
    const found = validateOnboarding(cleaned);
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((key) => found[key]);
    if (firstInvalid) {
      document.getElementById(`ob-${firstInvalid}`)?.focus();
      return;
    }

    if (devSkipLeadCapture) {
      finish();
      return;
    }
    if (!leadCaptureConfigured) {
      setSubmitError('Sign-up is not available yet. Please try again later.');
      return;
    }
    if (!token) {
      setSubmitError('Please complete the spam check above, then continue.');
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const primary = cleaned.primaryPlatform as PlatformId;
    const result = await submitLead({
      fullName: cleaned.fullName.trim(),
      email: cleaned.email.trim().toLowerCase(),
      brandName: cleaned.brandName.trim(),
      platform: primary,
      handle: cleaned.handle,
      secondaryPlatforms: cleaned.secondaryPlatforms.filter((p) => p !== primary),
      consent: true,
      website: honeypot,
      turnstileToken: token,
      v: 1,
    });
    inFlight.current = false;
    setSubmitting(false);

    if (result.ok) {
      finish();
      return;
    }
    // Keep everything the visitor typed. Turnstile tokens are single-use,
    // so a new challenge is needed before the next attempt.
    setSubmitError(result.message);
    setCooldown(result.retryAfterSeconds);
    setToken(null);
    turnstile.current?.reset();
  };

  const secondaryOptions = PLATFORMS.filter((p) => p.id !== values.primaryPlatform);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 px-6 pt-8 pb-10 text-white md:px-10 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:justify-between lg:px-12 lg:py-12">
        <div
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-white/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-20 size-96 rounded-full bg-brand-400/25 blur-3xl"
          aria-hidden
        />
        <div className="relative">
          <Logo tone="light" />
        </div>
        <div className="relative mt-8 max-w-lg lg:mt-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-white/20">
            <Sparkles className="size-3.5" aria-hidden />
            Free, no account needed
          </span>
          <h1 className="mt-4 text-[32px] leading-[1.1] font-extrabold text-white md:text-5xl md:leading-[1.05]">
            Let's Build Your Content Calendar.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/80 md:text-lg">
            Plan every post, keep ideas in one place and see your week at a glance. It takes under a
            minute to set up.
          </p>
          <ul className="mt-8 hidden space-y-4 lg:block">
            {[
              {
                icon: CalendarCheck,
                title: 'Month, week and list views',
                text: 'Drag posts to reschedule them. Filter by platform or status.',
              },
              {
                icon: HardDrive,
                title: 'Your calendar stays on your device',
                text: 'Entries are saved in this browser. SocialVert never receives them.',
              },
              {
                icon: Lock,
                title: 'No passwords, ever',
                text: 'We never ask for your social media logins.',
              },
            ].map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/20">
                  <item.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold">{item.title}</span>
                  <span className="block text-sm text-white/70">{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-8 hidden text-xs text-white/60 lg:block">
          A free tool from SocialVert.
        </p>
      </section>

      {/* Form */}
      <section className="relative">
        <StorageBanner />
        <div className="mx-auto w-full max-w-xl px-4 py-8 md:px-8 lg:py-14">
          <div className="card -mt-12 p-5 md:p-8 lg:mt-0">
            <h2 className="text-xl font-extrabold md:text-2xl">Tell us about your brand</h2>
            <p className="mt-1 text-sm text-ink-500">
              We use this to personalise your workspace. All fields are required unless marked optional.
            </p>

            {devSkipLeadCapture && (
              <p className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[13px] text-sky-900">
                <strong>Development mode.</strong> No lead endpoint is configured, so nothing will be
                submitted. Add <code>.env.local</code> to test the real flow.
              </p>
            )}
            {!config.isDev && !leadCaptureConfigured && (
              <p
                role="alert"
                className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900"
              >
                <strong>Sign-up isn't switched on yet.</strong> The site owner still needs to connect the
                sign-up form. Please check back soon.
              </p>
            )}

            <form className="mt-6 space-y-5" onSubmit={submit} noValidate>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Full name" htmlFor="ob-fullName" error={errors.fullName}>
                  <input
                    id="ob-fullName"
                    name="name"
                    className="field-control"
                    value={values.fullName}
                    maxLength={LIMITS.name}
                    onChange={(e) => set('fullName', e.target.value)}
                    autoComplete="name"
                    placeholder="Jordan Lee"
                    aria-invalid={Boolean(errors.fullName)}
                    aria-describedby={errors.fullName ? 'ob-fullName-error' : undefined}
                  />
                </Field>
                <Field label="Email address" htmlFor="ob-email" error={errors.email}>
                  <input
                    id="ob-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    className="field-control"
                    value={values.email}
                    maxLength={LIMITS.email}
                    onChange={(e) => set('email', e.target.value)}
                    autoComplete="email"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="you@yourbrand.com"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'ob-email-error' : undefined}
                  />
                </Field>
              </div>

              <Field label="Business or brand name" htmlFor="ob-brandName" error={errors.brandName}>
                <input
                  id="ob-brandName"
                  name="organization"
                  className="field-control"
                  value={values.brandName}
                  maxLength={LIMITS.brand}
                  onChange={(e) => set('brandName', e.target.value)}
                  autoComplete="organization"
                  placeholder="Your brand"
                  aria-invalid={Boolean(errors.brandName)}
                  aria-describedby={errors.brandName ? 'ob-brandName-error' : undefined}
                />
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Main social platform" htmlFor="ob-primaryPlatform" error={errors.primaryPlatform}>
                  <select
                    id="ob-primaryPlatform"
                    className={cx('field-control', !values.primaryPlatform && 'text-ink-400')}
                    value={values.primaryPlatform}
                    onChange={(e) => {
                      const id = e.target.value as PlatformId | '';
                      setValues((v) => ({
                        ...v,
                        primaryPlatform: id,
                        secondaryPlatforms: v.secondaryPlatforms.filter((p) => p !== id),
                      }));
                      setErrors((er) => ({ ...er, primaryPlatform: undefined }));
                    }}
                    aria-invalid={Boolean(errors.primaryPlatform)}
                    aria-describedby={errors.primaryPlatform ? 'ob-primaryPlatform-error' : undefined}
                  >
                    <option value="" disabled>
                      Choose a platform
                    </option>
                    {PLATFORMS.map((p) => (
                      <option key={p.id} value={p.id} className="text-ink-900">
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Username or handle" htmlFor="ob-handle" error={errors.handle}>
                  <input
                    id="ob-handle"
                    name="handle"
                    className="field-control"
                    value={values.handle}
                    maxLength={200}
                    onChange={(e) => set('handle', e.target.value)}
                    onBlur={() => set('handle', normalizeHandle(values.handle))}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="@yourbrand"
                    aria-invalid={Boolean(errors.handle)}
                    aria-describedby={errors.handle ? 'ob-handle-error' : undefined}
                  />
                </Field>
              </div>

              <fieldset>
                <legend className="mb-2 text-[13px] font-semibold text-ink-800">
                  Other platforms you post on
                  <span className="ml-1.5 font-normal text-ink-400">Optional</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {secondaryOptions.map((p) => {
                    const selected = values.secondaryPlatforms.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleSecondary(p.id)}
                        className={cx(
                          'inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold ring-1 transition ring-inset md:h-9',
                          selected
                            ? 'bg-brand-600 text-white ring-brand-600'
                            : 'bg-white text-ink-700 ring-ink-200 hover:bg-ink-50 hover:ring-ink-300',
                        )}
                      >
                        <PlatformDot platform={p.id} className={selected ? 'ring-2 ring-white/70' : ''} />
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Honeypot: hidden from people, tempting to bots. */}
              <div className="absolute -left-[9999px] size-px overflow-hidden" aria-hidden="true">
                <label htmlFor="ob-website">Website (leave this empty)</label>
                <input
                  id="ob-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-4">
                <p className="flex items-center gap-2 text-[13px] font-bold text-brand-900">
                  <Lock className="size-4" aria-hidden />
                  Privacy notice
                </p>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-700" data-testid="privacy-notice">
                  Your calendar entries are stored locally in your browser. SocialVert does not receive your
                  calendar content. Your onboarding information, including your name, email and social media
                  account details, is submitted to SocialVert for lead management.
                </p>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-600">
                  We never ask for your social media password.{' '}
                  <a href="#/privacy" className="font-semibold text-brand-700 underline-offset-2 hover:underline">
                    Read the full privacy notice
                  </a>
                  .
                </p>
                <label className="mt-3 flex cursor-pointer items-start gap-3">
                  <input
                    id="ob-consent"
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0 rounded border-ink-300 accent-brand-600"
                    checked={values.consent}
                    onChange={(e) => set('consent', e.target.checked)}
                    aria-invalid={Boolean(errors.consent)}
                    aria-describedby={errors.consent ? 'ob-consent-error' : undefined}
                  />
                  <span className="text-[13px] leading-relaxed font-medium text-ink-800">
                    I agree that SocialVert may store the details above and contact me about its services.
                  </span>
                </label>
                {errors.consent && (
                  <p id="ob-consent-error" role="alert" className="mt-2 text-[13px] font-medium text-rose-600">
                    {errors.consent}
                  </p>
                )}
              </div>

              {leadCaptureConfigured && (
                <Turnstile ref={turnstile} siteKey={config.turnstileSiteKey} onToken={setToken} />
              )}

              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-900"
                >
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div>
                    <p className="font-semibold">{submitError}</p>
                    <p className="mt-0.5 text-rose-800">Your details are still here. Nothing was lost.</p>
                  </div>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={cooldown > 0 || (!config.isDev && !leadCaptureConfigured)}
              >
                {submitting ? (
                  'Creating your calendar…'
                ) : cooldown > 0 ? (
                  `Try again in ${cooldown}s`
                ) : (
                  <>
                    Create my calendar
                    <ArrowRight className="size-4" aria-hidden />
                  </>
                )}
              </Button>
            </form>
          </div>
          <p className="mt-5 text-center text-xs text-ink-500">
            Spam protection by Cloudflare Turnstile. Free to use, no account or password required.
          </p>
        </div>
      </section>
    </div>
  );
}
