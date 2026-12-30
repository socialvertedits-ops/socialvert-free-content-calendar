/**
 * @OnlyCurrentDoc
 *
 * SocialVert Content Calendar: lead capture endpoint (Google Apps Script).
 * Version WITHOUT Cloudflare Turnstile.
 *
 * Receives the onboarding form from the static site and appends ONE row per
 * valid, new lead to the Google Sheet this script is attached to. It never
 * receives calendar content: the site does not send any, and this script
 * rejects every field it does not know.
 *
 * This version asks Google for one permission only: the spreadsheet it is
 * attached to. It makes no outside requests. Use Code.gs instead when you
 * want the Cloudflare Turnstile check.
 *
 * SETUP
 *   1. Open the Google Sheet, then Extensions > Apps Script, paste this file.
 *   2. Run the function "setup" once and allow the permission.
 *   3. Deploy > New deployment > Web app > Execute as "Me",
 *      Who has access "Anyone". Copy the /exec URL into the site config.
 *   Optional Script Property: DAILY_LIMIT (accepted leads per day, default 500).
 */

var CONFIG = {
  SHEET_NAME: 'Leads',
  HEADERS: [
    'Timestamp',
    'Full name',
    'Email',
    'Brand name',
    'Social media platform',
    'Social media handle',
    'Secondary platforms',
    'Consent status',
    'Submission status',
  ],
  EMAIL_COLUMN: 3,

  // Request shape
  MAX_BODY_CHARS: 4096,
  ALLOWED_KEYS: [
    'fullName',
    'email',
    'brandName',
    'platform',
    'handle',
    'secondaryPlatforms',
    'consent',
    'website',
    'turnstileToken',
    'v',
  ],
  PLATFORMS: {
    instagram: 'Instagram',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    facebook: 'Facebook',
    linkedin: 'LinkedIn',
    x: 'X (Twitter)',
    threads: 'Threads',
    pinterest: 'Pinterest',
    other: 'Other',
  },

  // Rate limits (see docs/SPAM_PROTECTION.md for the reasoning)
  DEFAULT_DAILY_LIMIT: 500, // accepted leads per day
  MAX_REQUESTS_PER_MINUTE: 60, // every request that reaches the script
  EMAIL_COOLDOWN_SECONDS: 60, // same email, after it was accepted
};

/* --------------------------------------------------------------- Entry points */

function doPost(e) {
  var result;
  try {
    result = handleSubmission_(e);
  } catch (err) {
    console.error('Unhandled error: ' + (err && err.stack ? err.stack : err));
    result = fail_('server_error');
  }
  return json_(result);
}

/** Health check. Opening the /exec URL in a browser shows this. */
function doGet() {
  return json_({ ok: true, service: 'socialvert-content-calendar-leads' });
}

/* -------------------------------------------------------------------- Handler */

