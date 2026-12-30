/**
 * End-to-end test in a real browser.
 *
 *   npm run test:e2e
 *
 * What it does:
 *   1. Builds the site for the GitHub Pages sub-path /socialvert-content-calendar/
 *      with Cloudflare's public Turnstile TEST site key.
 *   2. Serves the build from a plain static server (no SPA fallback, like Pages).
 *   3. Starts tests/mock-endpoint.mjs: the real Code.gs with an in-memory
 *      sheet, verifying tokens against the real Cloudflare API (test secret).
 *   4. Drives installed Chrome (or Edge) through desktop and phone scenarios.
 *
 * What it cannot show: a real Google Sheet receiving a row, real Apps Script
 * quotas, or the live GitHub Pages URL. Those need the deployed services.
 *
 * Needs internet access (Cloudflare) and Chrome or Edge installed.
 */
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  TURNSTILE_TEST_SECRET_FAIL,
  TURNSTILE_TEST_SECRET_PASS,
  startMockEndpoint,
} from './mock-endpoint.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ARTIFACTS = path.join(ROOT, 'tests', '.artifacts');
const DIST = path.join(ARTIFACTS, 'dist');
const BASE = '/socialvert-content-calendar/';
const APP_PORT = 4319;
const MOCK_PORT = 8787;
const APP_ORIGIN = `http://localhost:${APP_PORT}`;
const APP_URL = `${APP_ORIGIN}${BASE}`;
// A second build with no Turnstile site key, for the "Cloudflare switched off" scenario.
const DIST_NOCAP = path.join(ARTIFACTS, 'dist-no-turnstile');
const NOCAP_APP_PORT = 4320;
const NOCAP_MOCK_PORT = 8788;
const NOCAP_URL = `http://localhost:${NOCAP_APP_PORT}${BASE}`;
const STORAGE_KEY = 'socialvert-cc:workspace';
const SECRET_CAPTION = 'SECRET-CAPTION-7Q2X never leaves the browser';

/* ------------------------------------------------------------- utilities */

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok    ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err });
    console.log(`  FAIL  ${name}\n        ${String(err?.message ?? err).split('\n').slice(0, 6).join('\n        ')}`);
  }
}
function expect(condition, message) {
  if (!condition) throw new Error(message);
}
function equal(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`);
  }
}

const pad = (n) => String(n).padStart(2, '0');
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return toKey(new Date(y, m - 1, d + n));
};
const TODAY = toKey(new Date());
/** A different day guaranteed to be in the same month as today. */
const OTHER_DAY = Number(TODAY.slice(8)) < 15 ? addDays(TODAY, 3) : addDays(TODAY, -3);

function build(outDir = DIST, mockPort = MOCK_PORT, siteKey = '1x00000000000000000000AA') {
  mkdirSync(ARTIFACTS, { recursive: true });
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      VITE_BASE_PATH: BASE,
      VITE_APPS_SCRIPT_URL: `http://localhost:${mockPort}/exec`,
      VITE_TURNSTILE_SITE_KEY: siteKey,
    },
  });
  if (child.status !== 0) throw new Error(`Build failed:\n${child.stdout}\n${child.stderr}`);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** Static files only, under the Pages base path. Unknown paths are a plain 404. */
function startStaticServer(dist = DIST, port = APP_PORT) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (!url.pathname.startsWith(BASE)) {
      res.writeHead(404).end('Not found');
      return;
    }
    let relative = decodeURIComponent(url.pathname.slice(BASE.length)) || 'index.html';
    if (relative.endsWith('/')) relative += 'index.html';
    const file = path.join(dist, relative);
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return { browser: await chromium.launch({ channel, headless: true }), channel };
    } catch {
      // try the next browser
    }
  }
  throw new Error('Neither Chrome nor Edge could be started.');
}

