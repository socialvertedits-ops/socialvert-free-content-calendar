/**
 * Runs apps-script/Code.gs outside Google, for tests and local development.
 *
 * The real file is loaded unmodified into a Node `vm` sandbox. The Google
 * services it calls (SpreadsheetApp, PropertiesService, CacheService,
 * LockService, UrlFetchApp, ...) are replaced by small in-memory stand-ins.
 *
 * This proves the script's own logic. It does not prove anything about
 * Google's infrastructure (deployment, permissions, quotas, CORS headers).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const CODE_PATH = fileURLToPath(new URL('../apps-script/Code.gs', import.meta.url));

/**
 * @param {object} options
 * @param {(url: string, options: object) => {status: number, body: string}} options.fetch
 *        Stand-in for UrlFetchApp.fetch (the Turnstile siteverify call).
 * @param {Record<string, string>} [options.properties] Initial Script Properties.
 */
export function createGasEnvironment({ fetch, properties = {}, codePath = CODE_PATH }) {
  const clock = { now: Date.UTC(2026, 0, 15, 12, 0, 0) };
  const state = {
    properties: { ...properties },
    cache: new Map(),
    sheets: new Map(),
    lockAvailable: true,
    fetchCalls: [],
    logs: [],
  };

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() {
      return clock.now;
    }
  }

  function makeSheet(name) {
    const rows = [];
    const sheet = {
      getName: () => name,
      getLastRow: () => rows.length,
      appendRow(values) {
        rows.push([...values]);
        return sheet;
      },
      setFrozenRows() {},
      getRange(row, col, numRows = 1, numCols = 1) {
        const cells = () =>
          rows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols));
        const range = {
          getValues: cells,
          setFontWeight: () => range,
          createTextFinder(text) {
            let entire = false;
            let matchCase = false;
            const finder = {
              matchEntireCell(v) {
                entire = v;
                return finder;
              },
              matchCase(v) {
                matchCase = v;
                return finder;
              },
              findNext() {
                const norm = (v) => {
                  // Sheets hides the leading apostrophe that marks a cell as text.
                  let s = String(v);
                  if (s.startsWith("'")) s = s.slice(1);
                  return matchCase ? s : s.toLowerCase();
                };
                const needle = norm(text);
                const hit = cells()
                  .flat()
                  .some((v) => (entire ? norm(v) === needle : norm(v).includes(needle)));
                return hit ? {} : null;
              },
            };
            return finder;
          },
        };
        return range;
      },
      __rows: rows,
    };
    return sheet;
  }

  const spreadsheet = {
    getSheetByName: (name) => state.sheets.get(name) ?? null,
    insertSheet(name) {
      const sheet = makeSheet(name);
      state.sheets.set(name, sheet);
      return sheet;
    },
  };

  const scriptProperties = {
    getProperty: (key) => (key in state.properties ? state.properties[key] : null),
    getProperties: () => ({ ...state.properties }),
    setProperty(key, value) {
      state.properties[key] = String(value);
    },
    setProperties(values) {
      for (const [k, v] of Object.entries(values)) state.properties[k] = String(v);
    },
    deleteProperty(key) {
      delete state.properties[key];
    },
  };

  const scriptCache = {
    get(key) {
      const item = state.cache.get(key);
      if (!item) return null;
      if (item.expires <= clock.now) {
        state.cache.delete(key);
        return null;
      }
      return item.value;
    },
    put(key, value, ttlSeconds = 600) {
      state.cache.set(key, { value: String(value), expires: clock.now + ttlSeconds * 1000 });
    },
    remove(key) {
      state.cache.delete(key);
    },
  };

  const sandbox = {
    Date: FakeDate,
    console: {
      log: (...a) => state.logs.push(['log', a.join(' ')]),
      error: (...a) => state.logs.push(['error', a.join(' ')]),
      warn: (...a) => state.logs.push(['warn', a.join(' ')]),
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
    },
    PropertiesService: { getScriptProperties: () => scriptProperties },
    CacheService: { getScriptCache: () => scriptCache },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => state.lockAvailable,
        releaseLock() {},
      }),
    },
    UrlFetchApp: {
      fetch(url, options) {
        state.fetchCalls.push({ url, options });
        const result = fetch(url, options);
        return {
          getResponseCode: () => result.status,
          getContentText: () => result.body,
        };
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        const output = {
          mimeType: 'text/plain',
          setMimeType(m) {
            output.mimeType = m;
            return output;
          },
          getContent: () => text,
        };
        return output;
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest(algorithm, text) {
        // Apps Script returns signed bytes.
        return [...createHash(algorithm).update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b));
      },
      formatDate(date, _timeZone, format) {
        if (format !== 'yyyy-MM-dd') throw new Error(`Harness only supports yyyy-MM-dd, got ${format}`);
        return new Date(date.getTime()).toISOString().slice(0, 10);
      },
    },
    Session: { getScriptTimeZone: () => 'Etc/UTC' },
  };

  vm.createContext(sandbox);
  vm.runInContext(readFileSync(codePath, 'utf8'), sandbox, { filename: 'Code.gs' });

  return {
    state,
    clock,
    /** Sends a raw request body, exactly as Apps Script would deliver it. */
    postRaw(contents) {
      const output = sandbox.doPost({ postData: { contents, type: 'text/plain' } });
      return JSON.parse(output.getContent());
    },
    post(payload) {
      return this.postRaw(JSON.stringify(payload));
    },
    get() {
      return JSON.parse(sandbox.doGet().getContent());
    },
    /** Rows of the Leads sheet, header included. */
    rows() {
      return state.sheets.get('Leads')?.__rows ?? [];
    },
    advance(seconds) {
      clock.now += seconds * 1000;
    },
  };
}
