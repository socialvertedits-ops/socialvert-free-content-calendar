/**
 * Browser test for webhook mode (VITE_LEAD_WEBHOOK_URL), where sign-ups go to
 * a plain webhook such as n8n instead of the Apps Script endpoint.
 *
 *   npm run test:e2e:webhook
 *
 * It builds the site with a local stand-in webhook, which answers the way an
 * n8n Webhook node does by default ({"message":"Workflow was started"} with
 * CORS open), and drives installed Chrome (or Edge) through a sign-up.
 *
 * It does not contact any real webhook.
 */
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ARTIFACTS = path.join(ROOT, 'tests', '.artifacts');
const DIST = path.join(ARTIFACTS, 'dist-webhook');
const BASE = '/socialvert-content-calendar/';
const APP_PORT = 4321;
const HOOK_PORT = 8790;
const APP_URL = `http://localhost:${APP_PORT}${BASE}`;
const HOOK_URL = `http://localhost:${HOOK_PORT}/webhook/test-id`;
const STORAGE_KEY = 'socialvert-cc:workspace';

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`  ok    ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  FAIL  ${name}\n        ${String(err?.message ?? err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}
function equal(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`);
  }
}

function build() {
  mkdirSync(ARTIFACTS, { recursive: true });
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawnSync(process.execPath, [vite, 'build', '--outDir', DIST, '--emptyOutDir'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      VITE_BASE_PATH: BASE,
      VITE_LEAD_WEBHOOK_URL: HOOK_URL,
      VITE_APPS_SCRIPT_URL: '',
      // Set on purpose: a webhook build must ignore it and show no widget.
      VITE_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    },
  });
  if (child.status !== 0) throw new Error(`Build failed:\n${child.stdout}\n${child.stderr}`);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${APP_PORT}`);
    if (!url.pathname.startsWith(BASE)) return void res.writeHead(404).end('Not found');
    let relative = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html';
    if (relative.endsWith('/')) relative += 'index.html';
    const file = path.join(DIST, relative);
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end('Not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(APP_PORT, '127.0.0.1', () => resolve(server)));
}

/** Answers like an n8n Webhook node with default settings. */
function startWebhook() {
  const received = [];
  const state = { status: 200 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ method: req.method, contentType: req.headers['content-type'] ?? '', body });
      const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
      if (req.method !== 'POST') return void res.writeHead(404, headers).end('{"message":"not registered"}');
      if (state.status !== 200) return void res.writeHead(state.status, headers).end('{"message":"Error in workflow"}');
      res.writeHead(200, headers).end('{"message":"Workflow was started"}');
    });
  });
  return new Promise((resolve) => server.listen(HOOK_PORT, '127.0.0.1', () => resolve({ server, received, state })));
}

const closeServer = (server) =>
  new Promise((done) => {
    server.close(done);
    server.closeAllConnections();
  });

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // try the next browser
    }
  }
  throw new Error('Neither Chrome nor Edge could be started.');
}

console.log('Building webhook-mode site ...');
build();
const staticServer = await startStaticServer();
const hook = await startWebhook();
const browser = await launch();

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  const page = await context.newPage();
  const problems = [];
  const hosts = new Set();
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) problems.push(`console: ${msg.text()}`);
  });
  context.on('request', (req) => hosts.add(new URL(req.url()).host));

  const fill = async () => {
    await page.fill('#ob-fullName', 'Sam Okafor');
    await page.fill('#ob-email', 'Sam@Example.net');
    await page.fill('#ob-brandName', 'Okafor Media');
    await page.selectOption('#ob-primaryPlatform', 'youtube');
    await page.fill('#ob-handle', '@okaformedia');
    await page.locator('fieldset button[aria-pressed]', { hasText: 'Instagram' }).click();
    await page.locator('fieldset button[aria-pressed]', { hasText: 'TikTok' }).click();
    await page.check('#ob-consent');
  };
  const stored = () => page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);

  await check('webhook mode: the form is open, with no Cloudflare widget', async () => {
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
    equal(await page.getByText(/switched on yet/i).count(), 0, '"not switched on" notice count');
    equal(await page.locator('[data-testid="turnstile"]').count(), 0, 'Turnstile widget count');
    equal(await page.getByText(/Cloudflare/i).count(), 0, 'mentions of Cloudflare');
  });

  await check('webhook answers with an error: message shown, details kept, no workspace created', async () => {
    hook.state.status = 500;
    await fill();
    await page.locator('form button[type="submit"]').click();
    await page.locator('form [role="alert"]', { hasText: 'Something went wrong' }).waitFor({ timeout: 15_000 });
    equal(await page.inputValue('#ob-brandName'), 'Okafor Media', 'brand name still in the form');
    equal(await stored(), null, 'workspace in storage');
    hook.state.status = 200;
    hook.received.length = 0;
  });

  await check('sign-up sends exactly the lead fields as form data, then opens the dashboard', async () => {
    await page.waitForFunction(() => !document.querySelector('form button[type="submit"]')?.disabled, undefined, { timeout: 20_000 });
    await page.locator('form button[type="submit"]').click();
    await page.locator('h1', { hasText: 'Welcome, Sam' }).waitFor({ timeout: 15_000 });
    equal(hook.received.map((r) => r.method), ['POST'], 'requests to the webhook (no preflight, one POST)');
    equal(hook.received[0].contentType.split(';')[0], 'application/x-www-form-urlencoded', 'content type');
    const sent = Object.fromEntries(new URLSearchParams(hook.received[0].body));
    const { submittedAt, ...rest } = sent;
    if (Number.isNaN(Date.parse(submittedAt))) throw new Error(`submittedAt is not a date: ${submittedAt}`);
    equal(
      rest,
      {
        fullName: 'Sam Okafor',
        email: 'sam@example.net',
        brandName: 'Okafor Media',
        platform: 'YouTube',
        handle: '@okaformedia',
        secondaryPlatforms: 'Instagram, TikTok',
        consent: 'Consented',
        source: 'SocialVert Content Calendar',
      },
      'fields sent',
    );
  });

  await check('calendar content is not sent anywhere', async () => {
    await page.getByRole('button', { name: /add content/i }).first().click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.locator('#entry-title').fill('WEBHOOK-SECRET-TITLE');
    await dialog.locator('button[type="submit"]').click();
    await dialog.waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    equal(hook.received.length, 1, 'requests to the webhook after adding content');
    equal([...hosts].sort(), [`localhost:${APP_PORT}`, `localhost:${HOOK_PORT}`], 'hosts contacted');
  });

  await check('no JavaScript errors or blocked requests', async () => {
    equal(problems, [], 'browser problems');
  });
} finally {
  await browser.close();
  await closeServer(hook.server);
  await closeServer(staticServer);
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed, ${results.length} total`);
process.exit(failed ? 1 : 0);
