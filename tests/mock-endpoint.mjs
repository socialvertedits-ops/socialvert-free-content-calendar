/**
 * Local stand-in for the deployed Apps Script web app.
 *
 *   npm run mock:endpoint        ->  http://localhost:8787/exec
 *
 * It runs the real apps-script/Code.gs (via gas-harness.mjs) with an
 * in-memory sheet, and it verifies Turnstile tokens against the REAL
 * Cloudflare siteverify API using Cloudflare's published test secret. Pair it
 * with the test site key in .env.local:
 *
 *   VITE_APPS_SCRIPT_URL=http://localhost:8787/exec
 *   VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
 *
 * Like the real web app, a POST is answered with a 302 redirect to a second
 * URL that returns the JSON, so the browser's fetch is exercised the same way.
 *
 * Test-only helpers (not part of the real endpoint):
 *   GET  /__rows     the in-memory sheet as JSON
 *   POST /__control  {"lockAvailable": false} etc. to simulate failures
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createGasEnvironment } from './gas-harness.mjs';

/** Cloudflare's documented dummy secrets: always pass / always fail. */
export const TURNSTILE_TEST_SECRET_PASS = '1x0000000000000000000000000000000AA';
export const TURNSTILE_TEST_SECRET_FAIL = '2x0000000000000000000000000000000AA';

/**
 * UrlFetchApp.fetch is synchronous. To make a real HTTP call synchronously
 * from Node, run it in a short-lived child process.
 */
function syncHttpPost(url, options) {
  const script = `
    const [url, body] = process.argv.slice(1);
    fetch(url, { method: 'POST', body: new URLSearchParams(JSON.parse(body)) })
      .then(async (r) => process.stdout.write(JSON.stringify({ status: r.status, body: await r.text() })))
      .catch((e) => { process.stdout.write(JSON.stringify({ error: String(e) })); });
  `;
  const child = spawnSync(process.execPath, ['-e', script, url, JSON.stringify(options.payload ?? {})], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  const result = JSON.parse(child.stdout || '{"error":"no output"}');
  if (result.error) throw new Error(result.error);
  return result;
}

export function startMockEndpoint({ port = 8787, secret = TURNSTILE_TEST_SECRET_PASS, properties = {} } = {}) {
  const gas = createGasEnvironment({
    fetch: syncHttpPost,
    properties: { TURNSTILE_SECRET: secret, ...properties },
  });
  // Use the real clock so cooldowns behave as they would in production.
  const tick = () => {
    gas.clock.now = Date.now();
  };

  const pending = new Map();
  const requests = [];

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Access-Control-Allow-Origin': '*', ...headers });
    res.end(body);
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      tick();
      if (req.method === 'OPTIONS') {
        // Apps Script cannot answer a preflight. Neither does the mock, so a
        // client that triggers one fails here exactly as it would in production.
        res.writeHead(405);
        res.end();
        return;
      }
      if (req.method === 'POST' && url.pathname === '/exec') {
        requests.push({ contentType: req.headers['content-type'] ?? '', body });
        const result = gas.postRaw(body);
        const key = randomUUID();
        pending.set(key, JSON.stringify(result));
        send(res, 302, '', { Location: `http://localhost:${port}/echo?key=${key}` });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/echo') {
        const key = url.searchParams.get('key');
        const payload = pending.get(key);
        pending.delete(key);
        if (!payload) return send(res, 404, 'not found');
        return send(res, 200, payload, { 'Content-Type': 'application/json' });
      }
      if (req.method === 'GET' && url.pathname === '/exec') {
        return send(res, 200, JSON.stringify(gas.get()), { 'Content-Type': 'application/json' });
      }
      if (req.method === 'GET' && url.pathname === '/__rows') {
        return send(res, 200, JSON.stringify(gas.rows()), { 'Content-Type': 'application/json' });
      }
      if (req.method === 'POST' && url.pathname === '/__control') {
        const control = JSON.parse(body || '{}');
        if ('lockAvailable' in control) gas.state.lockAvailable = Boolean(control.lockAvailable);
        if ('secret' in control) gas.state.properties.TURNSTILE_SECRET = control.secret;
        if (control.clearCache) gas.state.cache.clear();
        return send(res, 200, '{"ok":true}', { 'Content-Type': 'application/json' });
      }
      send(res, 404, 'not found');
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://localhost:${port}/exec`,
        gas,
        /** Every POST body the endpoint received, for privacy assertions. */
        requests,
        close: () =>
          new Promise((done) => {
            server.close(done);
            server.closeAllConnections();
          }),
      }),
    );
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const endpoint = await startMockEndpoint({ port: Number(process.env.PORT) || 8787 });
  console.log(`Mock lead endpoint running at ${endpoint.url}`);
  console.log('Verifying Turnstile tokens with Cloudflare test secret (always passes).');
  console.log('Sheet contents: http://localhost:8787/__rows');
}
