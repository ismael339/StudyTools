// StudyTools service worker: installable app + offline study tools.
//
// Strategy:
//   - Precache the app shell and the tools that genuinely work offline
//     (calculators, word counter, quiz maker, Cornell notes, exam countdown,
//     Pomodoro) so the installed app opens instantly with no connection.
//   - Pages: network-first, so content and prices are never stale online;
//     the last visited copy is the offline fallback, then /offline.html.
//   - Static assets: stale-while-revalidate.
//   - Never cache /api/, auth, profile or payment pages: account and money
//     state must always come from the server.

const VERSION = 'studytools-pwa-v3';
const SHELL_CACHE = VERSION + '-shell';
const PAGE_CACHE = VERSION + '-pages';
const ASSET_CACHE = VERSION + '-assets';

const PRIVATE = new Set([
  '/login.html',
  '/register.html',
  '/profile.html',
  '/pro-success.html',
  '/exam-pass.html'
]);

const PRECACHE = [
  '/',
  '/offline.html',
  '/get-the-app.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/css/studytools-design.css',
  '/css/tools.css',
  '/css/tool-pages.css',
  '/css/pwa.css',
  '/js/pwa.js',
  '/js/tools.js',
  '/js/consent.js',
  '/assets/analytics-events.js',
  // Offline-capable tools (pure client-side logic in /js/tools.js).
  '/word-counter.html',
  '/percentage-calculator.html',
  '/gpa-calculator.html',
  '/gpa-calculator-weighted.html',
  '/gpa-calculator-unweighted.html',
  '/gpa-goal-calculator.html',
  '/grade-calculator.html',
  '/exam-countdown.html',
  '/quiz-maker.html',
  '/cornell-notes-generator.html',
  '/pomodoro-timer.html',
  '/citation-generator.html',
  '/spaced-repetition-calculator.html',
  '/night-before-exam.html',
  '/study-schedule-generator.html'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => Promise.allSettled(PRECACHE.map(url => cache.add(url))))
      .then(() => {
        // First install: activate immediately so the app works offline at
        // once. Updates wait for the user's tap in js/pwa.js instead of
        // swapping code under a half-finished study session.
        if (!self.registration.active) return self.skipWaiting();
        return undefined;
      })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.indexOf(VERSION) !== 0).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isPrivate(url) {
  return url.pathname.startsWith('/api/') || PRIVATE.has(url.pathname);
}

async function navigationResponse(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true }) ||
      await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const offline = await caches.match('/offline.html');
    if (offline) return offline;
    return new Response('You are offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function assetResponse(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request) || await caches.match(request);
  const network = fetch(request)
    .then(response => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached || new Response('', { status: 503 }));
  return cached || network;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // third parties untouched
  if (isPrivate(url)) return; // account/payment/API always from the server

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
    return;
  }
  event.respondWith(assetResponse(request));
});
