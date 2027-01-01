// Monetisation logic tests: Exam Pass validation/granting, env-check auth,
// and ad eligibility. No network, no real PayPal, no real Firestore.
//
//   node scripts/monetization-check.mjs   (or: npm run monetization:test)

import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret';

const {
  EXAM_PASS, buildOrderPayload, customIdFor, extractCapture,
  grantExamPass, parseCustomId, validateCapture
} = await import('../lib/exam-pass.js');

// --- fake Firestore -------------------------------------------------------
function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, { ...v }]));
  const ref = (path) => ({
    path,
    async get() {
      return { exists: store.has(path), data: () => store.get(path) };
    },
    async set(data) {
      store.set(path, { ...(store.get(path) || {}), ...data });
    }
  });
  return {
    store,
    collection: (name) => ({ doc: (id) => ref(name + '/' + id) }),
    async runTransaction(fn) {
      return fn({
        get: (r) => r.get(),
        set: (r, data) => r.set(data)
      });
    }
  };
}

const NOW = Date.parse('2026-12-30T12:00:00Z');
const goodCapture = (overrides = {}) => ({
  id: 'CAPTURE123',
  status: 'COMPLETED',
  amount: { currency_code: 'EUR', value: '2.99' },
  custom_id: customIdFor('uid-abc'),
  ...overrides
});

let passed = 0;
function ok(name) { passed++; console.log('ok   ' + name); }

// --- order payload is server-priced --------------------------------------
{
  const payload = buildOrderPayload('uid-abc');
  const unit = payload.purchase_units[0];
  assert.equal(payload.intent, 'CAPTURE');
  assert.equal(unit.amount.value, EXAM_PASS.price);
  assert.equal(unit.amount.currency_code, 'EUR');
  assert.equal(unit.custom_id, 'pass-7d:uid-abc');
  assert.deepEqual(parseCustomId(unit.custom_id), { sku: 'pass-7d', uid: 'uid-abc' });
  assert.equal(parseCustomId('pro-monthly:uid-abc'), null);
  assert.equal(parseCustomId(''), null);
  ok('order payload fixes price/currency/custom_id server-side');
}

// --- capture extraction ----------------------------------------------------
{
  const order = { purchase_units: [{ custom_id: 'pass-7d:uid-abc', payments: { captures: [{ id: 'C1', status: 'COMPLETED' }] } }] };
  assert.equal(extractCapture(order).custom_id, 'pass-7d:uid-abc');
  assert.equal(extractCapture({ purchase_units: [] }), null);
  assert.equal(extractCapture(null), null);
  ok('extractCapture finds the capture and inherits custom_id');
}

// --- validation refusals ---------------------------------------------------
{
  assert.equal(validateCapture(goodCapture(), 'uid-abc').ok, true);
  assert.equal(validateCapture(goodCapture({ amount: { currency_code: 'EUR', value: '0.01' } }), 'uid-abc').reason, 'wrong_amount');
  assert.equal(validateCapture(goodCapture({ amount: { currency_code: 'USD', value: '2.99' } }), 'uid-abc').reason, 'wrong_currency');
  assert.equal(validateCapture(goodCapture({ status: 'PENDING' }), 'uid-abc').reason, 'capture_not_completed');
  assert.equal(validateCapture(goodCapture(), 'someone-else').reason, 'account_mismatch');
  assert.equal(validateCapture(goodCapture({ custom_id: '' }), 'uid-abc').reason, 'not_a_pass');
  assert.equal(validateCapture(null, 'uid-abc').reason, 'no_capture');
  ok('validateCapture refuses wrong amount/currency/status/account');
}

