/**
 * Local persistence. Everything the calendar knows lives under one
 * localStorage key in this browser. Nothing in this file talks to a network.
 *
 * The stored document carries a `schemaVersion`. When the shape changes, bump
 * CURRENT_SCHEMA_VERSION and add a step to MIGRATIONS; older documents are
 * upgraded on load.
 */
import { FORMAT_IDS, LIMITS, PLATFORM_IDS, STATUS_IDS, SWATCHES } from '../constants';
import type {
  CalendarView,
  Campaign,
  ContentEntry,
  FormatId,
  Idea,
  Pillar,
  PlatformId,
  Preferences,
  Profile,
  StatusId,
  Workspace,
} from '../types';
import { isDateKey, isTimeValue, todayKey } from './dates';
import { newId } from './ids';

export const STORAGE_KEY = 'socialvert-cc:workspace';
export const CORRUPT_BACKUP_KEY = 'socialvert-cc:unreadable-backup';
export const CURRENT_SCHEMA_VERSION = 1;

type Json = Record<string, unknown>;

/** version N -> N+1 upgrade steps. Empty until the first schema change. */
const MIGRATIONS: Record<number, (doc: Json) => Json> = {};

export const DEFAULT_PREFERENCES: Preferences = {
  calendarView: 'month',
  weekStartsOn: 1,
  timeFormat: '12h',
};

export type LoadResult =
  | { status: 'empty' }
  | { status: 'ok'; workspace: Workspace; repaired: boolean }
  | { status: 'corrupt' }
  | { status: 'unavailable' };

export type SaveResult = { ok: true } | { ok: false; reason: 'unavailable' | 'quota' };

function getStorage(): Storage | null {
  try {
    const s = window.localStorage;
    const probe = '__socialvert_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

export function storageAvailable(): boolean {
  return getStorage() !== null;
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function str(v: unknown, max: number, fallback = ''): string {
  return typeof v === 'string' ? v.slice(0, max) : fallback;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function optionalOneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

function isoOrNow(v: unknown): string {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : new Date().toISOString();
}

function idOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= 80 ? v : null;
}

/** Tracks whether sanitising had to drop or fix anything. */
class Repairs {
  count = 0;
  note() {
    this.count += 1;
  }
}

function sanitizeProfile(raw: unknown): Profile | null {
  if (!isObject(raw)) return null;
  const fullName = str(raw.fullName, LIMITS.name).trim();
  const email = str(raw.email, LIMITS.email).trim();
  if (!fullName || !email) return null;
  const primaryPlatform = oneOf<PlatformId>(raw.primaryPlatform, PLATFORM_IDS, 'other');
  const secondary = Array.isArray(raw.secondaryPlatforms) ? raw.secondaryPlatforms : [];
  return {
    fullName,
    email,
    brandName: str(raw.brandName, LIMITS.brand).trim(),
    primaryPlatform,
    handle: str(raw.handle, LIMITS.handle).trim(),
    secondaryPlatforms: [
      ...new Set(
        secondary
          .map((p) => optionalOneOf<PlatformId>(p, PLATFORM_IDS))
          .filter((p): p is PlatformId => p !== null && p !== primaryPlatform),
      ),
    ],
    consentAt: isoOrNow(raw.consentAt),
  };
}

function sanitizeEntry(raw: unknown, repairs: Repairs): ContentEntry | null {
  if (!isObject(raw)) return null;
  const id = idOrNull(raw.id);
  const title = str(raw.title, LIMITS.title).trim();
  if (!id || !title) return null;
  let date = raw.date;
  if (!isDateKey(date)) {
    date = todayKey();
    repairs.note();
  }
  const links = Array.isArray(raw.links)
    ? raw.links
        .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        .map((l) => l.trim().slice(0, LIMITS.linkLength))
        .slice(0, LIMITS.links)
    : [];
  return {
    id,
    title,
    platform: oneOf<PlatformId>(raw.platform, PLATFORM_IDS, 'other'),
    format: oneOf<FormatId>(raw.format, FORMAT_IDS, 'other'),
    date: date as string,
    time: isTimeValue(raw.time) ? raw.time : '',
    caption: str(raw.caption, LIMITS.caption),
    hashtags: str(raw.hashtags, LIMITS.hashtags),
    notes: str(raw.notes, LIMITS.notes),
    links,
    status: oneOf<StatusId>(raw.status, STATUS_IDS, 'idea'),
    pillarId: idOrNull(raw.pillarId),
    campaignId: idOrNull(raw.campaignId),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt),
  };
}

function sanitizeIdea(raw: unknown): Idea | null {
  if (!isObject(raw)) return null;
  const id = idOrNull(raw.id);
  const title = str(raw.title, LIMITS.title).trim();
  if (!id || !title) return null;
  return {
    id,
    title,
    notes: str(raw.notes, LIMITS.notes),
    platform: optionalOneOf<PlatformId>(raw.platform, PLATFORM_IDS),
    format: optionalOneOf<FormatId>(raw.format, FORMAT_IDS),
    pillarId: idOrNull(raw.pillarId),
    createdAt: isoOrNow(raw.createdAt),
  };
}

const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

function sanitizePillar(raw: unknown): Pillar | null {
  if (!isObject(raw)) return null;
  const id = idOrNull(raw.id);
  const name = str(raw.name, LIMITS.pillarName).trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    description: str(raw.description, LIMITS.shortText),
    color: isColor(raw.color) ? raw.color : SWATCHES[0]!,
    createdAt: isoOrNow(raw.createdAt),
  };
}

function sanitizeCampaign(raw: unknown): Campaign | null {
  if (!isObject(raw)) return null;
  const id = idOrNull(raw.id);
  const name = str(raw.name, LIMITS.campaignName).trim();
  if (!id || !name) return null;
  return {
    id,
    name,
    goal: str(raw.goal, LIMITS.shortText),
    startDate: isDateKey(raw.startDate) ? raw.startDate : '',
    endDate: isDateKey(raw.endDate) ? raw.endDate : '',
    notes: str(raw.notes, LIMITS.notes),
    color: isColor(raw.color) ? raw.color : SWATCHES[0]!,
    createdAt: isoOrNow(raw.createdAt),
  };
}

function sanitizePreferences(raw: unknown): Preferences {
  if (!isObject(raw)) return { ...DEFAULT_PREFERENCES };
  return {
    calendarView: oneOf<CalendarView>(
      raw.calendarView,
      ['month', 'week', 'list'],
      DEFAULT_PREFERENCES.calendarView,
    ),
    weekStartsOn: raw.weekStartsOn === 0 ? 0 : 1,
    timeFormat: raw.timeFormat === '24h' ? '24h' : '12h',
  };
}

function sanitizeList<T extends { id: string }>(
  raw: unknown,
  sanitize: (item: unknown) => T | null,
  repairs: Repairs,
): T[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    repairs.note();
    return [];
  }
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    const clean = sanitize(item);
    if (!clean || seen.has(clean.id)) {
      repairs.note();
      continue;
    }
    seen.add(clean.id);
    out.push(clean);
  }
  return out;
}

