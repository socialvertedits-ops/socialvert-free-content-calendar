/**
 * Socialvert Content Calendar: lead capture endpoint (Google Apps Script).
 *
 * Receives the onboarding form from the static site and appends ONE row per
 * valid, new lead to a Google Sheet. It never receives calendar content: the
 * site does not send any, and this script rejects every field it does not
 * know.
 *
 * SETUP (full walkthrough in docs/GOOGLE_SHEETS_SETUP.md)
 *   1. Create a Google Sheet, then Extensions > Apps Script, paste this file.
 *   2. Project Settings > Script Properties > add:
 *        TURNSTILE_SECRET     (required unless TURNSTILE_MODE is "off")
 *                             Cloudflare Turnstile secret key
 *        ALLOWED_HOSTNAMES    (recommended) e.g. "socialvert.github.io"
 *        TURNSTILE_MODE       (optional)  "off" accepts sign-ups WITHOUT the
 *                             Cloudflare check. Weaker; see SPAM_PROTECTION.md
 *        DAILY_LIMIT          (optional)  accepted leads per day, default 500
 *        SHEET_ID             (optional)  only for a standalone script
 *   3. Deploy > New deployment > Web app > Execute as "Me",
 *      Who has access "Anyone". Copy the /exec URL into the site config.
 *
 * The Turnstile secret lives ONLY in Script Properties. It is never sent to
 * the browser and must never be committed to the repository.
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
  MAX_VERIFICATIONS_PER_MINUTE: 30, // calls to Cloudflare
  MAX_VERIFICATIONS_PER_DAY: 5000, // protects the UrlFetch quota
  EMAIL_COOLDOWN_SECONDS: 60, // same email, after it was accepted

  TURNSTILE_VERIFY_URL: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  TURNSTILE_ACTION: 'onboarding',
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
  //    here, before Cloudflare is called, so a retry loop costs nothing.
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

  // 8. Turnstile, verified server-side. Fails closed if the secret is missing.
  //    The only way to skip it is for the owner to set TURNSTILE_MODE to
  //    "off" in Script Properties; nothing a visitor sends can turn it off.
  if (!turnstileOff_(settings)) {
    var secret = settings.TURNSTILE_SECRET;
    if (!secret) {
      console.error('TURNSTILE_SECRET is not set in Script Properties. Rejecting all submissions.');
      return fail_('server_misconfigured');
    }
    if (!lead.token) return fail_('invalid');
    if (!allowWithinWindow_('ver', 60, CONFIG.MAX_VERIFICATIONS_PER_MINUTE)) return fail_('rate_limited');
    if (!allowWithinWindow_('verday:' + today, 21600, CONFIG.MAX_VERIFICATIONS_PER_DAY)) {
      return fail_('rate_limited');
    }
    if (!verifyTurnstile_(secret, lead.token, settings.ALLOWED_HOSTNAMES)) {
      return fail_('captcha_failed');
    }
  }

  // 9. Write. The lock makes "check for duplicate, then append" atomic.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return fail_('busy');
  try {
    // Re-read the counter inside the lock so concurrent requests cannot overshoot the cap.
    var accepted = acceptedToday_(props.getProperties(), today);
    if (accepted >= dailyLimit) return fail_('daily_limit');

    var sheet = getLeadSheet_(settings.SHEET_ID);
    // From here on the submission is handled either way. Failures above
    // (bad captcha, busy, limits) do not start a cooldown, so a genuine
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
  // The token may be absent (the site can run without the Turnstile widget);
  // whether one is required is decided later, from Script Properties.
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

/* ------------------------------------------------------------------ Turnstile */

/** True only when the owner has set the Script Property TURNSTILE_MODE to "off". */
function turnstileOff_(settings) {
  return String(settings.TURNSTILE_MODE || '').trim().toLowerCase() === 'off';
}

function verifyTurnstile_(secret, token, allowedHostnames) {
  var response;
  try {
    response = UrlFetchApp.fetch(CONFIG.TURNSTILE_VERIFY_URL, {
      method: 'post',
      payload: { secret: secret, response: token },
      muteHttpExceptions: true,
    });
  } catch (err) {
    console.error('Turnstile request failed: ' + err);
    return false;
  }
  if (response.getResponseCode() !== 200) return false;

  var outcome;
  try {
    outcome = JSON.parse(response.getContentText());
  } catch (err) {
    return false;
  }
  if (!outcome || outcome.success !== true) return false;

  // A token solved on some other website must not be accepted here.
  if (allowedHostnames) {
    var allowed = String(allowedHostnames)
      .split(',')
      .map(function (h) {
        return h.trim().toLowerCase();
      })
      .filter(Boolean);
    if (allowed.length > 0 && allowed.indexOf(String(outcome.hostname || '').toLowerCase()) === -1) {
      return false;
    }
  }
  // The widget is rendered with action "onboarding"; reject tokens minted for anything else.
  if (outcome.action && outcome.action !== CONFIG.TURNSTILE_ACTION) return false;
  return true;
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

function getLeadSheet_(id) {
  var spreadsheet = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No spreadsheet. Bind this script to a Sheet or set SHEET_ID in Script Properties.');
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
 * Run this once from the Apps Script editor (Run > setup) to check the
 * configuration and create the sheet headers. It also triggers the Google
 * permission prompt the first time.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var sheet = getLeadSheet_(props.getProperty('SHEET_ID'));
  var problems = [];
  if (turnstileOff_(props.getProperties())) {
    console.log('TURNSTILE_MODE is "off": sign-ups are accepted WITHOUT the Cloudflare check.');
  } else {
    if (!props.getProperty('TURNSTILE_SECRET')) {
      problems.push('TURNSTILE_SECRET is missing (or set TURNSTILE_MODE to "off" to run without Cloudflare).');
    }
    if (!props.getProperty('ALLOWED_HOSTNAMES')) {
      problems.push('ALLOWED_HOSTNAMES is not set (recommended, e.g. socialvert.github.io).');
    }
  }
  // Touch UrlFetchApp so the "connect to an external service" permission is granted now.
  UrlFetchApp.fetch(CONFIG.TURNSTILE_VERIFY_URL, { method: 'post', payload: {}, muteHttpExceptions: true });
  console.log('Sheet ready: "' + sheet.getName() + '" with ' + sheet.getLastRow() + ' row(s).');
  console.log(problems.length ? 'To fix:\n- ' + problems.join('\n- ') : 'Configuration looks complete.');
}
