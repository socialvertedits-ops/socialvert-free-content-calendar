/**
 * Tests for apps-script/Code.gs, run in Node against in-memory stand-ins for
 * the Google services (see gas-harness.mjs).
 *
 *   npm run test:backend
 *
 * Cloudflare is simulated here: a token of "good" passes, anything else
 * fails. The end-to-end test (e2e.mjs) uses Cloudflare's real test keys.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createGasEnvironment } from './gas-harness.mjs';

const SECRET = 'test-secret';

function fakeTurnstile({ hostname = 'socialvert.github.io', action = 'onboarding' } = {}) {
  return (_url, options) => {
    const { secret, response } = options.payload;
    const success = secret === SECRET && response === 'good';
    return {
      status: 200,
      body: JSON.stringify(success ? { success, hostname, action } : { success: false, 'error-codes': ['x'] }),
    };
  };
}

function env(overrides = {}) {
  return createGasEnvironment({
    fetch: overrides.fetch ?? fakeTurnstile(),
    properties: { TURNSTILE_SECRET: SECRET, ...overrides.properties },
  });
}

const lead = (overrides = {}) => ({
  fullName: 'Jordan Lee',
  email: 'jordan@example.com',
  brandName: 'Lee Studio',
  platform: 'instagram',
  handle: '@leestudio',
  secondaryPlatforms: ['tiktok', 'youtube'],
  consent: true,
  website: '',
  turnstileToken: 'good',
  v: 1,
  ...overrides,
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

/* ------------------------------------------------------------ happy path */

test('a valid lead creates the header row and exactly one data row', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead()), { ok: true });
  const rows = gas.rows();
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], [
    'Timestamp',
    'Full name',
    'Email',
    'Brand name',
    'Social media platform',
    'Social media handle',
    'Secondary platforms',
    'Consent status',
    'Submission status',
  ]);
  const [timestamp, ...rest] = rows[1];
  assert.ok(timestamp instanceof Date);
  assert.deepEqual(rest, [
    'Jordan Lee',
    'jordan@example.com',
    'Lee Studio',
    'Instagram',
    "'@leestudio",
    'TikTok, YouTube',
    'Consented',
    'Accepted',
  ]);
});

test('headers are written once, not on every submission', () => {
  const gas = env();
  gas.post(lead());
  gas.post(lead({ email: 'second@example.com' }));
  assert.equal(gas.rows().length, 3);
  assert.equal(gas.rows().filter((r) => r[0] === 'Timestamp').length, 1);
});

test('email is stored lower-cased and trimmed; primary platform is not repeated as secondary', () => {
  const gas = env();
  gas.post(lead({ email: '  Jordan@Example.COM ', secondaryPlatforms: ['instagram', 'tiktok', 'tiktok'] }));
  assert.equal(gas.rows()[1][2], 'jordan@example.com');
  assert.equal(gas.rows()[1][6], 'TikTok');
});

test('the GET health check exposes nothing', () => {
  assert.deepEqual(env().get(), { ok: true, service: 'socialvert-content-calendar-leads' });
});

/* -------------------------------------------------------------- Turnstile */

test('the secret and token are sent to Cloudflare siteverify, server-side', () => {
  const gas = env();
  gas.post(lead());
  assert.equal(gas.state.fetchCalls.length, 1);
  const call = gas.state.fetchCalls[0];
  assert.equal(call.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(call.options.method, 'post');
  // Spread: the object was created inside the vm sandbox, so its prototype differs.
  assert.deepEqual({ ...call.options.payload }, { secret: SECRET, response: 'good' });
});

test('a bad Turnstile token is rejected and writes nothing', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead({ turnstileToken: 'forged' })), { ok: false, code: 'captcha_failed' });
  assert.equal(gas.rows().length, 0);
});

test('a missing Turnstile token is rejected before Cloudflare is called', () => {
  const gas = env();
  const { turnstileToken, ...withoutToken } = lead();
  assert.deepEqual(gas.post(withoutToken), { ok: false, code: 'invalid' });
  assert.equal(gas.state.fetchCalls.length, 0);
});

test('with no TURNSTILE_SECRET configured the endpoint fails closed', () => {
  const gas = createGasEnvironment({ fetch: fakeTurnstile(), properties: {} });
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'server_misconfigured' });
  assert.equal(gas.state.fetchCalls.length, 0);
  assert.equal(gas.rows().length, 0);
});

test('TURNSTILE_MODE "off" accepts a lead with no token and never calls Cloudflare', () => {
  const gas = env({ properties: { TURNSTILE_MODE: 'off', TURNSTILE_SECRET: '' } });
  const { turnstileToken, ...withoutToken } = lead();
  assert.deepEqual(gas.post(withoutToken), { ok: true });
  assert.equal(gas.rows().length, 2);
  assert.equal(gas.state.fetchCalls.length, 0);
});