/**
 * Turns whatever was in storage into a valid Workspace, dropping anything
 * that cannot be understood. Returns null when the essentials (workspace id
 * and profile) are missing, which means the document is beyond repair.
 */
export function sanitizeWorkspace(raw: unknown): { workspace: Workspace; repaired: boolean } | null {
  if (!isObject(raw)) return null;

  let doc = raw;
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 1;
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return null;
    doc = step(doc);
    version += 1;
  }

  const workspaceId = idOrNull(doc.workspaceId);
  const profile = sanitizeProfile(doc.profile);
  if (!workspaceId || !profile) return null;

  const repairs = new Repairs();
  const pillars = sanitizeList(doc.pillars, sanitizePillar, repairs);
  const campaigns = sanitizeList(doc.campaigns, sanitizeCampaign, repairs);
  const pillarIds = new Set(pillars.map((p) => p.id));
  const campaignIds = new Set(campaigns.map((c) => c.id));

  const entries = sanitizeList(doc.entries, (e) => sanitizeEntry(e, repairs), repairs).map((e) => ({
    ...e,
    pillarId: e.pillarId && pillarIds.has(e.pillarId) ? e.pillarId : null,
    campaignId: e.campaignId && campaignIds.has(e.campaignId) ? e.campaignId : null,
  }));
  const ideas = sanitizeList(doc.ideas, sanitizeIdea, repairs).map((i) => ({
    ...i,
    pillarId: i.pillarId && pillarIds.has(i.pillarId) ? i.pillarId : null,
  }));

  return {
    workspace: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      workspaceId,
      createdAt: isoOrNow(doc.createdAt),
      profile,
      entries,
      ideas,
      pillars,
      campaigns,
      preferences: sanitizePreferences(doc.preferences),
    },
    repaired: repairs.count > 0,
  };
}

export function loadWorkspace(): LoadResult {
  const storage = getStorage();
  if (!storage) return { status: 'unavailable' };

  let rawText: string | null;
  try {
    rawText = storage.getItem(STORAGE_KEY);
  } catch {
    return { status: 'unavailable' };
  }
  if (rawText === null) return { status: 'empty' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = undefined;
  }

  const result = parsed === undefined ? null : sanitizeWorkspace(parsed);
  if (!result) {
    // Keep the unreadable text aside (same browser, never transmitted) so a
    // support conversation has something to look at, then start clean.
    try {
      storage.setItem(CORRUPT_BACKUP_KEY, rawText.slice(0, 500_000));
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing more can be done; the app still starts with a fresh state.
    }
    return { status: 'corrupt' };
  }
  return { status: 'ok', workspace: result.workspace, repaired: result.repaired };
}

export function saveWorkspace(workspace: Workspace): SaveResult {
  const storage = getStorage();
  if (!storage) return { ok: false, reason: 'unavailable' };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    return { ok: true };
  } catch {
    return { ok: false, reason: 'quota' };
  }
}

export function clearWorkspace(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
    storage.removeItem(CORRUPT_BACKUP_KEY);
  } catch {
    // Ignore: nothing to clear if storage is not writable.
  }
}

export function createWorkspace(profile: Profile): Workspace {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    workspaceId: newId(),
    createdAt: new Date().toISOString(),
    profile,
    entries: [],
    ideas: [],
    pillars: [],
    campaigns: [],
    preferences: { ...DEFAULT_PREFERENCES },
  };
}