function handleSubmission_(e) {
  var body = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';

  // 1. Payload size. Checked before anything is parsed.
  if (body.length === 0 || body.length > CONFIG.MAX_BODY_CHARS) return fail_('invalid');

  // 2. Global burst limit. Cheap, and applies to junk traffic too.
  if (!allowWithinWindow_('req', 60, CONFIG.MAX_REQUESTS_PER_MINUTE)) return fail_('rate_limited');

  // 3. Shape: a flat JSON object containing only known keys.
  var data;
  try {
    data = JSON.parse(body);
  } catch (err) {
    return fail_('invalid');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return fail_('invalid');
  var keys = Object.keys(data);
  for (var i = 0; i < keys.length; i++) {
    if (CONFIG.ALLOWED_KEYS.indexOf(keys[i]) === -1) return fail_('invalid');
  }

  // 4. Honeypot. A filled hidden field means a bot; answer as if it worked so
  //    the bot learns nothing, and store nothing.
  if (data.website !== undefined) {
    if (typeof data.website !== 'string') return fail_('invalid');
    if (data.website.length > 0) return { ok: true };
  }

  // 5. Field validation.
  var lead = validateLead_(data);
  if (!lead) return fail_('invalid');

  // 6. Cooldown: an email that was handled moments ago has to wait. Checked
  //    here, before anything is read or written, so a retry loop costs nothing.
  var cache = CacheService.getScriptCache();
  var cooldownKey = 'cd:' + sha256_(lead.email);
  if (cache.get(cooldownKey)) return fail_('cooldown');

  // 7. Daily cap on accepted leads. One Properties read per request: junk
  //    that failed the checks above never gets this far, which protects the
  //    Properties quota.
  var props = PropertiesService.getScriptProperties();
  var settings = props.getProperties();
  var today = todayKey_();
  var dailyLimit = positiveInt_(settings.DAILY_LIMIT, CONFIG.DEFAULT_DAILY_LIMIT);
  if (acceptedToday_(settings, today) >= dailyLimit) return fail_('daily_limit');

  // 8. Write. The lock makes "check for duplicate, then append" atomic.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return fail_('busy');
  try {
    // Re-read the counter inside the lock so concurrent requests cannot overshoot the cap.
    var accepted = acceptedToday_(props.getProperties(), today);
    if (accepted >= dailyLimit) return fail_('daily_limit');

    var sheet = getLeadSheet_();
    // From here on the submission is handled either way. Failures above
    // (busy, limits) do not start a cooldown, so a genuine
    // visitor can retry straight away.
    cache.put(cooldownKey, '1', CONFIG.EMAIL_COOLDOWN_SECONDS);
    if (emailExists_(sheet, lead.email)) {
      // Already a lead. Same answer as a new one, so the response cannot be
      // used to find out which emails are on the list.
      return { ok: true };
    }
    sheet.appendRow([
      new Date(),
      cell_(lead.fullName),
      cell_(lead.email),
      cell_(lead.brandName),
      CONFIG.PLATFORMS[lead.platform],
      cell_(lead.handle),
      lead.secondaryPlatforms
        .map(function (id) {
          return CONFIG.PLATFORMS[id];
        })
        .join(', '),
      'Consented',
      'Accepted',
    ]);
    props.setProperties({ RL_DATE: today, RL_ACCEPTED: String(accepted + 1) });
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

/* ----------------------------------------------------------------- Validation */

var EMAIL_RE_ =
  /^[^\s@<>()[\],;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
var HANDLE_RE_ = /^@?[\p{L}\p{N}._\-/ ]{1,60}$/u;
var SUSPICIOUS_RE_ = /[<>]|:\/\//;
var CONTROL_RE_ = /[\u0000-\u001f\u007f]/;
var HAS_LETTER_RE_ = /\p{L}/u;

/** Returns a clean lead, or null if anything about the request is wrong. */
function validateLead_(data) {
  var fullName = text_(data.fullName, 2, 80);
  var email = text_(data.email, 6, 254);
  var brandName = text_(data.brandName, 2, 100);
  var handle = text_(data.handle, 1, 60);
  // A site built with the Turnstile widget still sends a token. This version
  // does not check it, but a malformed one is still refused.
  var token = data.turnstileToken === undefined ? '' : text_(data.turnstileToken, 1, 2048);
  if (fullName === null || email === null || brandName === null || handle === null || token === null) {
    return null;
  }

  if (!HAS_LETTER_RE_.test(fullName) || SUSPICIOUS_RE_.test(fullName)) return null;
  if (SUSPICIOUS_RE_.test(brandName)) return null;
  if (!HANDLE_RE_.test(handle) || handle === '@') return null;

  email = email.toLowerCase();
  if (!EMAIL_RE_.test(email) || email.split('@')[0].length > 64) return null;

  if (typeof data.platform !== 'string' || !CONFIG.PLATFORMS.hasOwnProperty(data.platform)) return null;

  // Consent must be the literal boolean true. No consent, no row.
  if (data.consent !== true) return null;

  if (data.v !== undefined && data.v !== 1) return null;

  var secondary = [];
  if (data.secondaryPlatforms !== undefined) {
    if (!Array.isArray(data.secondaryPlatforms) || data.secondaryPlatforms.length > 8) return null;
    for (var i = 0; i < data.secondaryPlatforms.length; i++) {
      var id = data.secondaryPlatforms[i];
      if (typeof id !== 'string' || !CONFIG.PLATFORMS.hasOwnProperty(id)) return null;
      if (id !== data.platform && secondary.indexOf(id) === -1) secondary.push(id);
    }
  }

  return {
    fullName: fullName,
    email: email,
    brandName: brandName,
    platform: data.platform,
    handle: handle,
    secondaryPlatforms: secondary,
    token: token,
  };
}

/** A trimmed single-line string within length bounds, or null. */
function text_(value, min, max) {
  if (typeof value !== 'string') return null;
  var trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return null;
  if (CONTROL_RE_.test(trimmed)) return null;
  return trimmed;
}

/**
 * Stops a value from being read as a spreadsheet formula. A cell starting
 * with = + - or @ gets a leading apostrophe, which Sheets treats as "this is
 * text" and does not display.
 */
function cell_(value) {
  return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

/* -------------------------------------------------------------- Rate limiting */

/**
 * Fixed-window counter in the script cache. Returns false once `limit` hits
 * have been counted in the current window. Approximate under concurrency,
 * which is fine for throttling.
 */
function allowWithinWindow_(name, windowSeconds, limit) {
  var cache = CacheService.getScriptCache();
  var bucket = windowSeconds >= 21600 ? '' : ':' + Math.floor(Date.now() / (windowSeconds * 1000));
  var key = 'rl:' + name + bucket;
  var ttl = Math.min(21600, windowSeconds + 5);
  var count = parseInt(cache.get(key), 10) || 0;
  if (count >= limit) {
    // Keep a long-lived counter alive while it is still being hit.
    if (!bucket) cache.put(key, String(count), ttl);
    return false;
  }
  cache.put(key, String(count + 1), ttl);
  return true;
}

/** `settings` is a snapshot from getProperties(). */
function acceptedToday_(settings, today) {
  if (settings.RL_DATE !== today) return 0;
  return positiveInt_(settings.RL_ACCEPTED, 0);
}

function todayKey_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function positiveInt_(value, fallback) {
  var n = parseInt(value, 10);
  return isFinite(n) && n >= 0 ? n : fallback;
}

/* ---------------------------------------------------------------------- Sheet */

function getLeadSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No spreadsheet. Create this script from inside the Sheet: Extensions > Apps Script.');
  }
  var sheet = spreadsheet.getSheetByName(CONFIG.SHEET_NAME) || spreadsheet.insertSheet(CONFIG.SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(CONFIG.HEADERS);
    sheet.getRange(1, 1, 1, CONFIG.HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function emailExists_(sheet, email) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  var match = sheet
    .getRange(2, CONFIG.EMAIL_COLUMN, lastRow - 1, 1)
    .createTextFinder(email)
    .matchEntireCell(true)
    .matchCase(false)
    .findNext();
  return match !== null;
}

/* -------------------------------------------------------------------- Helpers */

function sha256_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function fail_(code) {
  return { ok: false, code: code };
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run this once from the Apps Script editor (Run > setup). It creates the
 * sheet headers if needed and triggers the Google permission prompt.
 */
function setup() {
  var sheet = getLeadSheet_();
  console.log('Sheet ready: "' + sheet.getName() + '" with ' + sheet.getLastRow() + ' row(s).');
  console.log('Configuration looks complete. Sign-ups are accepted WITHOUT the Cloudflare check.');
}
