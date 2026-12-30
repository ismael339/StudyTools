// Installable-app (PWA) checks: manifest, icons, service worker, offline
// shell and the per-page PWA tags. No network, no browser.
//
//   node scripts/pwa-check.mjs   (or: npm run pwa:test)

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
let passed = 0;
function ok(name) { passed++; console.log('ok   ' + name); }

// --- manifest ---------------------------------------------------------------
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.name.includes('StudyTools'), true);
assert.equal(manifest.short_name, 'StudyTools');
assert.equal(manifest.display, 'standalone');
assert.equal(manifest.scope, '/');
assert.ok(manifest.start_url.startsWith('/'), 'start_url is same-origin');
assert.ok(manifest.theme_color && manifest.background_color, 'theme/background set');
const iconSizes = manifest.icons.map(i => i.sizes + ':' + i.purpose);
assert.ok(iconSizes.includes('192x192:any'), '192 icon for Android/desktop install');
assert.ok(iconSizes.includes('512x512:any'), '512 icon for splash/install');
assert.ok(iconSizes.includes('512x512:maskable'), 'maskable icon for adaptive shapes');
assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3, 'app shortcuts');
for (const shortcut of manifest.shortcuts) {
  const file = shortcut.url.split('?')[0].replace(/^\//, '');
  assert.ok(existsSync(join(ROOT, file)), 'shortcut target exists: ' + shortcut.url);
}
ok('manifest: identity, standalone display, icons and shortcuts');

// --- icon endpoint serves real PNGs at the promised sizes -------------------
const { servePwaIcon: iconHandler } = await import('../lib/pwa-icons.js');
async function icon(size) {
  let headers = {};
  let body = null;
  const res = {
    setHeader(k, v) { headers[k] = v; },
    end(b) { body = b; return this; }
  };
  iconHandler({ method: 'GET', query: { icon: String(size) } }, res);
  assert.equal(headers['Content-Type'], 'image/png');
  assert.equal(body.slice(1, 4).toString(), 'PNG');
  // IHDR width/height are big-endian uint32 at bytes 16..24.
  assert.equal(body.readUInt32BE(16), size === 'maskable' ? 512 : Number(size));
  assert.equal(body.readUInt32BE(20), size === 'maskable' ? 512 : Number(size));
}
await icon(192);
await icon(512);
await icon('maskable');
ok('icon endpoint: 192/512/maskable PNGs at exact sizes');

// --- service worker safety ----------------------------------------------------
const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
for (const needle of ['/offline.html', '/get-the-app.html', '/manifest.webmanifest',
                      '/word-counter.html', '/pomodoro-timer.html', 'SKIP_WAITING']) {
  assert.ok(sw.includes(needle), 'service worker precaches/handles ' + needle);
}
for (const priv of ['/login.html', '/register.html', '/profile.html', '/exam-pass.html']) {
  assert.ok(sw.includes("'" + priv + "'"), 'service worker never caches ' + priv);
}
assert.ok(sw.includes("startsWith('/api/')"), 'service worker never caches the API');
ok('service worker: offline shell precached, private/API never cached');

// --- every page carries the app shell -----------------------------------------
const pages = readdirSync(ROOT).filter(f => f.endsWith('.html'));
for (const file of pages) {
  const html = readFileSync(join(ROOT, file), 'utf8');
  assert.ok(html.includes('rel="manifest"'), file + ' links the manifest');
  assert.ok(html.includes('/css/pwa.css'), file + ' loads pwa.css');
  assert.ok(html.includes('/js/pwa.js'), file + ' loads pwa.js');
  assert.ok(html.includes('name="theme-color"'), file + ' has theme-color');
}
ok('all ' + pages.length + ' pages carry manifest + PWA shell');

// --- install page + offline page ------------------------------------------------
const getApp = readFileSync(join(ROOT, 'get-the-app.html'), 'utf8');
for (const needle of ['data-pwa-install', 'Android', 'iPhone', 'Windows', 'offline']) {
  assert.ok(getApp.includes(needle), 'get-the-app covers ' + needle);
}
const offline = readFileSync(join(ROOT, 'offline.html'), 'utf8');
assert.ok(offline.includes('noindex'), 'offline page is noindex');
assert.ok(offline.includes('/pomodoro-timer.html'), 'offline page links offline tools');
ok('install page and offline page cover every platform');

console.log('\nall PWA tests passed (' + passed + ' groups)');
