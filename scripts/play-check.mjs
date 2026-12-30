// Google Play readiness checks: account deletion (in-app + web URL) and
// store mode (no PayPal purchase or external-payment steering in the Play
// app). Static checks only; no network, no Firebase.
//
//   node scripts/play-check.mjs   (or: npm run play:test)

import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
let passed = 0;
function ok(name) { passed++; console.log('ok   ' + name); }

// --- deletion page: reachable, noindex, confirm + reauth --------------------
assert.ok(existsSync(join(ROOT, 'delete-account.html')), 'delete-account.html exists');
const page = read('delete-account.html');
assert.ok(page.includes('noindex'), 'deletion page is noindex but reachable');
assert.ok(page.includes("confirmEl.value.trim() !== 'DELETE'"), 'typed DELETE confirmation required');
assert.ok(page.includes('EmailAuthProvider.credential'), 'password reauthentication');
assert.ok(page.includes('reauthenticateWithPopup'), 'Google reauthentication');
assert.ok(page.includes('providerData'), 'reauth method chosen from providerData');
assert.ok(page.includes("method: 'DELETE'") && page.includes('/api/entitlement'),
  'page calls DELETE /api/entitlement');
assert.ok(page.includes('/login.html?redirect=%2Fdelete-account.html'),
  'signed-out visitors are sent to login and back');
assert.ok(page.includes('anonymised'), 'page explains retained purchase records');
ok('delete-account page: confirm + reauth + signed-out path');

// --- API: DELETE on the existing entitlement function, no new function ------
const entitlement = read('api/entitlement.js');
assert.ok(entitlement.includes("req.method === 'DELETE'"), 'entitlement handles DELETE');
assert.ok(entitlement.includes("body.confirm !== 'DELETE'"), 'DELETE requires confirm DELETE');
assert.ok(entitlement.includes('verifyToken(deleteToken)'), 'DELETE verifies the ID token');
assert.ok(entitlement.includes('deleteAccount({ uid: deleteIdentity.uid'),
  'DELETE deletes only the verified caller');
assert.ok(entitlement.includes('deleted: true'), 'DELETE returns {deleted:true}');
assert.equal(readdirSync(join(ROOT, 'api')).filter(f => f.endsWith('.js')).length, 12,
  'still 12 serverless functions (deployment limit)');
ok('api/entitlement DELETE handler, function count unchanged');

// --- deletion library covers every collection --------------------------------
const lib = read('lib/delete-account.js');
for (const needle of ["'users'", "'entitlements'", "'coach_profiles'", "'plans'",
                      "'usage'", "'coach_events'", "'emails'", "'email_drip'",
                      "'subscriptions'", "'exam_pass_captures'",
                      'recursiveDelete', 'FieldPath.documentId()',
                      'admin.auth().deleteUser', 'anonymizedAt']) {
  assert.ok(lib.includes(needle), 'delete-account covers ' + needle);
}
ok('lib/delete-account covers collections + anonymised purchases + auth user');

// --- linked from profile + privacy --------------------------------------------
assert.ok(read('profile.html').includes('/delete-account.html'), 'profile links deletion');
assert.ok(read('privacy.html').includes('/delete-account.html'), 'privacy links deletion');
ok('deletion linked from profile danger zone and privacy policy');

// --- store mode detection + CTA hiding -----------------------------------------
const pwa = read('js/pwa.js');
assert.ok(pwa.includes("source === 'play'"), 'pwa detects ?source=play');
assert.ok(pwa.includes("android-app://"), 'pwa detects TWA referrer');
assert.ok(pwa.includes("studytools_store_mode"), 'store mode persisted');
assert.ok(pwa.includes("classList.add('store-mode')"), 'html.store-mode class set');
assert.ok(pwa.includes('storeMode: storeMode'), 'window.StudyToolsPWA.storeMode exposed');
assert.ok(read('css/pwa.css').includes('html.store-mode [data-buy-cta]'),
  'buy CTAs hidden in store mode');
for (const file of ['index.html', 'study-assistant.html', 'exam-countdown.html', 'pro.html']) {
  assert.ok(read(file).includes('data-buy-cta'), file + ' tags buy CTAs');
}
assert.ok(read('js/premium-limits.js').includes('data-buy-cta'), 'limit modal tags buy CTAs');
ok('store mode detection, persistence and buy-CTA hiding');

// --- PayPal never renders in store mode -----------------------------------------
const plans = read('js/paypal-plans.js');
assert.ok(plans.includes('StudyToolsPlans.storeMode'), 'paypal-plans exposes storeMode()');
assert.ok(plans.includes('Pro is managed on studytools.pro'), 'store-mode note present');
const pro = read('pro.html');
assert.ok(pro.includes('storeMode())return'), 'pro.html does not load PayPal SDK in store mode');
assert.ok(pro.includes('storeModeNote'), 'pro.html shows the note instead of buttons');
const pass = read('exam-pass.html');
assert.ok(pass.includes('if (!storeMode())'), 'exam-pass does not load PayPal SDK in store mode');
assert.ok(pass.includes('storeModeNote'), 'exam-pass shows the note instead of buttons');
ok('PayPal checkout guarded on pro + exam-pass in store mode');

// --- deletion page never cached, no ads, no install banner ---------------------
const sw = read('sw.js');
assert.ok(sw.includes("'/delete-account.html'"), 'service worker never caches delete-account');
assert.ok(!sw.includes("'/delete-account.html',\n  '/manifest"), 'delete-account not precached');
const { createRequire } = await import('node:module');
const ads = createRequire(import.meta.url)('../js/ads.js');
assert.equal(ads.isEligiblePath('/delete-account.html'), false, 'no ads on delete-account');
assert.ok(pwa.includes('delete-account'), 'no install banner on delete-account');
ok('delete-account: never cached, no ads, no install banner');

console.log('\nall Play readiness tests passed (' + passed + ' groups)');