test('TURNSTILE_MODE "off" keeps every other check: validation, honeypot, duplicates, cooldown, daily limit', () => {
  const gas = env({ properties: { TURNSTILE_MODE: ' OFF ', DAILY_LIMIT: '2' } });
  const { turnstileToken, ...base } = lead();
  assert.equal(gas.post({ ...base, consent: false }).code, 'invalid');
  assert.equal(gas.post({ ...base, entries: [] }).code, 'invalid');
  assert.deepEqual(gas.post({ ...base, website: 'http://spam.example' }), { ok: true });
  assert.equal(gas.rows().length, 0);
  assert.deepEqual(gas.post(base), { ok: true });
  assert.equal(gas.post(base).code, 'cooldown');
  gas.clock.now += 61_000;
  assert.deepEqual(gas.post(base), { ok: true });
  assert.equal(gas.rows().length, 2);
  assert.deepEqual(gas.post({ ...base, email: 'second@example.com' }), { ok: true });
  assert.equal(gas.post({ ...base, email: 'third@example.com' }).code, 'daily_limit');
  assert.equal(gas.rows().length, 3);
  assert.equal(gas.state.fetchCalls.length, 0);
});

test('only the exact value "off" disables Turnstile; a visitor cannot switch it off', () => {
  for (const mode of ['', 'false', 'disabled', '0', 'offf']) {
    const gas = env({ properties: { TURNSTILE_MODE: mode } });
    const { turnstileToken, ...withoutToken } = lead();
    assert.equal(gas.post(withoutToken).code, 'invalid', `mode "${mode}"`);
    assert.equal(gas.post({ ...withoutToken, TURNSTILE_MODE: 'off' }).code, 'invalid');
    assert.equal(gas.post(lead({ turnstileToken: 'forged' })).code, 'captcha_failed');
    assert.equal(gas.rows().length, 0);
  }
});

test('Code.no-turnstile.gs: accepts leads, keeps every other check, never makes an outside request', () => {
  const codePath = fileURLToPath(new URL('../apps-script/Code.no-turnstile.gs', import.meta.url));
  const source = readFileSync(codePath, 'utf8');
  assert.ok(source.includes('@OnlyCurrentDoc'), 'asks only for the current spreadsheet');
  for (const word of ['UrlFetchApp', 'openById']) assert.ok(!source.includes(word), `must not use ${word}`);

  const gas = createGasEnvironment({
    fetch: () => {
      throw new Error('no outside request expected');
    },
    properties: { DAILY_LIMIT: '2' },
    codePath,
  });
  const { turnstileToken, ...base } = lead();
  assert.deepEqual(gas.get(), { ok: true, service: 'socialvert-content-calendar-leads' });
  assert.equal(gas.post({ ...base, consent: false }).code, 'invalid');
  assert.equal(gas.post({ ...base, entries: [] }).code, 'invalid');
  assert.equal(gas.post({ ...base, email: 'nope' }).code, 'invalid');
  assert.deepEqual(gas.post({ ...base, website: 'http://spam.example' }), { ok: true });
  assert.equal(gas.rows().length, 0);
  assert.deepEqual(gas.post(base), { ok: true });
  assert.deepEqual(gas.rows()[0], ['Timestamp', 'Full name', 'Email', 'Brand name', 'Social media platform', 'Social media handle', 'Secondary platforms', 'Consent status', 'Submission status']);
  assert.deepEqual(gas.rows()[1].slice(1), ['Jordan Lee', 'jordan@example.com', 'Lee Studio', 'Instagram', "'@leestudio", 'TikTok, YouTube', 'Consented', 'Accepted']);
  assert.equal(gas.post(base).code, 'cooldown');
  gas.clock.now += 61_000;
  assert.deepEqual(gas.post(base), { ok: true });
  assert.equal(gas.rows().length, 2);
  // A site built with the widget still sends a token; it is accepted and ignored.
  assert.deepEqual(gas.post(lead({ email: 'second@example.com' })), { ok: true });
  assert.equal(gas.post({ ...base, email: 'third@example.com' }).code, 'daily_limit');
  assert.equal(gas.rows().length, 3);
  gas.state.lockAvailable = false;
  gas.clock.now += 86_400_000;
  assert.equal(gas.post({ ...base, email: 'fourth@example.com' }).code, 'busy');
  assert.equal(gas.state.fetchCalls.length, 0);
});

test('a Cloudflare outage (HTTP 500 or thrown error) rejects the submission', () => {
  const down = env({ fetch: () => ({ status: 500, body: 'oops' }) });
  assert.deepEqual(down.post(lead()), { ok: false, code: 'captcha_failed' });
  const throws = env({
    fetch: () => {
      throw new Error('network');
    },
  });
  assert.deepEqual(throws.post(lead()), { ok: false, code: 'captcha_failed' });
  assert.equal(down.rows().length + throws.rows().length, 0);
});

