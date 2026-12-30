import { useState } from 'react';
import { HardDrive, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { Button, ConfirmDialog, Field, PageHeader, PlatformDot, cx, useToast } from '../components/ui';
import { LIMITS, PLATFORMS } from '../constants';
import { navigate } from '../lib/router';
import { normalizeHandle } from '../lib/validation';
import { useStore, useWorkspace } from '../state/store';
import type { CalendarView, PlatformId } from '../types';

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof UserRound;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-4 md:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <Icon className="size-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-base font-bold">{title}</h2>
          <p className="text-sm text-ink-500">{description}</p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="text-sm font-semibold text-ink-800">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-ink-100 p-1">
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            className={cx(
              'h-9 rounded-lg px-3.5 text-[13px] font-semibold transition md:h-8',
              value === option.value ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Settings() {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const toast = useToast();
  const { profile, preferences: prefs } = workspace;

  const [form, setForm] = useState({
    fullName: profile.fullName,
    brandName: profile.brandName,
    primaryPlatform: profile.primaryPlatform,
    handle: profile.handle,
    secondaryPlatforms: profile.secondaryPlatforms,
  });
  const [errors, setErrors] = useState<{ fullName?: string; brandName?: string; handle?: string }>({});
  const [confirmReset, setConfirmReset] = useState(false);

  const dirty =
    form.fullName !== profile.fullName ||
    form.brandName !== profile.brandName ||
    form.primaryPlatform !== profile.primaryPlatform ||
    form.handle !== profile.handle ||
    form.secondaryPlatforms.join() !== profile.secondaryPlatforms.join();

  const saveProfile = (event: React.FormEvent) => {
    event.preventDefault();
    const found: typeof errors = {};
    if (form.fullName.trim().length < 2) found.fullName = 'Enter your name.';
    if (form.brandName.trim().length < 2) found.brandName = 'Enter your brand name.';
    const handle = normalizeHandle(form.handle);
    if (!handle || handle === '@') found.handle = 'Enter your username or handle.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const next = {
      fullName: form.fullName.trim(),
      brandName: form.brandName.trim(),
      primaryPlatform: form.primaryPlatform,
      handle,
      secondaryPlatforms: form.secondaryPlatforms.filter((p) => p !== form.primaryPlatform),
    };
    actions.updateProfile(next);
    setForm(next);
    toast('Profile updated');
  };

  const toggleSecondary = (id: PlatformId) =>
    setForm((f) => ({
      ...f,
      secondaryPlatforms: f.secondaryPlatforms.includes(id)
        ? f.secondaryPlatforms.filter((p) => p !== id)
        : [...f.secondaryPlatforms, id],
    }));

  const counts = [
    { label: 'Calendar entries', value: workspace.entries.length },
    { label: 'Ideas', value: workspace.ideas.length },
    { label: 'Pillars', value: workspace.pillars.length },
    { label: 'Campaigns', value: workspace.campaigns.length },
  ];

  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, preferences and data." />

      <div className="grid max-w-3xl gap-5">
        <Section
          icon={UserRound}
          title="Profile"
          description="Used to personalise this workspace. Changes here stay on this device."
        >
          <form className="grid gap-5 sm:grid-cols-2" onSubmit={saveProfile} noValidate>
            <Field label="Full name" htmlFor="set-name" error={errors.fullName}>
              <input
                id="set-name"
                className="field-control"
                value={form.fullName}
                maxLength={LIMITS.name}
                onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                autoComplete="name"
                aria-invalid={Boolean(errors.fullName)}
              />
            </Field>
            <Field label="Email address" htmlFor="set-email" hint="Can't be changed">
              <input id="set-email" className="field-control bg-ink-50 text-ink-500" value={profile.email} readOnly />
            </Field>
            <Field label="Business or brand name" htmlFor="set-brand" error={errors.brandName} className="sm:col-span-2">
              <input
                id="set-brand"
                className="field-control"
                value={form.brandName}
                maxLength={LIMITS.brand}
                onChange={(e) => setForm((f) => ({ ...f, brandName: e.target.value }))}
                autoComplete="organization"
                aria-invalid={Boolean(errors.brandName)}
              />
            </Field>
            <Field label="Main social platform" htmlFor="set-platform">
              <select
                id="set-platform"
                className="field-control"
                value={form.primaryPlatform}
                onChange={(e) => {
                  const id = e.target.value as PlatformId;
                  setForm((f) => ({
                    ...f,
                    primaryPlatform: id,
                    secondaryPlatforms: f.secondaryPlatforms.filter((p) => p !== id),
                  }));
                }}
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Username or handle" htmlFor="set-handle" error={errors.handle}>
              <input
                id="set-handle"
                className="field-control"
                value={form.handle}
                maxLength={LIMITS.handle}
                onChange={(e) => setForm((f) => ({ ...f, handle: e.target.value }))}
                autoCapitalize="off"
                spellCheck={false}
                autoComplete="off"
                aria-invalid={Boolean(errors.handle)}
              />
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-[13px] font-semibold text-ink-800">Other platforms</legend>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.filter((p) => p.id !== form.primaryPlatform).map((p) => {
                  const selected = form.secondaryPlatforms.includes(p.id);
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
                          : 'bg-white text-ink-700 ring-ink-200 hover:bg-ink-50',
                      )}
                    >
                      <PlatformDot platform={p.id} className={selected ? 'ring-2 ring-white/70' : ''} />
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" variant="primary" disabled={!dirty}>
                Save profile
              </Button>
              <p className="text-xs text-ink-500">
                Edits are not sent to SocialVert. Only your original sign-up details were submitted.
              </p>
            </div>
          </form>
        </Section>

        <Section icon={ShieldCheck} title="Preferences" description="How your calendar looks and behaves.">
          <div className="divide-y divide-ink-100">
            <Segmented<CalendarView>
              label="Default calendar view"
              value={prefs.calendarView}
              options={[
                { value: 'month', label: 'Month' },
                { value: 'week', label: 'Week' },
                { value: 'list', label: 'List' },
              ]}
              onChange={(calendarView) => actions.updatePreferences({ calendarView })}
            />
            <Segmented<0 | 1>
              label="Week starts on"
              value={prefs.weekStartsOn}
              options={[
                { value: 1, label: 'Monday' },
                { value: 0, label: 'Sunday' },
              ]}
              onChange={(weekStartsOn) => actions.updatePreferences({ weekStartsOn })}
            />
            <Segmented<'12h' | '24h'>
              label="Time format"
              value={prefs.timeFormat}
              options={[
                { value: '12h', label: '12-hour' },
                { value: '24h', label: '24-hour' },
              ]}
              onChange={(timeFormat) => actions.updatePreferences({ timeFormat })}
            />
          </div>
        </Section>

        <Section
          icon={HardDrive}
          title="Your data"
          description="Everything below is stored in this browser, on this device."
        >
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {counts.map((item) => (
              <div key={item.label} className="rounded-xl bg-ink-50 p-3 ring-1 ring-ink-200/70">
                <dt className="text-xs text-ink-500">{item.label}</dt>
                <dd className="mt-0.5 font-display text-xl font-extrabold text-ink-900 tabular-nums">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
            <p className="font-semibold">Your calendar can be lost. Please read this.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Clearing browsing data or site data for this website deletes your calendar.</li>
              <li>Private or incognito windows forget it when they are closed.</li>
              <li>It does not follow you to another device or another browser.</li>
              <li>There is no cloud copy and no account, so SocialVert cannot restore it.</li>
            </ul>
          </div>

          <p className="mt-4 text-xs break-all text-ink-500">
            Workspace ID (a random label for this browser's calendar, never sent anywhere):{' '}
            <code className="font-mono text-ink-700" data-testid="workspace-id">
              {workspace.workspaceId}
            </code>
          </p>
          <p className="mt-2 text-xs text-ink-500">
            This tool has no login. Anyone who can use this browser profile on this device can see this
            calendar.{' '}
            <a href="#/privacy" className="font-semibold text-brand-700 hover:underline">
              Privacy notice
            </a>
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900">Delete this workspace</p>
              <p className="text-xs text-ink-500">Removes your profile and all calendar data from this browser.</p>
            </div>
            <Button variant="dangerGhost" icon={Trash2} onClick={() => setConfirmReset(true)} className="border border-rose-200">
              Delete everything
            </Button>
          </div>
        </Section>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Delete everything in this browser?"
        message={
          <>
            Your profile, {workspace.entries.length} calendar{' '}
            {workspace.entries.length === 1 ? 'entry' : 'entries'}, ideas, pillars and campaigns will be
            permanently removed from this device. This can't be undone. The sign-up details you sent to
            SocialVert are not affected.
          </>
        }
        confirmLabel="Delete everything"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          actions.resetWorkspace();
          navigate('dashboard');
        }}
      />
    </>
  );
}
