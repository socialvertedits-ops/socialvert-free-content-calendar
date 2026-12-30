import type { FormatId, PlatformId, StatusId } from './types';

export interface PlatformInfo {
  id: PlatformId;
  label: string;
  /** Dot / accent colour used to tell platforms apart at a glance. */
  color: string;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: 'instagram', label: 'Instagram', color: '#d6249f' },
  { id: 'tiktok', label: 'TikTok', color: '#14b8a6' },
  { id: 'youtube', label: 'YouTube', color: '#ef4444' },
  { id: 'facebook', label: 'Facebook', color: '#2563eb' },
  { id: 'linkedin', label: 'LinkedIn', color: '#0a66c2' },
  { id: 'x', label: 'X (Twitter)', color: '#27272a' },
  { id: 'threads', label: 'Threads', color: '#71717a' },
  { id: 'pinterest', label: 'Pinterest', color: '#be123c' },
  { id: 'other', label: 'Other', color: '#8554f5' },
];

export const FORMATS: { id: FormatId; label: string }[] = [
  { id: 'reel', label: 'Reel' },
  { id: 'carousel', label: 'Carousel' },
  { id: 'static_image', label: 'Static image' },
  { id: 'story', label: 'Story' },
  { id: 'short_video', label: 'Short-form video' },
  { id: 'long_video', label: 'Long-form video' },
  { id: 'other', label: 'Other' },
];

export interface StatusInfo {
  id: StatusId;
  label: string;
  /** Tailwind classes for a pill badge. */
  badge: string;
  /** Tailwind class for a solid dot / bar. */
  dot: string;
}

export const STATUSES: StatusInfo[] = [
  { id: 'idea', label: 'Idea', badge: 'bg-ink-100 text-ink-700 ring-ink-200', dot: 'bg-ink-400' },
  {
    id: 'in_progress',
    label: 'In Progress',
    badge: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-amber-500',
  },
  { id: 'ready', label: 'Ready', badge: 'bg-sky-50 text-sky-800 ring-sky-200', dot: 'bg-sky-500' },
  {
    id: 'published',
    label: 'Published',
    badge: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    dot: 'bg-emerald-500',
  },
];

export const SWATCHES = [
  '#8554f5',
  '#d6249f',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#14b8a6',
  '#0ea5e9',
  '#2563eb',
  '#64748b',
];

const platformMap = new Map(PLATFORMS.map((p) => [p.id, p]));
const formatMap = new Map(FORMATS.map((f) => [f.id, f]));
const statusMap = new Map(STATUSES.map((s) => [s.id, s]));

export const PLATFORM_IDS = PLATFORMS.map((p) => p.id);
export const FORMAT_IDS = FORMATS.map((f) => f.id);
export const STATUS_IDS = STATUSES.map((s) => s.id);

export function platformInfo(id: PlatformId): PlatformInfo {
  return platformMap.get(id) ?? PLATFORMS[PLATFORMS.length - 1]!;
}

export function formatLabel(id: FormatId): string {
  return formatMap.get(id)?.label ?? 'Other';
}

export function statusInfo(id: StatusId): StatusInfo {
  return statusMap.get(id) ?? STATUSES[0]!;
}

export const LIMITS = {
  title: 140,
  caption: 5000,
  hashtags: 1000,
  notes: 5000,
  links: 10,
  linkLength: 500,
  name: 80,
  email: 254,
  brand: 100,
  handle: 60,
  pillarName: 60,
  campaignName: 80,
  shortText: 600,
};
