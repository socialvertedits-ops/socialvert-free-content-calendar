import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Copy,
  List,
  Pencil,
  Plus,
  Search,
  SearchX,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEditor } from '../components/ContentEditor';
import { EntryCard, EntryChip, compareEntries } from '../components/EntryCard';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Modal,
  PageHeader,
  PlatformChip,
  PlatformDot,
  StatusBadge,
  cx,
  useIsDesktop,
  useToast,
} from '../components/ui';
import { useDragReschedule, type DragApi } from '../components/useDragReschedule';
import { PLATFORMS, STATUSES, formatLabel } from '../constants';
import {
  addDays,
  addMonths,
  dayOfMonth,
  endOfMonth,
  formatLongDate,
  formatMonthYear,
  formatShortDate,
  formatTime,
  formatWeekRange,
  formatWeekday,
  formatWeekdayNarrow,
  monthGrid,
  sameMonth,
  startOfMonth,
  todayKey,
  weekDays,
} from '../lib/dates';
import { useStore, useWorkspace } from '../state/store';
import type { CalendarView, ContentEntry, PlatformId, Preferences, StatusId } from '../types';

const VIEWS: { id: CalendarView; label: string; icon: LucideIcon }[] = [
  { id: 'month', label: 'Month', icon: CalendarDays },
  { id: 'week', label: 'Week', icon: CalendarRange },
  { id: 'list', label: 'List', icon: List },
];

const MAX_CHIPS = 3;

function groupByDate(entries: ContentEntry[]): Map<string, ContentEntry[]> {
  const map = new Map<string, ContentEntry[]>();
  for (const entry of entries) {
    const list = map.get(entry.date);
    if (list) list.push(entry);
    else map.set(entry.date, [entry]);
  }
  for (const list of map.values()) list.sort(compareEntries);
  return map;
}

