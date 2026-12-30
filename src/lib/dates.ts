/**
 * Calendar dates are handled as local "YYYY-MM-DD" strings. They sort
 * lexicographically and never shift with time zones, which is what you want
 * for "post this on the 14th".
 */

const pad = (n: number) => String(n).padStart(2, '0');

export function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toKey(fromKey(value)) === value;
}

export function isTimeValue(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function todayKey(): string {
  return toKey(new Date());
}

export function addDays(key: string, days: number): string {
  const d = fromKey(key);
  d.setDate(d.getDate() + days);
  return toKey(d);
}

export function addMonths(key: string, months: number): string {
  const d = fromKey(key);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toKey(d);
}

export function startOfWeek(key: string, weekStartsOn: 0 | 1): string {
  const d = fromKey(key);
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  return addDays(key, -diff);
}

export function weekDays(key: string, weekStartsOn: 0 | 1): string[] {
  const start = startOfWeek(key, weekStartsOn);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function startOfMonth(key: string): string {
  return `${key.slice(0, 7)}-01`;
}

export function endOfMonth(key: string): string {
  const d = fromKey(key);
  return toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Every day shown in a month grid: whole weeks covering the month. */
export function monthGrid(key: string, weekStartsOn: 0 | 1): string[] {
  const first = startOfWeek(startOfMonth(key), weekStartsOn);
  const lastWeekStart = startOfWeek(endOfMonth(key), weekStartsOn);
  const days: string[] = [];
  for (let cur = first; cur <= addDays(lastWeekStart, 6); cur = addDays(cur, 1)) days.push(cur);
  return days;
}

export function sameMonth(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, options);

const monthYear = fmt({ month: 'long', year: 'numeric' });
const longDate = fmt({ weekday: 'long', month: 'long', day: 'numeric' });
const mediumDate = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
const shortDate = fmt({ month: 'short', day: 'numeric' });
const shortDateYear = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
const weekdayShort = fmt({ weekday: 'short' });
const weekdayNarrow = fmt({ weekday: 'narrow' });

export const formatMonthYear = (key: string) => monthYear.format(fromKey(key));
export const formatLongDate = (key: string) => longDate.format(fromKey(key));
export const formatMediumDate = (key: string) => mediumDate.format(fromKey(key));
export const formatShortDate = (key: string) => shortDate.format(fromKey(key));
export const formatShortDateYear = (key: string) => shortDateYear.format(fromKey(key));
export const formatWeekday = (key: string) => weekdayShort.format(fromKey(key));
export const formatWeekdayNarrow = (key: string) => weekdayNarrow.format(fromKey(key));
export const dayOfMonth = (key: string) => Number(key.slice(8, 10));

export function formatWeekRange(days: string[]): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return '';
  return `${formatShortDate(first)} – ${formatShortDateYear(last)}`;
}

export function formatTime(time: string, format: '12h' | '24h'): string {
  if (!isTimeValue(time)) return '';
  if (format === '24h') return time;
  const [h, m] = time.split(':').map(Number);
  const hour = h ?? 0;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${pad(m ?? 0)} ${suffix}`;
}

/** "Today", "Tomorrow", "Yesterday" or a medium date. */
export function formatRelativeDay(key: string): string {
  const today = todayKey();
  if (key === today) return 'Today';
  if (key === addDays(today, 1)) return 'Tomorrow';
  if (key === addDays(today, -1)) return 'Yesterday';
  return formatMediumDate(key);
}