test('ALLOWED_HOSTNAMES rejects a token solved on another website', () => {
  const gas = env({
    fetch: fakeTurnstile({ hostname: 'evil.example' }),
    properties: { ALLOWED_HOSTNAMES: 'socialvert.github.io, localhost' },
  });
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'captcha_failed' });
  const ok = env({
    fetch: fakeTurnstile({ hostname: 'socialvert.github.io' }),
    properties: { ALLOWED_HOSTNAMES: 'socialvert.github.io, localhost' },
  });
  assert.deepEqual(ok.post(lead()), { ok: true });
});

test('a token minted for a different Turnstile action is rejected', () => {
  const gas = env({ fetch: fakeTurnstile({ action: 'login' }) });
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'captcha_failed' });
});

/* ------------------------------------------------------------- duplicates */

test('the same email never creates a second row, and the reply does not reveal it', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead()), { ok: true });
  gas.advance(120);
  assert.deepEqual(gas.post(lead({ fullName: 'Someone Else', email: 'JORDAN@example.com' })), { ok: true });
  assert.equal(gas.rows().length, 2);
});

test('duplicates do not consume the daily allowance', () => {
  const gas = env({ properties: { DAILY_LIMIT: '2' } });
  gas.post(lead());
  gas.advance(120);
  gas.post(lead());
  gas.advance(120);
  assert.deepEqual(gas.post(lead({ email: 'other@example.com' })), { ok: true });
  assert.equal(gas.rows().length, 3);
});

/* ------------------------------------------------------ cooldown and limits */

test('the same email inside the cooldown window is refused, then allowed again after it', () => {
  const gas = env();
  gas.post(lead());
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'cooldown' });
  assert.equal(gas.state.fetchCalls.length, 1, 'cooldown must not spend a Cloudflare call');
  gas.advance(61);
  assert.deepEqual(gas.post(lead()), { ok: true });
  assert.equal(gas.rows().length, 2);
});

test('a failed captcha does not start a cooldown for that email', () => {
  const gas = env();
  assert.equal(gas.post(lead({ turnstileToken: 'forged' })).code, 'captcha_failed');
  assert.deepEqual(gas.post(lead()), { ok: true });
});

test('a busy sheet does not start a cooldown, so the visitor can retry at once', () => {
  const gas = env();
  gas.state.lockAvailable = false;
  assert.equal(gas.post(lead()).code, 'busy');
  gas.state.lockAvailable = true;
  assert.deepEqual(gas.post(lead()), { ok: true });
  assert.equal(gas.rows().length, 2);
});

test('the daily limit stops new rows and resets the next day', () => {
  const gas = env({ properties: { DAILY_LIMIT: '3' } });
  for (let i = 0; i < 3; i++) assert.deepEqual(gas.post(lead({ email: `user${i}@example.com` })), { ok: true });
  assert.deepEqual(gas.post(lead({ email: 'late@example.com' })), { ok: false, code: 'daily_limit' });
  assert.equal(gas.rows().length, 4);
  gas.advance(24 * 60 * 60);
  assert.deepEqual(gas.post(lead({ email: 'late@example.com' })), { ok: true });
  assert.equal(gas.rows().length, 5);
});

test('a burst of requests is throttled per minute and recovers', () => {
  const gas = env();
  const codes = [];
  for (let i = 0; i < 70; i++) codes.push(gas.post(lead({ turnstileToken: 'forged', email: `b${i}@example.com` })).code);
  assert.equal(codes.filter((c) => c === 'captcha_failed').length, 30, 'verification cap per minute');
  assert.equal(codes.filter((c) => c === 'rate_limited').length, 40);
  assert.equal(gas.state.fetchCalls.length, 30);
  gas.advance(61);
  assert.deepEqual(gas.post(lead()), { ok: true });
});

test('junk traffic is throttled before it is even parsed', () => {
  const gas = env();
  const results = [];
  for (let i = 0; i < 65; i++) results.push(gas.postRaw('not json').code);
  assert.equal(results.filter((c) => c === 'invalid').length, 60);
  assert.equal(results.filter((c) => c === 'rate_limited').length, 5);
});

test('if the sheet lock cannot be taken the client is told to retry', () => {
  const gas = env();
  gas.state.lockAvailable = false;
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'busy' });
  assert.equal(gas.rows().length, 0);
});

/* --------------------------------------------------------------- honeypot */

test('a filled honeypot gets a fake success and stores nothing', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead({ website: 'https://spam.example' })), { ok: true });
  assert.equal(gas.rows().length, 0);
  assert.equal(gas.state.fetchCalls.length, 0);
});

/* ------------------------------------------------ malformed and suspicious */

const INVALID = { ok: false, code: 'invalid' };