export function CalendarPage() {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const editor = useEditor();
  const toast = useToast();
  const isDesktop = useIsDesktop();
  const prefs = workspace.preferences;
  const view = prefs.calendarView;

  const today = todayKey();
  const [cursor, setCursor] = useState(today);
  const [selectedDay, setSelectedDay] = useState(today);
  const [platform, setPlatform] = useState<PlatformId | 'all'>('all');
  const [status, setStatus] = useState<StatusId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [dayModal, setDayModal] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ContentEntry | null>(null);

  const filtersActive = platform !== 'all' || status !== 'all' || query.trim() !== '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspace.entries.filter((entry) => {
      if (platform !== 'all' && entry.platform !== platform) return false;
      if (status !== 'all' && entry.status !== status) return false;
      if (!q) return true;
      return [entry.title, entry.caption, entry.hashtags, entry.notes].some((text) =>
        text.toLowerCase().includes(q),
      );
    });
  }, [workspace.entries, platform, status, query]);

  const byDate = useMemo(() => groupByDate(filtered), [filtered]);

  const drag = useDragReschedule((id, date) => {
    const entry = workspace.entries.find((e) => e.id === id);
    if (!entry || entry.date === date) return;
    actions.moveEntry(id, date);
    toast(`Moved to ${formatShortDate(date)}`);
  });

  const move = (direction: 1 | -1) => {
    const next = view === 'week' ? addDays(cursor, 7 * direction) : addMonths(cursor, direction);
    setCursor(next);
    setSelectedDay(view === 'week' ? next : startOfMonth(next));
  };
  const goToday = () => {
    setCursor(today);
    setSelectedDay(today);
  };

  const week = weekDays(cursor, prefs.weekStartsOn);
  const rangeLabel = view === 'week' ? formatWeekRange(week) : formatMonthYear(cursor);

  const clearFilters = () => {
    setPlatform('all');
    setStatus('all');
    setQuery('');
  };

  const duplicate = (entry: ContentEntry) => {
    actions.duplicateEntry(entry.id);
    toast('Duplicated');
  };

  const visibleCount =
    view === 'week'
      ? week.reduce((n, d) => n + (byDate.get(d)?.length ?? 0), 0)
      : filtered.filter((e) => sameMonth(e.date, cursor)).length;

  return (
    <>
      <PageHeader
        title="Content Calendar"
        subtitle="Plan, schedule and track every post."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => editor.create({ date: selectedDay })}>
            Add content
          </Button>
        }
      />

      {/* Toolbar */}
      <div className="card mb-4 p-3 md:p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <div className="flex items-center gap-1">
            <IconButton
              icon={ChevronLeft}
              label={view === 'week' ? 'Previous week' : 'Previous month'}
              onClick={() => move(-1)}
              className="border border-ink-200"
            />
            <IconButton
              icon={ChevronRight}
              label={view === 'week' ? 'Next week' : 'Next month'}
              onClick={() => move(1)}
              className="border border-ink-200"
            />
            <Button size="sm" onClick={goToday} className="ml-1 !h-10 md:!h-9">
              Today
            </Button>
          </div>
          <h2 className="order-first w-full text-lg font-bold sm:order-none sm:w-auto" aria-live="polite" data-testid="range-label">
            {rangeLabel}
          </h2>
          <div
            role="tablist"
            aria-label="Calendar view"
            className="ml-auto inline-flex rounded-xl bg-ink-100 p-1"
          >
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => actions.updatePreferences({ calendarView: v.id })}
                className={cx(
                  'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition md:h-8',
                  view === v.id ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-600 hover:text-ink-900',
                )}
              >
                <v.icon className="size-4" aria-hidden />
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-ink-100 pt-3 md:flex md:items-center">
          <div className="relative col-span-2 md:flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-400"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, captions, hashtags, notes"
              aria-label="Search content"
              className="field-control !pl-9"
            />
          </div>
          <select
            aria-label="Filter by platform"
            className="field-control md:w-44"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PlatformId | 'all')}
          >
            <option value="all">All platforms</option>
            {PLATFORMS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by status"
            className="field-control md:w-40"
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusId | 'all')}
          >
            <option value="all">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          {filtersActive && (
            <Button variant="ghost" size="sm" icon={X} onClick={clearFilters} className="col-span-2 md:col-span-1">
              Clear filters
            </Button>
          )}
        </div>
        {filtersActive && (
          <p className="mt-2 text-xs text-ink-500" role="status">
            {visibleCount === 0
              ? 'No content matches these filters in this period.'
              : `${visibleCount} matching ${visibleCount === 1 ? 'item' : 'items'} in this period.`}
          </p>
        )}
      </div>

      {view === 'month' && (
        <MonthView
          cursor={cursor}
          today={today}
          prefs={prefs}
          byDate={byDate}
          drag={drag}
          isDesktop={isDesktop}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onAdd={(date) => editor.create({ date })}
          onOpen={(id) => editor.edit(id)}
          onShowDay={setDayModal}
          onDuplicate={duplicate}
          onDelete={setPendingDelete}
        />
      )}

      {view === 'week' && (
        <WeekView
          days={week}
          today={today}
          prefs={prefs}
          byDate={byDate}
          drag={drag}
          onAdd={(date) => editor.create({ date })}
          onOpen={(id) => editor.edit(id)}
        />
      )}

      {view === 'list' && (
        <ListView
          cursor={cursor}
          today={today}
          prefs={prefs}
          byDate={byDate}
          filtersActive={filtersActive}
          onAdd={() => editor.create({ date: sameMonth(today, cursor) ? today : startOfMonth(cursor) })}
          onOpen={(id) => editor.edit(id)}
          onDuplicate={duplicate}
          onDelete={setPendingDelete}
        />
      )}

      {view !== 'list' && (
        <p className="mt-3 text-center text-xs text-ink-400">
          {isDesktop
            ? 'Drag an item onto another day to reschedule it.'
            : 'Press and hold an item, then drag it onto another day to reschedule it.'}
        </p>
      )}

      {drag.ghost}

      {/* All items for one day (opened from "+N more") */}
      <Modal
        open={dayModal !== null}
        onClose={() => setDayModal(null)}
        title={dayModal ? formatLongDate(dayModal) : ''}
        size="sm"
        footer={
          <Button
            variant="primary"
            icon={Plus}
            className="ml-auto"
            onClick={() => {
              const date = dayModal ?? today;
              setDayModal(null);
              editor.create({ date });
            }}
          >
            Add content
          </Button>
        }
      >
        <div className="space-y-2">
          {(dayModal ? (byDate.get(dayModal) ?? []) : []).map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              prefs={prefs}
              onOpen={() => {
                setDayModal(null);
                editor.edit(entry.id);
              }}
            />
          ))}
        </div>
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this content?"
        message={
          <>
            <strong className="text-ink-900">{pendingDelete?.title}</strong> will be removed from your
            calendar. This can't be undone.
          </>
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) actions.deleteEntry(pendingDelete.id);
          setPendingDelete(null);
          toast('Deleted');
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------- Month view */

interface MonthProps {
  cursor: string;
  today: string;
  prefs: Preferences;
  byDate: Map<string, ContentEntry[]>;
  drag: DragApi;
  isDesktop: boolean;
  selectedDay: string;
  onSelectDay(date: string): void;
  onAdd(date: string): void;
  onOpen(id: string): void;
  onShowDay(date: string): void;
  onDuplicate(entry: ContentEntry): void;
  onDelete(entry: ContentEntry): void;
}

