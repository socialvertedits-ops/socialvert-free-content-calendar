/**
 * The ONLY place in the application that sends data to SocialVert.
 *
 * It posts the onboarding (lead) details to the Google Apps Script endpoint,
 * or to a plain webhook when VITE_LEAD_WEBHOOK_URL is set.
 * The payload type below is the complete list of what is sent. Calendar
 * entries, ideas, pillars, campaigns, preferences and the workspace id are
 * not part of it and are never transmitted.
 */
import { PLATFORMS } from '../constants';
import { config, usesLeadWebhook } from './config';
import type { PlatformId } from '../types';

export interface LeadPayload {
  fullName: string;
  email: string;
  brandName: string;
  platform: PlatformId;
  handle: string;
  secondaryPlatforms: PlatformId[];
  consent: true;
  /** Honeypot. Real visitors never see or fill this field. */
  website: string;
  /** Left out when the site runs without the Turnstile widget. */
  turnstileToken?: string;
  v: 1;
}

export type LeadErrorCode =
  | 'invalid'
  | 'captcha_failed'
  | 'cooldown'
  | 'rate_limited'
  | 'daily_limit'
  | 'busy'
  | 'server_misconfigured'
  | 'server_error'
  | 'network'
  | 'not_configured';

export type LeadResult =
  | { ok: true }
  | { ok: false; code: LeadErrorCode; message: string; retryAfterSeconds: number };

const MESSAGES: Record<LeadErrorCode, string> = {
  invalid: "Some of your details couldn't be accepted. Please check the form and try again.",
  captcha_failed: "The spam check didn't pass. Please complete it again, then retry.",
  cooldown: 'You just submitted this form. Please wait a minute, then try again.',
  rate_limited: "We're receiving a lot of sign-ups right now. Please try again in a minute.",
  daily_limit: "We've reached today's sign-up limit. Please come back tomorrow.",
  busy: 'The server is busy. Please try again in a few seconds.',
  server_misconfigured: 'Sign-up is temporarily unavailable. Please try again later.',
  server_error: 'Something went wrong on our side. Please try again in a moment.',
  network: "We couldn't reach the server. Check your connection and try again.",
  not_configured: 'Sign-up is not available yet. Please try again later.',
};

const RETRY_AFTER: Partial<Record<LeadErrorCode, number>> = {
  cooldown: 60,
  rate_limited: 30,
  busy: 5,
};

const KNOWN_CODES = new Set<string>(Object.keys(MESSAGES));

function failure(code: LeadErrorCode): LeadResult {
  return { ok: false, code, message: MESSAGES[code], retryAfterSeconds: RETRY_AFTER[code] ?? 3 };
}

const TIMEOUT_MS = 25_000;

const platformLabel = (id: PlatformId) => PLATFORMS.find((p) => p.id === id)?.label ?? id;

/**
 * Sends the lead to a plain webhook (for example n8n) as ordinary form
 * fields, which webhook tools read without any setup. Exactly these fields
 * are sent, and nothing else:
 *   submittedAt, fullName, email, brandName, platform, handle,
 *   secondaryPlatforms, consent, source
 *
 * A webhook has none of the Apps Script endpoint's checks. Whatever spam
 * filtering, duplicate handling or rate limiting is wanted has to be built
 * into the workflow that receives it.
 */
async function submitLeadToWebhook(payload: LeadPayload): Promise<LeadResult> {
  // A filled honeypot means a bot: report success, send nothing.
  if (payload.website) return { ok: true };

  const fields = new URLSearchParams({
    submittedAt: new Date().toISOString(),
    fullName: payload.fullName,
    email: payload.email,
    brandName: payload.brandName,
    platform: platformLabel(payload.platform),
    handle: payload.handle,
    secondaryPlatforms: payload.secondaryPlatforms.map(platformLabel).join(', '),
    consent: 'Consented',
    source: 'SocialVert Content Calendar',
  });

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(config.leadWebhookUrl, {
      method: 'POST',
      // A URLSearchParams body is sent as application/x-www-form-urlencoded,
      // a "simple" cross-origin request, so the browser sends no preflight.
      body: fields,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (response.status === 429) return failure('rate_limited');
    if (!response.ok) return failure('server_error');
    // Any 2xx answer means the webhook took the lead, unless it says otherwise.
    try {
      const data: unknown = await response.json();
      if (typeof data === 'object' && data !== null && (data as { ok?: unknown }).ok === false) {
        const code = (data as { code?: unknown }).code;
        return failure(typeof code === 'string' && KNOWN_CODES.has(code) ? (code as LeadErrorCode) : 'server_error');
      }
    } catch {
      // An empty or non-JSON 2xx body is still a success.
    }
    return { ok: true };
  } catch {
    return failure('network');
  } finally {
    window.clearTimeout(timer);
  }
}

export async function submitLead(payload: LeadPayload): Promise<LeadResult> {
  if (usesLeadWebhook) return submitLeadToWebhook(payload);
  if (!config.appsScriptUrl) return failure('not_configured');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(config.appsScriptUrl, {
      method: 'POST',
      // text/plain keeps this a "simple" cross-origin request. Apps Script
      // web apps cannot answer a CORS preflight, so application/json would fail.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!response.ok) return failure('server_error');

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      return failure('server_error');
    }
    if (typeof data !== 'object' || data === null) return failure('server_error');
    const body = data as { ok?: unknown; code?: unknown };
    if (body.ok === true) return { ok: true };
    const code = typeof body.code === 'string' && KNOWN_CODES.has(body.code) ? body.code : 'server_error';
    return failure(code as LeadErrorCode);
  } catch {
    return failure('network');
  } finally {
    window.clearTimeout(timer);
  }
}
