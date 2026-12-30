export type PlatformId =
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'facebook'
  | 'linkedin'
  | 'x'
  | 'threads'
  | 'pinterest'
  | 'other';

export type FormatId =
  | 'reel'
  | 'carousel'
  | 'static_image'
  | 'story'
  | 'short_video'
  | 'long_video'
  | 'other';

export type StatusId = 'idea' | 'in_progress' | 'ready' | 'published';

export type CalendarView = 'month' | 'week' | 'list';

/** What the visitor told us during onboarding. Stored locally; a copy goes to Socialvert as a lead. */
export interface Profile {
  fullName: string;
  email: string;
  brandName: string;
  primaryPlatform: PlatformId;
  handle: string;
  secondaryPlatforms: PlatformId[];
  /** ISO timestamp of sign-up. The name is kept so saved workspaces still load. */
  consentAt: string;
}

export interface ContentEntry {
  id: string;
  title: string;
  platform: PlatformId;
  format: FormatId;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Local time HH:mm, or '' when no time is set. */
  time: string;
  caption: string;
  hashtags: string;
  notes: string;
  /** One URL per item. */
  links: string[];
  status: StatusId;
  pillarId: string | null;
  campaignId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Idea {
  id: string;
  title: string;
  notes: string;
  platform: PlatformId | null;
  format: FormatId | null;
  pillarId: string | null;
  createdAt: string;
}

export interface Pillar {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
}

export interface Campaign {
  id: string;
  name: string;
  goal: string;
  /** YYYY-MM-DD or ''. */
  startDate: string;
  /** YYYY-MM-DD or ''. */
  endDate: string;
  notes: string;
  color: string;
  createdAt: string;
}

export interface Preferences {
  calendarView: CalendarView;
  /** 0 = Sunday, 1 = Monday. */
  weekStartsOn: 0 | 1;
  timeFormat: '12h' | '24h';
}

/** Everything one browser stores. Never leaves the device. */
export interface Workspace {
  schemaVersion: number;
  workspaceId: string;
  createdAt: string;
  profile: Profile;
  entries: ContentEntry[];
  ideas: Idea[];
  pillars: Pillar[];
  campaigns: Campaign[];
  preferences: Preferences;
}

export type EntryDraft = Omit<ContentEntry, 'id' | 'createdAt' | 'updatedAt'>;
export type IdeaDraft = Omit<Idea, 'id' | 'createdAt'>;
export type PillarDraft = Omit<Pillar, 'id' | 'createdAt'>;
export type CampaignDraft = Omit<Campaign, 'id' | 'createdAt'>;
