# StudyTools app — web + installable app, one codebase

StudyTools ships as a website **and** an installable app (PWA) from this one
repository. There is no second codebase to keep in sync: every tool, fix and
price change reaches web and app together.

## What users get

- **Install** from the browser on Android, iPhone/iPad, Windows, macOS and
  ChromeOS (`/get-the-app.html` has per-platform steps). No app-store account.
- **Standalone app window** with bottom navigation (Home, AI Tutor, AI Notes,
  Focus, Profile) and long-press/right-click shortcuts.
- **Offline tools**: calculators, word counter, quiz maker, Cornell notes,
  exam countdown, citation generator and Pomodoro are precached and run on
  device. AI answers, account sync and payments need a connection and say so.
- **Same account and money**: login, saved work, Exam Pass and Pro are shared
  between web and app. Auth/payment/API responses are never cached.
- **Updates**: the app offers a new version with an Update button instead of
  silently swapping code mid-session.

## Pieces

| Piece | Role |
| --- | --- |
| `manifest.webmanifest` | App identity, icons, shortcuts, standalone display |
| `sw.js` | Precache app shell + offline tools; network-first pages; never caches `/api/`, auth, profile or payment pages |
| `js/pwa.js` | Install prompt/banner, iOS instructions, standalone nav, update + offline toasts |
| `css/pwa.css` | Install banner, toast, bottom navigation, get-the-app page |
| `lib/pwa-icons.js` | 192/512/maskable/180 PNG icons, served by an existing function (rewritten from `/icons/*.png`) |
| `get-the-app.html` | Public install page per platform |
| `offline.html` | Offline fallback linking the on-device tools |
| `delete-account.html` + `lib/delete-account.js` | Account deletion (Play requirement), via `DELETE /api/entitlement` |
| `scripts/pwa-pass.mjs` | Adds the app shell tags to every page (idempotent) |
| `scripts/pwa-check.mjs` | Verifies manifest, icons, SW safety and per-page shell |

## Maintenance

```sh
npm run pwa:pass   # after adding a page
npm run pwa:test   # manifest/icons/SW/per-page checks
npm run seo:check  # must stay 0 errors
```

Bump `VERSION` in `sw.js` when precached files change meaningfully; users get
the update prompt on their next visit.

## Google Play (in progress)

The PWA is being wrapped as a Trusted Web Activity (Bubblewrap/PWABuilder)
for Google Play. Play-specific behaviour already in the codebase:

- **Account deletion**: Google Play requires in-app deletion plus a web URL.
  The URL is https://www.studytools.pro/delete-account.html (reachable
  signed-out, `noindex`), linked from the profile danger zone and the
  privacy policy. It reauthenticates (password or Google), requires typing
  DELETE, then calls `DELETE /api/entitlement` (existing function; the
  deployment is at its serverless-function limit), which runs
  `lib/delete-account.js`: profile/saved work/coach/plans/usage/email lists
  and the Firebase Auth user are deleted; purchase records
  (subscriptions, exam_pass_captures) are anonymised and retained for
  legal/tax reasons. The page is never cached by the service worker and
  carries no ads or install banner.
- **Store mode (no in-app purchases)**: the TWA launches with
  `/?source=play`; `js/pwa.js` persists `studytools_store_mode='play'`
  (also detected from an `android-app://` referrer), sets
  `html.store-mode`, hides `[data-buy-cta]` purchase CTAs, and
  `pro.html`/`exam-pass.html` refuse to load or render PayPal, showing
  “Pro is managed on studytools.pro” with no external purchase link.
  Sign-in and existing Pro keep working. The website is unchanged.
- **Still pending**: Play Console account (one-off fee, owner's identity),
  the signed AAB, and `/.well-known/assetlinks.json` with the
  signing-certificate SHA-256 fingerprint once the upload key exists.
  New personal accounts also need a closed test (12 testers, 14 days)
  before production.

Checks: `npm run play:test`.

## Optional later: Apple App Store

Apple does not accept plain PWAs; it needs a native wrapper (e.g.
Capacitor) plus an Apple Developer account (annual fee, owner's identity)
and review. The web/PWA code is reused inside the wrapper.
