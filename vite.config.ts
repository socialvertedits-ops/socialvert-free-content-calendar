import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Adds a Content-Security-Policy <meta> tag to production builds.
 *
 * The policy is the technical backstop for the privacy promise: the page can
 * only talk to its own origin, Cloudflare Turnstile (spam check on the sign-up
 * form) and the Google Apps Script lead endpoint. Nothing else is reachable,
 * so calendar data has nowhere to go.
 *
 * It is only applied on `vite build` because the dev server relies on inline
 * scripts and a websocket for hot reload.
 */
function contentSecurityPolicy(...leadEndpoints: string[]): Plugin {
  return {
    name: 'socialvert-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const connect = new Set([
        "'self'",
        'https://script.google.com',
        'https://script.googleusercontent.com',
        'https://*.googleusercontent.com',
        'https://challenges.cloudflare.com',
      ]);
      for (const endpoint of leadEndpoints) {
        try {
          if (endpoint) connect.add(new URL(endpoint).origin);
        } catch {
          // An invalid URL is reported by the app at runtime; ignore it here.
        }
      }
      const policy = [
        "default-src 'self'",
        "script-src 'self' https://challenges.cloudflare.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        `connect-src ${[...connect].join(' ')}`,
        'frame-src https://challenges.cloudflare.com',
        "base-uri 'self'",
        "form-action 'none'",
        "object-src 'none'",
      ].join('; ');
      return html.replace(
        '<!--csp-->',
        `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    // Relative by default so the build works at any path (project page, user
    // page or custom domain). The GitHub Actions workflow passes the exact
    // Pages base path, e.g. "/socialvert-content-calendar/".
    base: process.env.VITE_BASE_PATH || './',
    plugins: [react(), tailwindcss(), contentSecurityPolicy(env.VITE_APPS_SCRIPT_URL ?? '', env.VITE_LEAD_WEBHOOK_URL ?? '')],
    build: {
      target: 'es2020',
      // Never inline assets as data: URLs, so the Content-Security-Policy can
      // stay strict (fonts and images from this origin only).
      assetsInlineLimit: 0,
      sourcemap: false,
    },
    server: { port: 5173 },
    preview: { port: 4173 },
  };
});
