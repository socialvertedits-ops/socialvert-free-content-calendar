import { Clock, Copy, Pencil, Trash2 } from 'lucide-react';
import { formatLabel } from '../constants';
import { formatTime } from '../lib/dates';
import type { ContentEntry, Preferences } from '../types';
import { IconButton, PlatformChip, PlatformDot, StatusBadge, cx } from './ui';
import type { DragApi } from './useDragReschedule';

/** Sort by date, then timed items before untimed, then by time, then creation order. */
export function compareEntries(a: ContentEntry, b: ContentEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time !== b.time) {
    if (!a.time) return 1;
    if (!b.time) return -1;
    return a.time < b.time ? -1 : 1;
  }
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

const STATUS_TINT: Record<ContentEntry['status'], string> = {
  idea: 'bg-ink-100/80 hover:bg-ink-200/70 text-ink-800',
  in_progress: 'bg-amber-50 hover:bg-amber-100 text-amber-950',
  ready: 'bg-sky-50 hover:bg-sky-100 text-sky-950',
  published: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-950',
};

/** Compact one-line item used inside month cells. */
export function EntryChip({
  entry,
  prefs,
  drag,
  onOpen,
}: {
  entry: ContentEntry;
  prefs: Preferences;
  drag: DragApi;
  onOpen(): void;
}) {
  const time = formatTime(entry.time, prefs.timeFormat);
  return (
    <button
      type="button"
      data-entry-id={entry.id}
      {...drag.dragProps(entry.id, entry.title)}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      title={`${entry.title}${time ? ` · ${time}` : ''}`}
      className={cx(
        'draggable-item flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[12px] leading-tight font-medium transition',
        STATUS_TINT[entry.status],
        drag.draggingId === entry.id && 'opacity-40',
      )}
    >
      <PlatformDot platform={entry.platform} />
      {time && <span className="shrink-0 tabular-nums opacity-70">{time.replace(' ', '').toLowerCase()}</span>}
      <span className="truncate">{entry.title}</span>
    </button>
  );
}

/** Fuller card used in the week view, day panels and the dashboard. */
export function EntryCard({
  entry,
  prefs,
  drag,
  onOpen,
  onDuplicate,
  onDelete,
  showDate,
}: {
  entry: ContentEntry;
  prefs: Preferences;
  drag?: DragApi;
  onOpen(): void;
  onDuplicate?(): void;
  onDelete?(): void;
  /** Text shown in place of the time row, e.g. "Tomorrow". */
  showDate?: string;
}) {
  const time = formatTime(entry.time, prefs.timeFormat);
  const dragProps = drag ? drag.dragProps(entry.id, entry.title) : {};
  return (
    <div
      data-entry-id={entry.id}
      {...dragProps}
      className={cx(
        'group relative rounded-xl border border-ink-200/80 bg-white p-3 shadow-[0_1px_2px_rgb(24_16_48/0.04)] transition hover:border-brand-300 hover:shadow-card',
        drag && 'draggable-item',
        drag?.draggingId === entry.id && 'opacity-40',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="block w-full text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-brand-500"
      >
        <span className="flex items-center gap-2 text-[11px] font-medium text-ink-500">
          {showDate && <span className="font-semibold text-ink-700">{showDate}</span>}
          {time && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="size-3" aria-hidden />
              {time}
            </span>
          )}
          {!showDate && !time && <span>Any time</span>}
        </span>
        <span className="mt-1 line-clamp-2 block text-[13px] leading-snug font-semibold break-words text-ink-900">
          {entry.title}
        </span>
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <PlatformChip platform={entry.platform} />
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600">
          {formatLabel(entry.format)}
        </span>
        <StatusBadge status={entry.status} />
      </div>
      {(onDuplicate || onDelete) && (
        <div data-no-drag className="relative z-10 mt-2 flex items-center gap-1 border-t border-ink-100 pt-2">
          <IconButton icon={Pencil} label={`Edit ${entry.title}`} onClick={onOpen} className="!size-9" />
          {onDuplicate && (
            <IconButton
              icon={Copy}
              label={`Duplicate ${entry.title}`}
              onClick={onDuplicate}
              className="!size-9"
            />
          )}
          {onDelete && (
            <IconButton
              icon={Trash2}
              label={`Delete ${entry.title}`}
              tone="danger"
              onClick={onDelete}
              className="ml-auto !size-9"
            />
          )}
        </div>
      )}
    </div>
  );
}
