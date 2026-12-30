import { useMemo } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  CircleCheckBig,
  HardDrive,
  Layers,
  Loader,
  Plus,
  type LucideIcon,
} from 'lucide-react';
import { useEditor } from '../components/ContentEditor';
import { EntryCard, compareEntries } from '../components/EntryCard';
import { Button, EmptyState, PlatformChip, cx } from '../components/ui';
import { STATUSES } from '../constants';
import {
  dayOfMonth,
  formatLongDate,
  formatRelativeDay,
  formatWeekRange,
  formatWeekday,
  todayKey,
  weekDays,
} from '../lib/dates';
import { navigate } from '../lib/router';
import { useWorkspace } from '../state/store';

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <div className="card p-4 md:p-5" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink-500">{label}</p>
        <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-xl', tone)}>
          <Icon className="size-[18px]" aria-hidden />
        </span>
      </div>
      <p className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink-900 tabular-nums md:text-4xl">
        {value}
      </p>
      <p className="mt-1 text-xs text-ink-500">{hint}</p>
    </div>
  );
}

export function Dashboard() {
  const workspace = useWorkspace();
  const editor = useEditor();
  const { profile, entries, preferences: prefs } = workspace;
  const today = todayKey();
  const firstName = profile.fullName.split(/\s+/)[0] ?? profile.fullName;

  const stats = useMemo(() => {
    const upcoming = entries.filter((e) => e.date >= today && e.status !== 'published');
    return {
      total: entries.length,
      upcoming: upcoming.sort(compareEntries),
      published: entries.filter((e) => e.status === 'published').length,
      inProgress: entries.filter((e) => e.status === 'in_progress').length,
      byStatus: STATUSES.map((s) => ({ ...s, count: entries.filter((e) => e.status === s.id).length })),
    };
  }, [entries, today]);

  const week = weekDays(today, prefs.weekStartsOn);
  const weekEntries = entries.filter((e) => e.date >= week[0]! && e.date <= week[6]!);
  const platforms = [profile.primaryPlatform, ...profile.secondaryPlatforms];

  return (
    <>
      {/* Welcome */}
      <section className="relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-6 text-white shadow-brand md:p-8">
        <div
          className="pointer-events-none absolute -top-20 -right-16 size-72 rounded-full bg-white/10 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white/75">{formatLongDate(today)}</p>
            <h1 className="mt-1 text-[26px] leading-tight font-extrabold break-words text-white md:text-4xl">
              Welcome, {firstName}
            </h1>
            <p className="mt-2 text-[15px] text-white/85">
              <span className="font-semibold text-white" data-testid="brand-name">
                {profile.brandName}
              </span>
              {profile.handle && <span className="text-white/70"> · {profile.handle}</span>}
            </p>
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Your social platforms">
              {platforms.map((p, index) => (
                <PlatformChip
                  key={p}
                  platform={p}
                  size="md"
                  className={cx('!ring-0', index === 0 ? 'shadow-sm' : '!bg-white/90')}
                />
              ))}
            </div>
          </div>
          <Button
            size="lg"
            icon={Plus}
            onClick={() => editor.create({ date: today })}
            className="!border-0 !bg-white !text-brand-700 hover:!bg-brand-50"
          >
            Add content
          </Button>
        </div>
      </section>

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4" aria-label="Overview">
        <StatCard
          label="Total planned posts"
          value={stats.total}
          hint="Everything in your calendar"
          icon={Layers}
          tone="bg-brand-50 text-brand-600"
        />
        <StatCard
          label="Upcoming posts"
          value={stats.upcoming.length}
          hint="Scheduled from today, not yet published"
          icon={CalendarClock}
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          label="Published posts"
          value={stats.published}
          hint="Marked as published"
          icon={CircleCheckBig}
          tone="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          label="In-progress posts"
          value={stats.inProgress}
          hint="Being worked on right now"
          icon={Loader}
          tone="bg-amber-50 text-amber-600"
        />
      </section>

      {/* Weekly overview */}
      <section className="card mt-6 p-4 md:p-6" aria-labelledby="week-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="week-heading" className="text-lg font-bold">
              This week
            </h2>
            <p className="text-sm text-ink-500">
              {formatWeekRange(week)} · {weekEntries.length} {weekEntries.length === 1 ? 'post' : 'posts'}{' '}
              planned
            </p>
          </div>
          <Button size="sm" onClick={() => navigate('calendar')}>
            Open calendar
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5 md:gap-3" data-testid="week-overview">
          {week.map((date) => {
            const dayEntries = weekEntries.filter((e) => e.date === date);
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                onClick={() => editor.create({ date })}
                aria-label={`${formatLongDate(date)}: ${dayEntries.length} planned. Add content.`}
                className={cx(
                  'flex min-h-24 min-w-0 flex-col items-center rounded-2xl border px-1 py-2.5 text-center transition md:min-h-28 md:px-2',
                  isToday
                    ? 'border-brand-300 bg-brand-50'
                    : 'border-ink-200/70 bg-white hover:border-brand-200 hover:bg-brand-50/40',
                )}
              >
                <span
                  className={cx(
                    'text-[10px] font-bold tracking-wide uppercase md:text-[11px]',
                    isToday ? 'text-brand-700' : 'text-ink-500',
                  )}
                >
                  {formatWeekday(date)}
                </span>
                <span className={cx('mt-0.5 text-base font-bold md:text-lg', isToday ? 'text-brand-800' : 'text-ink-900')}>
                  {dayOfMonth(date)}
                </span>
                <span className="mt-auto flex flex-wrap justify-center gap-1 pt-2">
                  {dayEntries.slice(0, 4).map((e) => {
                    const info = STATUSES.find((s) => s.id === e.status);
                    return <span key={e.id} className={cx('size-2 rounded-full', info?.dot)} aria-hidden />;
                  })}
                </span>
                <span className="mt-1 text-[10px] font-semibold text-ink-500 md:text-[11px]">
                  {dayEntries.length === 0 ? '–' : dayEntries.length}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-ink-100 pt-3">
          {stats.byStatus.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5 text-xs text-ink-600">
              <span className={cx('size-2 rounded-full', s.dot)} aria-hidden />
              {s.label}
              <span className="font-semibold text-ink-900 tabular-nums">{s.count}</span>
            </span>
          ))}
        </div>
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Up next */}
        <section className="card p-4 md:p-6" aria-labelledby="next-heading">
          <div className="flex items-center justify-between gap-3">
            <h2 id="next-heading" className="text-lg font-bold">
              Up next
            </h2>
            {stats.upcoming.length > 5 && (
              <a href="#/calendar" className="text-[13px] font-semibold text-brand-700 hover:underline">
                View all {stats.upcoming.length}
              </a>
            )}
          </div>
          {stats.upcoming.length === 0 ? (
            <EmptyState
              icon={CalendarPlus}
              title={stats.total === 0 ? 'Your calendar is ready' : 'Nothing coming up'}
              message={
                stats.total === 0
                  ? 'Add your first piece of content to start planning.'
                  : 'Everything from today onwards is published. Plan what comes next.'
              }
              action={
                <Button variant="primary" icon={Plus} onClick={() => editor.create({ date: today })}>
                  Add content
                </Button>
              }
            />
          ) : (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {stats.upcoming.slice(0, 6).map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  prefs={prefs}
                  showDate={formatRelativeDay(entry.date)}
                  onOpen={() => editor.edit(entry.id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Where the data lives */}
        <aside className="card h-fit p-4 md:p-6">
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <HardDrive className="size-5" aria-hidden />
          </span>
          <h2 className="mt-3 text-base font-bold">Saved in this browser</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
            Your calendar is stored on this device and saves automatically. Socialvert never receives it.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">
            Clearing your browser data, using private browsing or switching to another device or browser
            means the calendar won't be there.
          </p>
          <a
            href="#/privacy"
            className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-700 hover:underline"
          >
            How your data is handled
            <ArrowRight className="size-3.5" aria-hidden />
          </a>
        </aside>
      </div>
    </>
  );
}