function MonthView({
  cursor,
  today,
  prefs,
  byDate,
  drag,
  isDesktop,
  selectedDay,
  onSelectDay,
  onAdd,
  onOpen,
  onShowDay,
  onDuplicate,
  onDelete,
}: MonthProps) {
  const days = monthGrid(cursor, prefs.weekStartsOn);
  const headers = days.slice(0, 7);
  const selectedEntries = byDate.get(selectedDay) ?? [];

  return (
    <>
      <div className="card overflow-hidden" data-testid="month-grid">
        <div className="grid grid-cols-7 border-b border-ink-200/70 bg-ink-50/70">
          {headers.map((d) => (
            <div
              key={d}
              className="px-1 py-2 text-center text-[11px] font-bold tracking-wide text-ink-500 uppercase md:px-3 md:text-left"
            >
              <span className="md:hidden">{formatWeekdayNarrow(d)}</span>
              <span className="hidden md:inline">{formatWeekday(d)}</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((date, index) => {
            const entries = byDate.get(date) ?? [];
            const inMonth = sameMonth(date, cursor);
            const isToday = date === today;
            const isOver = drag.overDate === date && drag.draggingId !== null;
            const isSelected = !isDesktop && date === selectedDay;
            const lastRow = index >= days.length - 7;
            const label = `${formatLongDate(date)}, ${entries.length} ${entries.length === 1 ? 'item' : 'items'}`;

            return (
              <div
                key={date}
                data-drop-date={date}
                data-testid={`day-${date}`}
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={isSelected || undefined}
                onClick={() => (isDesktop ? onAdd(date) : onSelectDay(date))}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    if (isDesktop) onAdd(date);
                    else onSelectDay(date);
                  }
                }}
                className={cx(
                  'group/cell relative min-w-0 cursor-pointer border-ink-200/70 p-1 text-left transition md:min-h-[124px] md:p-2',
                  index % 7 !== 6 && 'border-r',
                  !lastRow && 'border-b',
                  inMonth ? 'bg-white' : 'bg-ink-50/60',
                  isOver && '!bg-brand-50 ring-2 ring-brand-500 ring-inset',
                  isSelected && !isOver && 'bg-brand-50/70 ring-2 ring-brand-400 ring-inset',
                  isDesktop && !isOver && 'hover:bg-brand-50/40',
                )}
              >
                <div className="flex items-center justify-center md:justify-between">
                  <span
                    className={cx(
                      'flex size-8 items-center justify-center rounded-full text-[13px] font-semibold md:size-7',
                      isToday
                        ? 'bg-brand-600 text-white shadow-brand'
                        : inMonth
                          ? 'text-ink-800'
                          : 'text-ink-400',
                    )}
                  >
                    {dayOfMonth(date)}
                  </span>
                  <span className="hidden size-6 items-center justify-center rounded-md text-brand-600 opacity-0 transition group-hover/cell:opacity-100 md:flex">
                    <Plus className="size-4" aria-hidden />
                  </span>
                </div>

                {/* Phones: dots only */}
                <div className="mt-0.5 flex h-3 items-center justify-center gap-0.5 md:hidden">
                  {entries.slice(0, 3).map((e) => (
                    <PlatformDot key={e.id} platform={e.platform} className="!size-1.5" />
                  ))}
                  {entries.length > 3 && <span className="text-[9px] leading-none font-bold text-ink-500">+</span>}
                </div>

                {/* Tablets and up: item chips */}
                <div className="mt-1 hidden space-y-1 md:block">
                  {entries.slice(0, MAX_CHIPS).map((entry) => (
                    <EntryChip
                      key={entry.id}
                      entry={entry}
                      prefs={prefs}
                      drag={drag}
                      onOpen={() => onOpen(entry.id)}
                    />
                  ))}
                  {entries.length > MAX_CHIPS && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onShowDay(date);
                      }}
                      className="w-full rounded-md px-1.5 py-0.5 text-left text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                    >
                      +{entries.length - MAX_CHIPS} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Phones: the selected day's items */}
      {!isDesktop && (
        <section className="mt-4" aria-label={`Content for ${formatLongDate(selectedDay)}`}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold">{formatLongDate(selectedDay)}</h3>
            <Button size="sm" icon={Plus} onClick={() => onAdd(selectedDay)}>
              Add
            </Button>
          </div>
          {selectedEntries.length === 0 ? (
            <p className="card px-4 py-6 text-center text-sm text-ink-500">Nothing planned for this day.</p>
          ) : (
            <div className="space-y-2">
              {selectedEntries.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  prefs={prefs}
                  drag={drag}
                  onOpen={() => onOpen(entry.id)}
                  onDuplicate={() => onDuplicate(entry)}
                  onDelete={() => onDelete(entry)}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/* -------------------------------------------------------------- Week view */

function WeekView({
  days,
  today,
  prefs,
  byDate,
  drag,
  onAdd,
  onOpen,
}: {
  days: string[];
  today: string;
  prefs: Preferences;
  byDate: Map<string, ContentEntry[]>;
  drag: DragApi;
  onAdd(date: string): void;
  onOpen(id: string): void;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-7 md:gap-2" data-testid="week-grid">
      {days.map((date) => {
        const entries = byDate.get(date) ?? [];
        const isToday = date === today;
        const isOver = drag.overDate === date && drag.draggingId !== null;
        return (
          <section
            key={date}
            data-drop-date={date}
            data-testid={`day-${date}`}
            aria-label={formatLongDate(date)}
            className={cx(
              'card flex min-w-0 flex-col p-2.5 transition md:min-h-[420px]',
              isOver && '!border-brand-500 bg-brand-50 ring-2 ring-brand-500/40',
            )}
          >
            <header className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2 md:flex-col md:items-start md:gap-0.5">
                <span
                  className={cx(
                    'text-[11px] font-bold tracking-wide uppercase',
                    isToday ? 'text-brand-700' : 'text-ink-500',
                  )}
                >
                  {formatWeekday(date)}
                </span>
                <span
                  className={cx(
                    'flex size-8 items-center justify-center rounded-full text-sm font-bold',
                    isToday ? 'bg-brand-600 text-white shadow-brand' : 'text-ink-900',
                  )}
                >
                  {dayOfMonth(date)}
                </span>
              </div>
              <IconButton
                icon={Plus}
                label={`Add content on ${formatLongDate(date)}`}
                onClick={() => onAdd(date)}
                className="!size-9 text-brand-600 hover:bg-brand-50 hover:text-brand-700"
              />
            </header>
            <div className="flex-1 space-y-2">
              {entries.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  prefs={prefs}
                  drag={drag}
                  onOpen={() => onOpen(entry.id)}
                />
              ))}
              {entries.length === 0 && (
                <button
                  type="button"
                  onClick={() => onAdd(date)}
                  className="flex h-12 w-full items-center justify-center rounded-xl border border-dashed border-ink-200 text-xs font-medium text-ink-400 transition hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700 md:h-20"
                >
                  Nothing planned
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- List view */

function ListView({
  cursor,
  today,
  prefs,
  byDate,
  filtersActive,
  onAdd,
  onOpen,
  onDuplicate,
  onDelete,
}: {
  cursor: string;
  today: string;
  prefs: Preferences;
  byDate: Map<string, ContentEntry[]>;
  filtersActive: boolean;
  onAdd(): void;
  onOpen(id: string): void;
  onDuplicate(entry: ContentEntry): void;
  onDelete(entry: ContentEntry): void;
}) {
  const first = startOfMonth(cursor);
  const last = endOfMonth(cursor);
  const dates = [...byDate.keys()].filter((d) => d >= first && d <= last).sort();

  if (dates.length === 0) {
    return (
      <div className="card">
        {filtersActive ? (
          <EmptyState
            icon={SearchX}
            title="No matches"
            message="Nothing in this month matches your search or filters."
          />
        ) : (
          <EmptyState
            icon={CalendarDays}
            title={`Nothing planned for ${formatMonthYear(cursor)}`}
            message="Add your first piece of content for this month to see it listed here."
            action={
              <Button variant="primary" icon={Plus} onClick={onAdd}>
                Add content
              </Button>
            }
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="list-view">
      {dates.map((date) => (
        <section key={date} className="card overflow-hidden">
          <header className="flex items-center gap-2 border-b border-ink-100 bg-ink-50/70 px-4 py-2.5">
            <h3 className="font-sans text-[13px] font-bold tracking-normal text-ink-800">
              {formatLongDate(date)}
            </h3>
            {date === today && (
              <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                Today
              </span>
            )}
          </header>
          <ul className="divide-y divide-ink-100">
            {(byDate.get(date) ?? []).map((entry) => {
              const time = formatTime(entry.time, prefs.timeFormat);
              return (
                <li key={entry.id} data-entry-id={entry.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="hidden w-[68px] shrink-0 text-xs font-semibold text-ink-500 tabular-nums sm:block">
                    {time || 'Any time'}
                  </span>
                  <button type="button" onClick={() => onOpen(entry.id)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-semibold text-ink-900 hover:text-brand-700">
                      {entry.title}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-ink-500 tabular-nums sm:hidden">
                        {time || 'Any time'}
                      </span>
                      <PlatformChip platform={entry.platform} />
                      <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600">
                        {formatLabel(entry.format)}
                      </span>
                      <StatusBadge status={entry.status} />
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-center sm:flex-row">
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${entry.title}`}
                      onClick={() => onOpen(entry.id)}
                      className="hidden sm:inline-flex"
                    />
                    <IconButton
                      icon={Copy}
                      label={`Duplicate ${entry.title}`}
                      onClick={() => onDuplicate(entry)}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`Delete ${entry.title}`}
                      tone="danger"
                      onClick={() => onDelete(entry)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