test('empty, oversized and non-JSON bodies are rejected', () => {
  const gas = env();
  assert.deepEqual(gas.postRaw(''), INVALID);
  assert.deepEqual(gas.postRaw('{'), INVALID);
  assert.deepEqual(gas.postRaw('[]'), INVALID);
  assert.deepEqual(gas.postRaw('null'), INVALID);
  assert.deepEqual(gas.postRaw('"text"'), INVALID);
  assert.deepEqual(gas.post(lead({ brandName: 'x'.repeat(5000) })), INVALID);
  assert.equal(gas.rows().length, 0);
});

test('a request with no body at all does not crash', () => {
  const gas = env();
  assert.deepEqual(gas.postRaw(undefined), INVALID);
});

test('unknown fields are rejected, so calendar content cannot be smuggled in', () => {
  const gas = env();
  assert.deepEqual(gas.post({ ...lead(), entries: [{ title: 'My post', caption: 'secret' }] }), INVALID);
  assert.deepEqual(gas.post({ ...lead(), workspaceId: 'abc' }), INVALID);
  assert.equal(gas.rows().length, 0);
});

test('consent is mandatory and must be the boolean true', () => {
  const gas = env();
  for (const consent of [false, 'true', 1, null, undefined]) {
    assert.deepEqual(gas.post(lead({ consent })), INVALID, `consent=${String(consent)}`);
  }
  assert.equal(gas.rows().length, 0);
});

test('invalid emails are rejected', () => {
  const gas = env();
  const bad = ['', 'plain', 'a@b', '@example.com', 'a b@example.com', 'a@exa mple.com', 'a@@example.com',
    'a@-example.com', 'a@example..com', '<a@example.com>', `${'x'.repeat(65)}@example.com`, 'a@example.com\nBcc: x'];
  for (const email of bad) assert.deepEqual(gas.post(lead({ email })), INVALID, email);
  assert.equal(gas.rows().length, 0);
});

test('wrong types, bad platforms and out-of-range values are rejected', () => {
  const gas = env();
  const cases = [
    { fullName: 'J' },
    { fullName: 12345 },
    { fullName: '12345' },
    { fullName: 'x'.repeat(81) },
    { brandName: '' },
    { platform: 'myspace' },
    { platform: ['instagram'] },
    { handle: '' },
    { handle: '@' },
    { handle: 'has\ttab' },
    { secondaryPlatforms: 'tiktok' },
    { secondaryPlatforms: ['nope'] },
    { secondaryPlatforms: Array(9).fill('tiktok') },
    { turnstileToken: 'x'.repeat(2049) },
    { v: 2 },
  ];
  for (const c of cases) assert.deepEqual(gas.post(lead(c)), INVALID, JSON.stringify(c).slice(0, 60));
  assert.equal(gas.rows().length, 0);
});

test('links and markup in name fields are treated as suspicious', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead({ fullName: 'Buy now http://spam.example' })), INVALID);
  assert.deepEqual(gas.post(lead({ fullName: '<script>alert(1)</script>' })), INVALID);
  assert.deepEqual(gas.post(lead({ brandName: 'https://spam.example' })), INVALID);
  assert.deepEqual(gas.post(lead({ handle: 'https://instagram.com/x' })), INVALID);
  assert.equal(gas.rows().length, 0);
});

test('values that look like spreadsheet formulas are neutralised', () => {
  const gas = env();
  gas.post(lead({ fullName: '=HYPERLINK("x") Jo', brandName: '+SUM(1) Co', handle: '-brand' }));
  const row = gas.rows()[1];
  assert.equal(row[1], '\'=HYPERLINK("x") Jo');
  assert.equal(row[3], "'+SUM(1) Co");
  assert.equal(row[5], "'-brand");
});

test('international names are accepted', () => {
  const gas = env();
  assert.deepEqual(gas.post(lead({ fullName: 'Zoë Müller-Åberg', brandName: 'Café Ñandú' })), { ok: true });
  assert.deepEqual(gas.post(lead({ fullName: '山田 太郎', email: 'yamada@example.jp' })), { ok: true });
  assert.equal(gas.rows().length, 3);
});

test('an unexpected internal error becomes a generic response, not a stack trace', () => {
  const gas = env();
  gas.state.sheets.set('Leads', {
    getLastRow() {
      throw new Error('Service Spreadsheets failed');
    },
  });
  assert.deepEqual(gas.post(lead()), { ok: false, code: 'server_error' });
  assert.ok(gas.state.logs.some(([level]) => level === 'error'));
});

/* ----------------------------------------------------------------- runner */

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`  ok    ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  FAIL  ${name}\n        ${String(err.message).split('\n').join('\n        ')}`);
  }
}
console.log(`\n${tests.length - failed} passed, ${failed} failed, ${tests.length} total`);
process.exit(failed ? 1 : 0);