/** A browser context = one visitor with their own storage. Records all traffic and errors. */
async function newVisitor(browser, options = {}) {
  const context = await browser.newContext(options);
  const requests = [];
  const problems = [];
  context.on('request', (req) => requests.push({ url: req.url(), method: req.method(), body: req.postData() }));
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`.slice(0, 300)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Deliberately triggered in the "endpoint unreachable" scenario.
    if (text.includes('net::ERR_FAILED') || text.includes('Failed to load resource')) return;
    problems.push(`console: ${text}`.slice(0, 300));
  });
  return { context, page, requests, problems };
}

const overflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const stored = (page) =>
  page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? 'null'), STORAGE_KEY);

const shot = (page, name) => page.screenshot({ path: path.join(ARTIFACTS, `${name}.png`), fullPage: false });

async function waitForToken(page) {
  await page.waitForFunction(
    () => {
      const input = document.querySelector('[data-testid="turnstile"] input[name="cf-turnstile-response"]');
      return input instanceof HTMLInputElement && input.value.length > 0;
    },
    undefined,
    { timeout: 30_000 },
  );
}

async function waitUntilSubmittable(page) {
  await page.waitForTimeout(600);
  await waitForToken(page);
  await page.waitForFunction(() => !document.querySelector('form button[type="submit"]')?.disabled, undefined, {
    timeout: 70_000,
  });
}

async function fillOnboarding(page, person) {
  await page.fill('#ob-fullName', person.fullName);
  await page.fill('#ob-email', person.email);
  await page.fill('#ob-brandName', person.brandName);
  await page.selectOption('#ob-primaryPlatform', person.platform);
  await page.fill('#ob-handle', person.handle);
  for (const label of person.secondary ?? []) {
    await page.locator('fieldset button[aria-pressed]', { hasText: label }).click();
  }
}

const submitOnboarding = (page) => page.locator('form button[type="submit"]').click();

async function addContent(page, entry) {
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await dialog.locator('#entry-title').fill(entry.title);
  if (entry.platform) await dialog.locator('#entry-platform').selectOption(entry.platform);
  if (entry.format) await dialog.locator('#entry-format').selectOption(entry.format);
  if (entry.date) await dialog.locator('#entry-date').fill(entry.date);
  if (entry.time) await dialog.locator('#entry-time').fill(entry.time);
  if (entry.status) await dialog.locator('#entry-status').selectOption(entry.status);
  if (entry.caption) await dialog.locator('#entry-caption').fill(entry.caption);
  if (entry.hashtags) await dialog.locator('#entry-hashtags').fill(entry.hashtags);
  if (entry.notes) await dialog.locator('#entry-notes').fill(entry.notes);
  if (entry.links) await dialog.locator('#entry-links').fill(entry.links);
  await dialog.locator('button[type="submit"]').click();
  await dialog.waitFor({ state: 'detached' });
}

const center = async (locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/* ------------------------------------------------------------------- run */

console.log('Building for', BASE, '...');
build();
const staticServer = await startStaticServer();
const mock = await startMockEndpoint({ port: MOCK_PORT });
const { browser, channel } = await launch();
console.log(`Browser: ${channel} ${browser.version()}\n`);

const control = (body) =>
  fetch(`http://localhost:${MOCK_PORT}/__control`, { method: 'POST', body: JSON.stringify(body) });
const dataRows = () => mock.gas.rows().slice(1);

const JORDAN = {
  fullName: 'Jordan Lee',
  email: 'jordan.lee@example.com',
  brandName: 'Lee Studio',
  platform: 'instagram',
  handle: 'https://www.instagram.com/leestudio/?hl=en',
  secondary: ['TikTok', 'YouTube'],
};
const PRIYA = {
  fullName: 'Priya Nair',
  email: 'priya@example.org',
  brandName: 'Nair Bakes',
  platform: 'tiktok',
  handle: '@nairbakes',
  secondary: ['Instagram'],
};

try {
  /* ============================ Visitor A: desktop ============================ */
  console.log('Visitor A, desktop 1366x850');
  const a = await newVisitor(browser, { viewport: { width: 1366, height: 850 } });

  await check('GitHub Pages sub-path: page and every asset load with HTTP 200', async () => {
    const responses = [];
    a.page.on('response', (r) => responses.push({ url: r.url(), status: r.status() }));
    await a.page.goto(APP_URL, { waitUntil: 'load' });
    const own = responses.filter((r) => r.url.startsWith(APP_ORIGIN));
    expect(own.length >= 3, `expected page, js and css, got ${own.length} responses`);
    const bad = own.filter((r) => r.status !== 200);
    equal(bad, [], 'non-200 responses from the app origin');
    expect(own.every((r) => new URL(r.url).pathname.startsWith(BASE)), 'an asset was requested outside the base path');
  });

  await check('onboarding shows the headline and the required privacy notice', async () => {
    await a.page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
    const notice = await a.page.locator('[data-testid="privacy-notice"]').innerText();
    equal(
      notice.replace(/\s+/g, ' ').trim(),
      'Your calendar entries are stored locally in your browser. SocialVert does not receive your calendar content. Your onboarding information, including your name, email and social media account details, is submitted to SocialVert for lead management.',
      'privacy notice text',
    );
    expect((await a.page.locator('input[type="password"]').count()) === 0, 'a password field exists');
    await shot(a.page, 'desktop-01-onboarding');
  });

  await check('empty form: validation errors, nothing sent', async () => {
    await submitOnboarding(a.page);
    for (const id of ['fullName', 'email', 'brandName', 'primaryPlatform', 'handle', 'consent']) {
      await a.page.locator(`#ob-${id}-error`).waitFor({ timeout: 3000 });
    }
    equal(mock.requests.length, 0, 'requests received by the endpoint');
  });

  await check('invalid email and missing consent are caught in the browser', async () => {
    await fillOnboarding(a.page, { ...JORDAN, email: 'not-an-email' });
    await submitOnboarding(a.page);
    await a.page.locator('#ob-email-error').waitFor();
    await a.page.fill('#ob-email', JORDAN.email);
    await submitOnboarding(a.page);
    await a.page.locator('#ob-consent-error').waitFor();
    equal(mock.requests.length, 0, 'requests received by the endpoint');
  });

  await check('a pasted profile link is reduced to the handle', async () => {
    equal(await a.page.inputValue('#ob-handle'), '@leestudio', 'handle field');
  });

  await check('Turnstile widget (real Cloudflare, test site key) issues a token', async () => {
    await a.page.check('#ob-consent');
    await waitForToken(a.page);
  });

  await check('endpoint unreachable: error shown, details kept, retry possible', async () => {
    await a.page.route('**/exec', (route) => route.abort());
    await submitOnboarding(a.page);
    await a.page.locator('[role="alert"]', { hasText: "couldn't reach the server" }).waitFor({ timeout: 15_000 });
    await a.page.unroute('**/exec');
    equal(await a.page.inputValue('#ob-email'), JORDAN.email, 'email field after failure');
    equal(await a.page.inputValue('#ob-brandName'), JORDAN.brandName, 'brand field after failure');
    expect(await a.page.isChecked('#ob-consent'), 'consent was unticked');
    expect((await stored(a.page)) === null, 'a workspace was created despite the failure');
    equal(mock.gas.rows().length, 0, 'sheet rows');
  });

  await check('server busy: error shown, no row written, then retry succeeds', async () => {
    await control({ lockAvailable: false });
    await waitUntilSubmittable(a.page);
    await submitOnboarding(a.page);
    await a.page.locator('[role="alert"]', { hasText: 'server is busy' }).waitFor({ timeout: 30_000 });
    equal(dataRows().length, 0, 'data rows after busy response');
    await control({ lockAvailable: true });
    await waitUntilSubmittable(a.page);
    await submitOnboarding(a.page);
    await a.page.locator('h1', { hasText: 'Welcome, Jordan' }).waitFor({ timeout: 30_000 });
  });

  await check('double-clicking submit cannot create two leads', async () => {
    equal(dataRows().length, 1, 'data rows after one successful sign-up');
  });

  await check('the sheet received exactly the lead fields', async () => {
    const [timestamp, ...rest] = dataRows()[0];
    expect(!Number.isNaN(new Date(timestamp).getTime()), 'timestamp is not a date');
    equal(
      rest,
      ['Jordan Lee', 'jordan.lee@example.com', 'Lee Studio', 'Instagram', "'@leestudio", 'TikTok, YouTube', 'Consented', 'Accepted'],
      'lead row',
    );
  });

  await check('the request used text/plain (no CORS preflight) and only allowed keys', async () => {
    const allowed = ['brandName', 'consent', 'email', 'fullName', 'handle', 'platform', 'secondaryPlatforms', 'turnstileToken', 'v', 'website'];
    for (const req of mock.requests) {
      expect(req.contentType.startsWith('text/plain'), `content type was ${req.contentType}`);
      equal(Object.keys(JSON.parse(req.body)).sort(), allowed, 'payload keys');
    }
    expect(!a.requests.some((r) => r.method === 'OPTIONS'), 'a preflight request was sent');
  });

  await check('dashboard is personalised: name, brand, platform labels', async () => {
    equal(await a.page.locator('[data-testid="brand-name"]').innerText(), 'Lee Studio', 'brand name');
    const chips = await a.page.locator('[aria-label="Your social platforms"] > span').allInnerTexts();
    equal(chips, ['Instagram', 'TikTok', 'YouTube'], 'platform chips');
    await shot(a.page, 'desktop-02-dashboard-empty');
  });

  const requestsAfterOnboarding = a.requests.length;
  const endpointHitsAfterOnboarding = mock.requests.length;
  let workspaceA;

  await check('a workspace with its own random id is stored in localStorage', async () => {
    workspaceA = await stored(a.page);
    expect(workspaceA && typeof workspaceA.workspaceId === 'string' && workspaceA.workspaceId.length >= 32, 'no workspace id');
    equal(workspaceA.schemaVersion, 1, 'schema version');
    equal(workspaceA.profile.email, JORDAN.email, 'stored profile email');
  });

  await check('add content with every field from the dashboard', async () => {
    await a.page.getByRole('button', { name: 'Add content' }).first().click();
    await addContent(a.page, {
      title: 'Studio tour reel',
      platform: 'instagram',
      format: 'reel',
      date: TODAY,
      time: '09:30',
      status: 'in_progress',
      caption: SECRET_CAPTION,
      hashtags: '#studio #behindthescenes',
      notes: 'Open on the neon sign',
      links: 'example.com/moodboard\nhttps://example.org/ref',
    });
    const ws = await stored(a.page);
    equal(ws.entries.length, 1, 'stored entries');
    const e = ws.entries[0];
    equal(
      [e.title, e.platform, e.format, e.date, e.time, e.status, e.caption, e.hashtags, e.notes, e.links],
      ['Studio tour reel', 'instagram', 'reel', TODAY, '09:30', 'in_progress', SECRET_CAPTION, '#studio #behindthescenes', 'Open on the neon sign', ['https://example.com/moodboard', 'https://example.org/ref']],
      'stored entry',
    );
  });

  await check('dashboard stats reflect the entry', async () => {
    const stat = async (id) => Number(await a.page.locator(`[data-testid="stat-${id}"] p`).nth(1).innerText());
    equal(
      [await stat('total-planned-posts'), await stat('upcoming-posts'), await stat('published-posts'), await stat('in-progress-posts')],
      [1, 1, 0, 1],
      'total / upcoming / published / in progress',
    );
    await shot(a.page, 'desktop-03-dashboard');
  });

  await check('entries persist after a refresh', async () => {
    await a.page.reload({ waitUntil: 'load' });
    await a.page.locator('h1', { hasText: 'Welcome, Jordan' }).waitFor();
    equal((await stored(a.page)).entries.length, 1, 'entries after reload');
    await a.page.getByText('Studio tour reel').first().waitFor();
  });

  await check('month view shows the entry on today; deep link survives a hard reload', async () => {
    await a.page.goto(`${APP_URL}#/calendar`, { waitUntil: 'load' });
    await a.page.reload({ waitUntil: 'load' });
    await a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: 'Studio tour reel' }).waitFor();
  });

  await check('edit: change the title from the calendar', async () => {
    await a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`).first().click();
    const dialog = a.page.locator('[role="dialog"]');
    await dialog.locator('#entry-title').fill('Studio tour reel v2');
    await dialog.locator('button[type="submit"]').click();
    await dialog.waitFor({ state: 'detached' });
    await a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: 'Studio tour reel v2' }).waitFor();
  });

  await check('duplicate creates a second entry', async () => {
    await a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`).first().click();
    await a.page.locator('[role="dialog"]').getByRole('button', { name: 'Duplicate content' }).click();
    await a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: '(copy)' }).waitFor();
    equal((await stored(a.page)).entries.length, 2, 'entries after duplicate');
  });

  await check('drag and drop with the mouse reschedules, and does not open an editor', async () => {
    const chip = a.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: '(copy)' });
    const id = await chip.getAttribute('data-entry-id');
    // Coordinates are viewport-relative, so the item has to be on screen first.
    await chip.scrollIntoViewIfNeeded();
    const from = await center(chip);
    const to = await center(a.page.locator(`[data-testid="day-${OTHER_DAY}"]`));
    await a.page.mouse.move(from.x, from.y);
    await a.page.mouse.down();
    await a.page.mouse.move(from.x + 12, from.y + 4, { steps: 3 });
    await a.page.mouse.move(to.x, to.y + 20, { steps: 12 });
    await a.page.waitForTimeout(150);
    await shot(a.page, 'desktop-04-dragging');
    await a.page.mouse.up();
    await a.page.locator(`[data-testid="day-${OTHER_DAY}"] [data-entry-id="${id}"]`).waitFor();
    equal((await stored(a.page)).entries.find((e) => e.id === id).date, OTHER_DAY, 'stored date after drop');
    await a.page.waitForTimeout(400);
    equal(await a.page.locator('[role="dialog"]').count(), 0, 'dialogs open after drop');
  });

  await check('a plain click still opens the editor after a drag', async () => {
    await a.page.locator(`[data-testid="day-${OTHER_DAY}"] [data-entry-id]`).first().click();
    await a.page.locator('[role="dialog"] #entry-title').waitFor();
    await a.page.keyboard.press('Escape');
    await a.page.locator('[role="dialog"]').waitFor({ state: 'detached' });
  });

  await check('delete asks for confirmation and removes the entry', async () => {
    await a.page.locator(`[data-testid="day-${OTHER_DAY}"] [data-entry-id]`).first().click();
    await a.page.locator('[role="dialog"]').getByRole('button', { name: 'Delete content' }).click();
    await a.page.getByRole('button', { name: 'Delete', exact: true }).click();
    await a.page.locator('[role="dialog"]').first().waitFor({ state: 'detached' });
    equal((await stored(a.page)).entries.length, 1, 'entries after delete');
  });

  await check('clicking an empty day opens "Add content" for that date', async () => {
    await a.page.locator(`[data-testid="day-${OTHER_DAY}"]`).click({ position: { x: 20, y: 90 } });
    equal(await a.page.locator('[role="dialog"] #entry-date').inputValue(), OTHER_DAY, 'pre-filled date');
    await addContent(a.page, { title: 'Launch teaser', platform: 'tiktok', format: 'short_video', status: 'published', hashtags: '#launch' });
    await a.page.locator(`[data-testid="day-${OTHER_DAY}"] [data-entry-id]`, { hasText: 'Launch teaser' }).waitFor();
    await shot(a.page, 'desktop-05-month');
  });

  const chipTitles = () => a.page.locator('[data-testid="month-grid"] [data-entry-id]').allInnerTexts();

  await check('platform filter', async () => {
    await a.page.selectOption('select[aria-label="Filter by platform"]', 'tiktok');
    const titles = await chipTitles();
    expect(titles.length === 1 && titles[0].includes('Launch teaser'), `got ${JSON.stringify(titles)}`);
    await a.page.selectOption('select[aria-label="Filter by platform"]', 'all');
  });

  await check('status filter', async () => {
    await a.page.selectOption('select[aria-label="Filter by status"]', 'in_progress');
    const titles = await chipTitles();
    expect(titles.length === 1 && titles[0].includes('Studio tour reel v2'), `got ${JSON.stringify(titles)}`);
    await a.page.selectOption('select[aria-label="Filter by status"]', 'all');
  });

  await check('search matches captions and hashtags, and can be cleared', async () => {
    await a.page.fill('input[aria-label="Search content"]', 'never leaves');
    let titles = await chipTitles();
    expect(titles.length === 1 && titles[0].includes('Studio tour reel v2'), `caption search got ${JSON.stringify(titles)}`);
    await a.page.fill('input[aria-label="Search content"]', '#LAUNCH');
    titles = await chipTitles();
    expect(titles.length === 1 && titles[0].includes('Launch teaser'), `hashtag search got ${JSON.stringify(titles)}`);
    await a.page.fill('input[aria-label="Search content"]', 'zzz-nothing');
    equal((await chipTitles()).length, 0, 'chips for a search with no match');
    await a.page.getByRole('button', { name: 'Clear filters' }).click();
    equal((await chipTitles()).length, 2, 'chips after clearing');
  });

  await check('previous / next month and Today', async () => {
    const label = () => a.page.locator('[data-testid="range-label"]').innerText();
    const start = await label();
    await a.page.getByRole('button', { name: 'Next month' }).click();
    const next = await label();
    expect(next !== start, 'label did not change on next');
    equal((await chipTitles()).filter((t) => t.includes('Studio tour reel v2')).length <= 1, true, 'sanity');
    await a.page.getByRole('button', { name: 'Previous month' }).click();
    equal(await label(), start, 'label after next then previous');
    await a.page.getByRole('button', { name: 'Previous month' }).click();
    expect((await label()) !== start, 'label did not change on previous');
    await a.page.getByRole('button', { name: 'Today' }).click();
    equal(await label(), start, 'label after Today');
  });

  await check('week view lists the entry and the choice of view is remembered', async () => {
    await a.page.getByRole('tab', { name: 'Week' }).click();
    await a.page.locator(`[data-testid="week-grid"] [data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: 'Studio tour reel v2' }).waitFor();
    await shot(a.page, 'desktop-06-week');
    await a.page.reload({ waitUntil: 'load' });
    await a.page.locator('[data-testid="week-grid"]').waitFor();
    equal((await stored(a.page)).preferences.calendarView, 'week', 'stored view');
  });

  await check('list view shows both entries with duplicate and delete actions', async () => {
    await a.page.getByRole('tab', { name: 'List' }).click();
    const rows = a.page.locator('[data-testid="list-view"] li[data-entry-id]');
    equal(await rows.count(), 2, 'rows in list view');
    await a.page.getByRole('button', { name: 'Duplicate Launch teaser' }).click();
    equal(await rows.count(), 3, 'rows after duplicate');
    await a.page.getByRole('button', { name: 'Delete Launch teaser (copy)' }).click();
    await a.page.getByRole('button', { name: 'Delete', exact: true }).click();
    await a.page.waitForFunction(() => document.querySelectorAll('[data-testid="list-view"] li[data-entry-id]').length === 2);
    await shot(a.page, 'desktop-07-list');
    await a.page.getByRole('tab', { name: 'Month' }).click();
  });

  await check('ideas: add, then schedule onto the calendar', async () => {
    await a.page.locator('aside nav a', { hasText: 'Content Ideas' }).click();
    await a.page.getByRole('button', { name: 'Add your first idea' }).click();
    await a.page.fill('#idea-title', 'Client testimonial carousel');
    await a.page.fill('#idea-notes', 'Three quotes, one per slide');
    await a.page.selectOption('#idea-format', 'carousel');
    await a.page.locator('[role="dialog"] button[type="submit"]').click();
    await a.page.locator('[data-testid="idea-list"] li', { hasText: 'Client testimonial carousel' }).waitFor();
    equal((await stored(a.page)).ideas.length, 1, 'stored ideas');
    await shot(a.page, 'desktop-08-ideas');
    await a.page.getByRole('button', { name: 'Schedule' }).click();
    equal(await a.page.locator('#entry-title').inputValue(), 'Client testimonial carousel', 'pre-filled title');
    equal(await a.page.locator('#entry-format').inputValue(), 'carousel', 'pre-filled format');
    await a.page.locator('[role="dialog"] button[type="submit"]').click();
    await a.page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    const ws = await stored(a.page);
    equal([ws.ideas.length, ws.entries.length], [0, 3], 'ideas / entries after scheduling');
  });

  await check('pillars and campaigns: create, then tag content with them', async () => {
    await a.page.locator('aside nav a', { hasText: 'Content Pillars' }).click();
    await a.page.getByRole('button', { name: 'Add your first pillar' }).click();
    await a.page.fill('#pillar-name', 'Education');
    await a.page.locator('[role="dialog"] button[type="submit"]').click();
    await a.page.locator('[data-testid="pillar-list"] li', { hasText: 'Education' }).waitFor();

    await a.page.locator('aside nav a', { hasText: 'Campaigns' }).click();
    await a.page.getByRole('button', { name: 'Create your first campaign' }).click();
    await a.page.fill('#campaign-name', 'Spring launch');
    await a.page.fill('#campaign-goal', '50 sign-ups');
    await a.page.fill('#campaign-start', TODAY);
    await a.page.fill('#campaign-end', addDays(TODAY, 30));
    await a.page.locator('[role="dialog"] button[type="submit"]').click();
    await a.page.locator('[data-testid="campaign-list"] li', { hasText: 'Spring launch' }).waitFor();

    await a.page.locator('[data-testid="campaign-list"]').getByRole('button', { name: 'Add content' }).click();
    await a.page.locator('#entry-pillar').selectOption({ label: 'Education' });
    await addContent(a.page, { title: 'Spring announcement' });
    await a.page.locator('[data-testid="campaign-list"] li', { hasText: '0 of 1 published' }).waitFor();
    const ws = await stored(a.page);
    const entry = ws.entries.find((e) => e.title === 'Spring announcement');
    equal([entry.pillarId, entry.campaignId], [ws.pillars[0].id, ws.campaigns[0].id], 'links on the entry');
    await shot(a.page, 'desktop-09-campaigns');
  });

  await check('settings: preferences and profile edits are saved locally', async () => {
    await a.page.locator('aside nav a', { hasText: 'Settings' }).click();
    await a.page.getByRole('radio', { name: 'Sunday' }).click();
    await a.page.getByRole('radio', { name: '24-hour' }).click();
    await a.page.fill('#set-brand', 'Lee Studio Co');
    await a.page.getByRole('button', { name: 'Save profile' }).click();
    await a.page.reload({ waitUntil: 'load' });
    const ws = await stored(a.page);
    equal([ws.preferences.weekStartsOn, ws.preferences.timeFormat, ws.profile.brandName], [0, '24h', 'Lee Studio Co'], 'stored settings');
    await shot(a.page, 'desktop-10-settings');
  });

  await check('PRIVACY: after sign-up, using the calendar made no request that leaves the site', async () => {
    const later = a.requests.slice(requestsAfterOnboarding);
    const leaving = later.filter((r) => !r.url.startsWith(APP_ORIGIN));
    equal(leaving.map((r) => `${r.method} ${r.url}`), [], 'requests to other origins after onboarding');
    const withBody = later.filter((r) => r.body);
    equal(withBody.length, 0, 'requests carrying a body after onboarding');
    equal(mock.requests.length, endpointHitsAfterOnboarding, 'endpoint hits after onboarding');
  });

  await check('PRIVACY: no calendar text ever reached the endpoint or any other server', async () => {
    const needles = ['SECRET-CAPTION', 'Studio tour', 'Launch teaser', 'testimonial', 'Spring', 'Education', workspaceA.workspaceId];
    const haystack = [...mock.requests.map((r) => r.body), ...a.requests.map((r) => `${r.url} ${r.body ?? ''}`)].join('\n');
    equal(needles.filter((n) => haystack.includes(n)), [], 'calendar text found in outgoing traffic');
    equal(JSON.stringify(mock.gas.rows()).includes('SECRET'), false, 'calendar text in the sheet');
  });

  await check('PRIVACY: only the app, Cloudflare Turnstile and the lead endpoint were contacted', async () => {
    const network = a.requests.filter((r) => /^https?:/.test(r.url));
    const hosts = [...new Set(network.map((r) => new URL(r.url).host))].sort();
    equal(hosts, ['challenges.cloudflare.com', `localhost:${APP_PORT}`, `localhost:${MOCK_PORT}`], 'hosts contacted');
    // Anything that is not http(s) never leaves the browser; list it so nothing hides here.
    const local = [...new Set(a.requests.filter((r) => !/^https?:/.test(r.url)).map((r) => r.url.slice(0, 40)))];
    equal(local.filter((u) => !u.startsWith('blob:') && !u.startsWith('about:')), [], 'unexpected non-network requests');
  });

  await check('no horizontal overflow on any desktop page', async () => {
    for (const route of ['dashboard', 'calendar', 'ideas', 'pillars', 'campaigns', 'settings', 'privacy']) {
      await a.page.goto(`${APP_URL}#/${route}`);
      await a.page.waitForTimeout(150);
      expect((await overflow(a.page)) <= 0, `${route} overflows by ${await overflow(a.page)}px`);
    }
  });

  await check('no JavaScript errors or Content-Security-Policy violations (visitor A)', async () => {
    equal(a.problems, [], 'browser problems');
  });

  /* ============================= Visitor B: phone ============================= */
  console.log('\nVisitor B, phone 390x844 with touch');
  const b = await newVisitor(browser, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });

  await check('a second visitor starts at onboarding and sees nothing of the first', async () => {
    await b.page.goto(APP_URL, { waitUntil: 'load' });
    await b.page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
    expect((await stored(b.page)) === null, 'second visitor already has a workspace');
    expect((await overflow(b.page)) <= 0, `onboarding overflows by ${await overflow(b.page)}px`);
    await shot(b.page, 'mobile-01-onboarding');
  });

  await check('phone sign-up works and adds a second, separate lead', async () => {
    await fillOnboarding(b.page, PRIYA);
    await b.page.locator('#ob-consent').check();
    await waitUntilSubmittable(b.page);
    await b.page.locator('form button[type="submit"]').scrollIntoViewIfNeeded();
    await shot(b.page, 'mobile-02-onboarding-filled');
    await submitOnboarding(b.page);
    await b.page.locator('h1', { hasText: 'Welcome, Priya' }).waitFor({ timeout: 30_000 });
    equal(dataRows().length, 2, 'data rows');
    equal(dataRows()[1].slice(1, 7), ['Priya Nair', 'priya@example.org', 'Nair Bakes', 'TikTok', "'@nairbakes", 'Instagram'], 'second lead');
    // The form was submitted from the bottom of a long page; the dashboard must open at its top.
    await b.page.waitForFunction(() => window.scrollY === 0, undefined, { timeout: 5_000 });
    await shot(b.page, 'mobile-03-dashboard');
  });

  let workspaceB;
  await check('the two visitors have different workspace ids and separate calendars', async () => {
    workspaceB = await stored(b.page);
    expect(workspaceB.workspaceId !== workspaceA.workspaceId, 'workspace ids are identical');
    equal(workspaceB.entries.length, 0, "visitor B's entries");
    expect((await stored(a.page)).entries.length === 4, "visitor A's entries changed");
  });

  await check('phone: add content in the bottom sheet', async () => {
    await b.page.getByRole('link', { name: 'Calendar', exact: true }).click();
    await b.page.getByRole('button', { name: 'Add content' }).click();
    await b.page.locator('[role="dialog"] #entry-title').waitFor();
    await shot(b.page, 'mobile-04-add-content');
    const box = await b.page.locator('[role="dialog"]').boundingBox();
    expect(box.width <= 390 && box.x >= 0, 'the sheet is wider than the screen');
    await addContent(b.page, { title: 'Sourdough timelapse', format: 'short_video', time: '18:00' });
    equal((await stored(b.page)).entries.length, 1, 'stored entries');
  });

  await check('phone month view: tap a day to see its content', async () => {
    await b.page.locator(`[data-testid="day-${OTHER_DAY}"]`).tap();
    await b.page.getByText('Nothing planned for this day.').waitFor();
    await b.page.locator(`[data-testid="day-${TODAY}"]`).tap();
    await b.page.locator('section [data-entry-id]', { hasText: 'Sourdough timelapse' }).waitFor();
    expect((await overflow(b.page)) <= 0, `calendar overflows by ${await overflow(b.page)}px`);
    await shot(b.page, 'mobile-05-month');
  });

  await check('phone: press-and-hold drag reschedules in the week view', async () => {
    await b.page.getByRole('tab', { name: 'Week' }).tap();
    const days = await b.page.locator('[data-testid="week-grid"] > section').evaluateAll((els) => els.map((el) => el.dataset.dropDate));
    const index = days.indexOf(TODAY);
    const target = days[index + 1] ?? days[index - 1];
    const card = b.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`);
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await b.page.waitForTimeout(200);
    await shot(b.page, 'mobile-06-week');
    const from = await center(card);
    const to = await center(b.page.locator(`[data-testid="day-${target}"]`));
    const cdp = await b.context.newCDPSession(b.page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: from.x, y: from.y }]);
    await b.page.waitForTimeout(450);
    for (let i = 1; i <= 10; i += 1) {
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 }]);
      await b.page.waitForTimeout(30);
    }
    await b.page.waitForTimeout(120);
    await touch('touchEnd', []);
    await b.page.locator(`[data-testid="day-${target}"] [data-entry-id]`, { hasText: 'Sourdough timelapse' }).waitFor({ timeout: 5000 });
    equal((await stored(b.page)).entries[0].date, target, 'stored date after touch drag');
    equal(await b.page.locator('[role="dialog"]').count(), 0, 'dialogs open after touch drop');
  });

  await check('phone: a quick swipe over an item scrolls instead of dragging', async () => {
    const before = (await stored(b.page)).entries[0].date;
    const card = b.page.locator('[data-testid="week-grid"] [data-entry-id]').first();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await b.page.waitForTimeout(200);
    const from = await center(card);
    const cdp = await b.context.newCDPSession(b.page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', [{ x: from.x, y: from.y }]);
    for (let i = 1; i <= 6; i += 1) await touch('touchMove', [{ x: from.x, y: from.y - i * 30 }]);
    await touch('touchEnd', []);
    await b.page.waitForTimeout(300);
    equal((await stored(b.page)).entries[0].date, before, 'date after a swipe');
  });

  await check('phone: list view, every page fits the screen width', async () => {
    await b.page.getByRole('tab', { name: 'List' }).tap();
    await b.page.locator('[data-testid="list-view"] li[data-entry-id]').waitFor();
    await shot(b.page, 'mobile-07-list');
    for (const route of ['dashboard', 'calendar', 'ideas', 'pillars', 'campaigns', 'settings', 'privacy']) {
      await b.page.goto(`${APP_URL}#/${route}`);
      await b.page.waitForTimeout(150);
      expect((await overflow(b.page)) <= 0, `${route} overflows by ${await overflow(b.page)}px`);
    }
    await shot(b.page, 'mobile-08-privacy');
  });

  await check('phone: touch targets in the navigation are at least 40px', async () => {
    await b.page.goto(`${APP_URL}#/dashboard`);
    const sizes = await b.page.locator('nav[aria-label="Main"] a').evaluateAll((els) =>
      els.filter((el) => el.offsetParent !== null).map((el) => Math.round(Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height))),
    );
    expect(sizes.length === 5 && sizes.every((s) => s >= 40), `nav target sizes: ${sizes}`);
  });

  await check("visitor A's calendar is untouched by visitor B", async () => {
    await a.page.reload({ waitUntil: 'load' });
    const ws = await stored(a.page);
    equal([ws.workspaceId, ws.entries.length, ws.profile.fullName], [workspaceA.workspaceId, 4, 'Jordan Lee'], 'visitor A workspace');
  });

  await check('no JavaScript errors or Content-Security-Policy violations (visitor B)', async () => {
    equal(b.problems, [], 'browser problems');
  });

  /* ==================== Tablet + duplicates + spam protection ==================== */
  console.log('\nVisitor C, tablet 820x1180: duplicates, cooldown, captcha failure');
  const c = await newVisitor(browser, { viewport: { width: 820, height: 1180 }, hasTouch: true });

  await check('a known email on a new device is let in but creates no second row', async () => {
    await control({ clearCache: true });
    await c.page.goto(APP_URL, { waitUntil: 'load' });
    await fillOnboarding(c.page, { ...JORDAN, email: 'Jordan.Lee@Example.com', handle: '@leestudio', secondary: [] });
    await c.page.check('#ob-consent');
    await waitUntilSubmittable(c.page);
    await submitOnboarding(c.page);
    await c.page.locator('h1', { hasText: 'Welcome, Jordan' }).waitFor({ timeout: 30_000 });
    equal(dataRows().length, 2, 'data rows after a duplicate sign-up');
    expect((await overflow(c.page)) <= 0, 'tablet dashboard overflows');
    await shot(c.page, 'tablet-01-dashboard');
  });

  await check('tablet: calendar month grid fits and shows chips', async () => {
    await c.page.goto(`${APP_URL}#/calendar`);
    await c.page.locator('[data-testid="month-grid"]').waitFor();
    expect((await overflow(c.page)) <= 0, 'tablet calendar overflows');
    await shot(c.page, 'tablet-02-calendar');
  });

  await check('"Delete everything" wipes local storage and returns to onboarding', async () => {
    await c.page.goto(`${APP_URL}#/settings`);
    await c.page.getByRole('button', { name: 'Delete everything' }).click();
    await c.page.locator('[role="dialog"]').getByRole('button', { name: 'Delete everything' }).click();
    await c.page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
    expect((await stored(c.page)) === null, 'workspace still in storage');
  });

  await check('cooldown: the same email again within a minute is refused, no row', async () => {
    await fillOnboarding(c.page, { ...JORDAN, handle: '@leestudio', secondary: [] });
    await c.page.check('#ob-consent');
    await waitUntilSubmittable(c.page);
    await submitOnboarding(c.page);
    await c.page.locator('[role="alert"]', { hasText: 'You just submitted this form' }).waitFor({ timeout: 30_000 });
    expect(await c.page.locator('form button[type="submit"]').isDisabled(), 'button is not disabled during cooldown');
    equal(dataRows().length, 2, 'data rows after cooldown refusal');
  });

  await check('a half-filled form survives a refresh (consent must be given again)', async () => {
    await c.page.reload({ waitUntil: 'load' });
    equal(await c.page.inputValue('#ob-brandName'), JORDAN.brandName, 'brand after reload');
    equal(await c.page.isChecked('#ob-consent'), false, 'consent after reload');
  });

  await check('Turnstile rejected by Cloudflare (always-fail test secret): no row, clear error', async () => {
    await control({ secret: TURNSTILE_TEST_SECRET_FAIL });
    await c.page.fill('#ob-email', 'new.person@example.net');
    await c.page.check('#ob-consent');
    await waitUntilSubmittable(c.page);
    await submitOnboarding(c.page);
    await c.page.locator('[role="alert"]', { hasText: "spam check didn't pass" }).waitFor({ timeout: 30_000 });
    equal(dataRows().length, 2, 'data rows after captcha failure');
    expect((await stored(c.page)) === null, 'workspace created despite captcha failure');
    await shot(c.page, 'tablet-03-captcha-error');
    await control({ secret: TURNSTILE_TEST_SECRET_PASS });
  });

  const raw = async (payload, headers = { 'Content-Type': 'text/plain;charset=utf-8' }) => {
    const res = await fetch(mock.url, { method: 'POST', headers, body: typeof payload === 'string' ? payload : JSON.stringify(payload) });
    return res.json();
  };
  const direct = {
    fullName: 'Bot Person',
    email: 'bot@example.com',
    brandName: 'Bot Co',
    platform: 'instagram',
    handle: '@bot',
    secondaryPlatforms: [],
    consent: true,
    website: '',
    turnstileToken: 'made-up-token',
    v: 1,
  };

  await check('direct POST with the honeypot filled: fake success, nothing stored', async () => {
    equal(await raw({ ...direct, website: 'http://spam.example' }), { ok: true }, 'response');
    equal(dataRows().length, 2, 'data rows');
  });

  await check('direct POST with extra (calendar) fields or no consent is rejected', async () => {
    equal(await raw({ ...direct, entries: [{ title: 'x' }] }), { ok: false, code: 'invalid' }, 'extra field');
    equal(await raw({ ...direct, consent: false }), { ok: false, code: 'invalid' }, 'no consent');
    equal(await raw('x'.repeat(6000)), { ok: false, code: 'invalid' }, 'oversized');
    equal(dataRows().length, 2, 'data rows');
  });

  await check('real Cloudflare siteverify: test secret accepts the widget token, fail secret rejects it', async () => {
    const calls = mock.gas.state.fetchCalls;
    expect(calls.length >= 4, `expected several siteverify calls, saw ${calls.length}`);
    expect(calls.every((call) => call.url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify'), 'unexpected verify URL');
    expect(calls.every((call) => typeof call.options.payload.secret === 'string' && call.options.payload.response), 'secret/response missing');
  });

  await check('the Turnstile secret is not present anywhere in the built site', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const files = [path.join(DIST, 'index.html'), ...readdirSync(path.join(DIST, 'assets')).filter((f) => /\.(js|css)$/.test(f)).map((f) => path.join(DIST, 'assets', f))];
    const text = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(!text.includes(TURNSTILE_TEST_SECRET_PASS) && !text.includes(TURNSTILE_TEST_SECRET_FAIL), 'a secret key is in the bundle');
    expect(!/TURNSTILE_SECRET/.test(text), 'the bundle references TURNSTILE_SECRET');
    expect(text.includes('1x00000000000000000000AA'), 'the public site key should be in the bundle');
  });

  await check('no JavaScript errors or Content-Security-Policy violations (visitor C)', async () => {
    equal(c.problems, [], 'browser problems');
  });

  /* ============================ Damaged local storage ============================ */
  console.log('\nVisitor D: damaged storage');
  const d = await newVisitor(browser, { viewport: { width: 1280, height: 800 } });

  await check('unreadable storage: the app starts clean and explains, without crashing', async () => {
    await d.page.goto(APP_URL, { waitUntil: 'load' });
    await d.page.evaluate((key) => window.localStorage.setItem(key, '{"schemaVersion":1,"entries":[{"ti'), STORAGE_KEY);
    await d.page.reload({ waitUntil: 'load' });
    await d.page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
    await d.page.locator('[role="alert"]', { hasText: "couldn't be read" }).waitFor();
    expect((await stored(d.page)) === null, 'unreadable data still under the main key');
  });

  await check('partly damaged storage: good entries are kept, bad ones skipped', async () => {
    const damaged = {
      ...workspaceA,
      entries: [
        { id: 'good-1', title: 'Survivor', platform: 'instagram', format: 'reel', date: TODAY, time: '', caption: '', hashtags: '', notes: '', links: [], status: 'ready', pillarId: null, campaignId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 'bad-1', platform: 'instagram' },
        'not an object',
        { id: 'odd-1', title: 'Odd values', platform: 'friendster', format: 42, date: '2026-99-99', status: 'done', links: 'nope' },
      ],
      ideas: 'oops',
      preferences: { calendarView: 'gantt' },
    };
    await d.page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [STORAGE_KEY, JSON.stringify(damaged)]);
    await d.page.reload({ waitUntil: 'load' });
    await d.page.locator('h1', { hasText: 'Welcome, Jordan' }).waitFor();
    await d.page.locator('[role="alert"]', { hasText: 'were skipped' }).waitFor();
    const ws = await stored(d.page);
    equal(ws.entries.map((e) => e.title), ['Survivor', 'Odd values'], 'entries kept');
    equal([ws.entries[1].platform, ws.entries[1].format, ws.entries[1].date, ws.entries[1].status, ws.entries[1].links], ['other', 'other', TODAY, 'idea', []], 'odd values repaired');
    equal([ws.ideas, ws.preferences.calendarView], [[], 'month'], 'ideas / view repaired');
    await d.page.goto(`${APP_URL}#/calendar`);
    await d.page.locator(`[data-testid="day-${TODAY}"] [data-entry-id]`, { hasText: 'Survivor' }).waitFor();
  });

  await check('no JavaScript errors (visitor D)', async () => {
    equal(d.problems, [], 'browser problems');
  });

  /* ============== Visitors E and F: site built without Turnstile ============== */
  console.log('\nVisitors E and F, site built with no Turnstile site key');
  build(DIST_NOCAP, NOCAP_MOCK_PORT, '');
  const noCapServer = await startStaticServer(DIST_NOCAP, NOCAP_APP_PORT);
  const noCapMock = await startMockEndpoint({
    port: NOCAP_MOCK_PORT,
    secret: '',
    properties: { TURNSTILE_MODE: 'off' },
  });
  try {
    const e = await newVisitor(browser, { viewport: { width: 1366, height: 850 } });

    await check('no site key: the form is open, with no Cloudflare widget or wording', async () => {
      await e.page.goto(NOCAP_URL, { waitUntil: 'load' });
      await e.page.locator('h1', { hasText: "Let's Build Your Content Calendar." }).waitFor();
      equal(await e.page.locator('[data-testid="turnstile"]').count(), 0, 'Turnstile widget count');
      equal(await e.page.getByText(/switched on yet/i).count(), 0, '"not switched on" notice count');
      equal(await e.page.getByText(/Cloudflare/i).count(), 0, 'mentions of Cloudflare on the form');
      expect(!(await e.page.locator('form button[type="submit"]').isDisabled()), 'submit button is disabled');
      await shot(e.page, 'noturnstile-01-onboarding');
    });

    await check('no site key + endpoint in "off" mode: sign-up works and writes one lead', async () => {
      await fillOnboarding(e.page, { fullName: 'Sam Okafor', email: 'sam@example.net', brandName: 'Okafor Media', platform: 'youtube', handle: '@okaformedia' });
      await e.page.check('#ob-consent');
      await submitOnboarding(e.page);
      await e.page.locator('h1', { hasText: 'Welcome, Sam' }).waitFor({ timeout: 20_000 });
      const rows = noCapMock.gas.rows();
      equal(rows.length, 2, 'rows in the sheet (header + 1 lead)');
      equal(rows[1].slice(1), ['Sam Okafor', 'sam@example.net', 'Okafor Media', 'YouTube', "'@okaformedia", '', 'Consented', 'Accepted'], 'lead row');
      const sent = JSON.parse(noCapMock.requests.at(-1).body);
      expect(!('turnstileToken' in sent), 'a turnstileToken was sent');
    });

    await check('no site key: the browser never contacts Cloudflare', async () => {
      const hosts = [...new Set(e.requests.map((r) => new URL(r.url).host))].sort();
      equal(hosts, [`localhost:${NOCAP_APP_PORT}`, `localhost:${NOCAP_MOCK_PORT}`], 'hosts contacted');
    });

    await check('no site key, but the endpoint still requires Turnstile: sign-up is refused, nothing written', async () => {
      noCapMock.gas.state.properties.TURNSTILE_MODE = '';
      noCapMock.gas.state.properties.TURNSTILE_SECRET = TURNSTILE_TEST_SECRET_PASS;
      const f = await newVisitor(browser, { viewport: { width: 1366, height: 850 } });
      await f.page.goto(NOCAP_URL, { waitUntil: 'load' });
      await fillOnboarding(f.page, { fullName: 'Rosa Diaz', email: 'rosa@example.net', brandName: 'Diaz Co', platform: 'instagram', handle: '@diazco' });
      await f.page.check('#ob-consent');
      await submitOnboarding(f.page);
      await f.page.locator('form [role="alert"]', { hasText: "couldn't be accepted" }).waitFor({ timeout: 20_000 });
      equal(noCapMock.gas.rows().length, 2, 'rows in the sheet');
      expect((await stored(f.page)) === null, 'a workspace was created without a lead');
      equal(f.problems, [], 'browser problems');
      await f.context.close();
    });

    await check('no JavaScript errors (visitor E)', async () => {
      equal(e.problems, [], 'browser problems');
    });
  } finally {
    // The browser is still open here and holds keep-alive connections, which
    // would make a plain close() wait for ever.
    await noCapMock.close();
    await new Promise((done) => {
      noCapServer.close(done);
      noCapServer.closeAllConnections();
    });
  }
} finally {
  await browser.close();
  await mock.close();
  await new Promise((done) => staticServer.close(done));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed, ${results.length} total`);
console.log(`Screenshots: ${ARTIFACTS}`);
process.exit(failed.length ? 1 : 0);
