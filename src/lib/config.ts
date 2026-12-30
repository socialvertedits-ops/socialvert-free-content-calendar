/**
 * Build-time configuration. Both values are public: they are compiled into
 * the JavaScript every visitor downloads. No secret may ever be added here.
 */
export const config = {
  appsScriptUrl: (import.meta.env.VITE_APPS_SCRIPT_URL ?? '').trim(),
  /** A plain webhook (for example n8n). When set, it is used instead of Apps Script. */
  leadWebhookUrl: (import.meta.env.VITE_LEAD_WEBHOOK_URL ?? '').trim(),
  turnstileSiteKey: (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim(),
  isDev: import.meta.env.DEV,
};

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** True when sign-ups go to a plain webhook instead of the Apps Script endpoint. */
export const usesLeadWebhook = isHttpUrl(config.leadWebhookUrl);

/** True when a lead endpoint (webhook or Apps Script) is set. */
export const leadCaptureConfigured =
  usesLeadWebhook || (isHttpUrl(config.appsScriptUrl) && !config.appsScriptUrl.includes('REPLACE_WITH'));

/**
 * True when a Turnstile site key is set. Without one the form shows no
 * Cloudflare widget and sends no token; the endpoint then only accepts
 * sign-ups if its owner has set TURNSTILE_MODE to "off".
 */
export const turnstileEnabled = config.turnstileSiteKey.length > 0 && !usesLeadWebhook;

/**
 * Local development without a backend: `npm run dev` with no .env.local lets
 * you through onboarding without sending anything. Production builds never
 * take this path.
 */
export const devSkipLeadCapture = config.isDev && !leadCaptureConfigured;
