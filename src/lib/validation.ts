import { LIMITS, PLATFORM_IDS } from '../constants';
import type { PlatformId } from '../types';

export interface OnboardingValues {
  fullName: string;
  email: string;
  brandName: string;
  primaryPlatform: PlatformId | '';
  handle: string;
  secondaryPlatforms: PlatformId[];
  consent: boolean;
}

export type OnboardingErrors = Partial<Record<keyof OnboardingValues, string>>;

export const EMPTY_ONBOARDING: OnboardingValues = {
  fullName: '',
  email: '',
  brandName: '',
  primaryPlatform: '',
  handle: '',
  secondaryPlatforms: [],
  consent: false,
};

/** Same rule as the Apps Script endpoint, so the form and the server agree. */
export const EMAIL_RE =
  /^[^\s@<>()[\],;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

const HANDLE_RE = /^@?[\p{L}\p{N}._\-/ ]{1,60}$/u;
const SUSPICIOUS_RE = /[<>]|:\/\//;
const HAS_LETTER_RE = /\p{L}/u;

export function isValidEmail(value: string): boolean {
  const email = value.trim();
  if (email.length === 0 || email.length > LIMITS.email) return false;
  if (!EMAIL_RE.test(email)) return false;
  return (email.split('@')[0]?.length ?? 0) <= 64;
}

/**
 * People often paste a whole profile link. Keep just the username:
 * "https://www.instagram.com/socialvert/?hl=en" -> "@socialvert".
 */
export function normalizeHandle(raw: string): string {
  let value = raw.trim();
  if (/^(https?:\/\/|www\.)/i.test(value) || /^[a-z0-9-]+\.(com|net|org|tv|co)\//i.test(value)) {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      const parts = url.pathname.split('/').filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) value = last.startsWith('@') ? last : `@${last}`;
    } catch {
      // Leave the value as typed; validation will explain what is wrong.
    }
  }
  return value.slice(0, LIMITS.handle);
}

export function validateOnboarding(values: OnboardingValues): OnboardingErrors {
  const errors: OnboardingErrors = {};

  const name = values.fullName.trim();
  if (name.length < 2) errors.fullName = 'Enter your full name.';
  else if (name.length > LIMITS.name) errors.fullName = `Keep it under ${LIMITS.name} characters.`;
  else if (!HAS_LETTER_RE.test(name) || SUSPICIOUS_RE.test(name))
    errors.fullName = 'Enter a real name without links or symbols.';

  if (!values.email.trim()) errors.email = 'Enter your email address.';
  else if (!isValidEmail(values.email)) errors.email = 'Enter a valid email address.';

  const brand = values.brandName.trim();
  if (brand.length < 2) errors.brandName = 'Enter your business or brand name.';
  else if (brand.length > LIMITS.brand) errors.brandName = `Keep it under ${LIMITS.brand} characters.`;
  else if (SUSPICIOUS_RE.test(brand)) errors.brandName = 'Enter a name, not a link.';

  if (!values.primaryPlatform || !PLATFORM_IDS.includes(values.primaryPlatform))
    errors.primaryPlatform = 'Choose your main platform.';

  const handle = values.handle.trim();
  if (!handle || handle === '@') errors.handle = 'Enter your username or handle.';
  else if (!HANDLE_RE.test(handle))
    errors.handle = 'Use just the username, for example @yourbrand.';

  if (!values.consent) errors.consent = 'Please confirm to continue.';

  return errors;
}
