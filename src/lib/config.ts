/**
 * Build-time configuration. Both values are public: they are compiled into
 * the JavaScript every visitor downloads. No secret may ever be added here.
 */
export const config = {
  appsScriptUrl: (import.meta.env.VITE_APPS_SCRIPT_URL ?? '').trim(),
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

/** True when the lead endpoint is set. */
export const leadCaptureConfigured =
  isHttpUrl(config.appsScriptUrl) && !config.appsScriptUrl.includes('REPLACE_WITH');

/**
 * True when a Turnstile site key is set. Without one the form shows no
 * Cloudflare widget and sends no token; the endpoint then only accepts
 * sign-ups if its owner has set TURNSTILE_MODE to "off".
 */
export const turnstileEnabled = config.turnstileSiteKey.length > 0;

/**
 * Local development without a backend: `npm run dev` with no .env.local lets
 * you through onboarding without sending anything. Production builds never
 * take this path.
 */
export const devSkipLeadCapture = config.isDev && !leadCaptureConfigured;