// --- a valid capture grants exactly seven days -----------------------------
{
  const db = fakeDb();
  const result = await grantExamPass({ db, capture: goodCapture(), uid: 'uid-abc', email: 'a@b.c', now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.alreadyGranted, false);
  assert.equal(result.expiresAt, new Date(NOW + 7 * 86400000).toISOString());
  assert.equal(db.store.get('users/uid-abc').plan, 'premium');
  assert.equal(db.store.get('users/uid-abc').premiumUntil, result.expiresAt);
  assert.equal(db.store.get('users/a@b.c').plan, 'premium', 'email mirror written');
  ok('valid capture grants 7 days to uid and email mirror');
}

// --- the same capture never grants twice ----------------------------------
{
  const db = fakeDb();
  const first = await grantExamPass({ db, capture: goodCapture(), uid: 'uid-abc', now: NOW });
  const later = NOW + 3 * 86400000;
  const second = await grantExamPass({ db, capture: goodCapture(), uid: 'uid-abc', now: later, source: 'paypal-webhook' });
  assert.equal(second.ok, true);
  assert.equal(second.alreadyGranted, true);
  assert.equal(second.expiresAt, first.expiresAt, 'expiry unchanged on duplicate');
  assert.equal(db.store.get('users/uid-abc').premiumUntil, first.expiresAt);
  ok('duplicate capture (checkout + webhook) does not extend twice');
}

// --- wrong amount / no account grants nothing ------------------------------
{
  const db = fakeDb();
  const bad = await grantExamPass({
    db, uid: 'uid-abc', now: NOW,
    capture: goodCapture({ amount: { currency_code: 'EUR', value: '29.99' } })
  });
  assert.equal(bad.ok, false);
  assert.equal(db.store.size, 0, 'nothing written for a refused capture');

  const noLogin = await grantExamPass({
    db, uid: 'uid-abc', now: NOW,
    capture: goodCapture({ custom_id: customIdFor('other-uid') })
  });
  assert.equal(noLogin.ok, false);
  assert.equal(noLogin.reason, 'account_mismatch');
  assert.equal(db.store.size, 0);
  ok('wrong amount and mismatched account grant nothing');
}

// --- a pass never shortens existing Pro ------------------------------------
{
  const until = new Date(NOW + 90 * 86400000).toISOString();
  const db = fakeDb({ 'users/uid-abc': { plan: 'premium', premiumUntil: until } });
  const result = await grantExamPass({ db, capture: goodCapture(), uid: 'uid-abc', now: NOW });
  assert.equal(result.expiresAt, until);
  ok('pass bought during a subscription keeps the later expiry');
}

// --- webhook path: uid comes from custom_id --------------------------------
{
  const db = fakeDb();
  const result = await grantExamPass({ db, capture: goodCapture(), email: 'payer@b.c', now: NOW, source: 'paypal-webhook' });
  assert.equal(result.ok, true);
  assert.equal(db.store.get('users/uid-abc').plan, 'premium');
  ok('webhook grant resolves the account from custom_id');
}

// --- env-check is not public -----------------------------------------------
{
  const { default: handler } = await import('../api/env-check.js');
  async function call(headers) {
    const res = {
      statusCode: null, body: null,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({ method: 'GET', headers }, res);
    return res;
  }
  assert.equal((await call({})).statusCode, 401, 'no secret, no report');
  assert.equal((await call({ 'x-env-check-secret': 'wrong' })).statusCode, 401);
  assert.equal((await call({ authorization: 'Bearer wrong' })).statusCode, 401);
  const denied = await call({});
  assert.deepEqual(Object.keys(denied.body), ['error'], '401 leaks nothing');
  ok('env-check refuses unauthenticated requests without details');
}

// --- ad eligibility ---------------------------------------------------------
{
  const { createRequire } = await import('node:module');
  const ads = createRequire(import.meta.url)('../js/ads.js');
  for (const path of ['/', '/index.html', '/gpa-calculator.html', '/exam-countdown.html',
                      '/blog.html', '/how-to-revise-for-exams.html', '/quiz-maker.html']) {
    assert.equal(ads.isEligiblePath(path), true, path + ' eligible');
  }
  for (const path of ['/study-assistant.html', '/login.html', '/register.html',
                      '/profile.html', '/pro.html', '/pro-success.html',
                      '/exam-pass.html', '/get-the-app.html', '/offline.html', '/404.html']) {
    assert.equal(ads.isEligiblePath(path), false, path + ' never carries ads');
  }
  const base = { zoneId: '123', engaged: true, consent: 'all', isPro: false, path: '/gpa-calculator.html' };
  assert.equal(ads.shouldLoad(base), true);
  assert.equal(ads.shouldLoad({ ...base, engaged: false }), false, 'no engagement, no ad');
  assert.equal(ads.shouldLoad({ ...base, consent: 'none' }), false, 'no consent, no ad');
  assert.equal(ads.shouldLoad({ ...base, consent: null }), false);
  assert.equal(ads.shouldLoad({ ...base, isPro: true }), false, 'Pro never sees ads');
  assert.equal(ads.shouldLoad({ ...base, isPro: null }), false, 'unknown Pro status fails closed');
  assert.equal(ads.shouldLoad({ ...base, zoneId: '' }), false, 'empty zone id is the kill-switch');
  assert.equal(ads.shouldLoad({ ...base, path: '/pro.html' }), false);
  ok('ad eligibility: engagement + consent + free + eligible page only');
}

// --- ad visibility: gates a real visitor can actually reach ----------------
{
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const { createRequire } = await import('node:module');
  const ads = createRequire(import.meta.url)('../js/ads.js');
  assert.equal(ads.SCROLL_RATIO, 0, 'no scroll gate');
  assert.equal(ads.DWELL_MS, 0, 'no dwell gate');
  assert.equal(ads.AD_FILL_WAIT_MS, 6000, 'house promo after 6s without fill');
  assert.equal(ads.HOUSE_DISMISS_DAYS, 7, 'house promo dismissal remembered 7 days');

  const adsSrc = read('js/ads.js');
  assert.match(adsSrc, /\[document\.documentElement, document\.body\]\.filter\(Boolean\)\.pop\(\)\.appendChild\(s\)/, 'Monetag tag appended like the official snippet');
  assert.match(adsSrc, /s\.dataset\.zone = ZONE_ID/, 'data-zone kept');
  assert.doesNotMatch(adsSrc, /document\.body\.appendChild\(s\)/, 'tag no longer in body');
  assert.match(adsSrc, /studytools_logged_in'?\) !== 'true'/, 'anonymous fast path');
  assert.match(adsSrc, /return Promise\.resolve\(false\)/, 'anonymous resolves not-Pro');
  assert.match(adsSrc, /st-house-promo/, 'house promo card exists');
  assert.match(adsSrc, /\/exam-pass\.html/, 'house promo links the Exam Pass');
  assert.match(adsSrc, /s\.onerror = function \(\) \{ showHousePromo\(\); \}/, 'promo on script failure');
  assert.match(adsSrc, /adElementPresent\(\)/, 'promo when no ad element appears');
  assert.equal((adsSrc.match(/nap5k\.com/g) || []).length >= 1, true, 'only the In-Page Push tag');
  assert.doesNotMatch(adsSrc, /\.src = 'https:\/\/(?!nap5k\.com|n6wxm\.com)/, 'only In-Page Push + Vignette tags (no popunder/direct link)');
  assert.match(adsSrc, /VIGNETTE_ZONE_ID = '12619968'/, 'owner vignette zone');
  const homeHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(homeHtml, /s\.dataset\.zone='12619968',s\.src='https:\/\/n6wxm\.com\/vignette\.min\.js'/, 'exact vignette snippet static in head');
  ok('ads: no engagement gate, official snippet injection, anonymous fast path, house promo fallback');
}

// --- consent banner tells the truth about ads -------------------------------
{
  const { readFileSync } = await import('node:fs');
  const consent = readFileSync(new URL('../js/consent.js', import.meta.url), 'utf8');
  assert.match(consent, /analytics and advertising cookies/, 'banner mentions advertising');
  assert.match(consent, />Accept all</, 'accept button says Accept all');
  assert.match(consent, />Only necessary</, 'reject option kept');
  assert.match(consent, /apply\('all'\)/, "storage value 'all' unchanged");
  assert.match(consent, /apply\('none'\)/, "storage value 'none' unchanged");
  ok('consent banner mentions advertising cookies, Accept all / Only necessary');
}

// --- Exam Pass is visible and its payment button renders logged out ---------
{
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const home = read('index.html');
  assert.match(home, /href="\/exam-pass\.html"[^>]*>Exam Pass: 7 days of Pro for/, 'hero Exam Pass CTA');
  const pass = read('exam-pass.html');
  assert.match(pass, /if \(rendered \|\| !window\.paypal\) return;/, 'buttons render regardless of auth');
  assert.doesNotMatch(pass, /rendered \|\| !currentUser/, 'no logged-out render block');
  assert.match(pass, /onClick: function \(data, actions\)/, 'logged-out click guarded');
  assert.match(pass, /actions\.reject\(\)/, 'checkout prevented when logged out');
  assert.match(pass, /\/login\.html\?redirect=%2Fexam-pass\.html/, 'redirects to login and back');
  assert.match(pass, /id="pass-login"/, 'login box kept as alternative');
  ok('home Exam Pass CTA + PayPal button visible logged out, checkout login-guarded');
}

console.log('\nall monetisation tests passed (' + passed + ' groups)');
