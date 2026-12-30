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

## Optional next step: app stores

The PWA already covers every device without store fees. If store presence is
wanted later:

- **Google Play**: wrap this PWA as a Trusted Web Activity (Bubblewrap/PWABuilder),
  publish `/.well-known/assetlinks.json` with the signing-certificate
  fingerprint, and open a Play Console account (one-off fee, owner's identity).
- **Apple App Store**: Apple does not accept plain PWAs; it needs a native
  wrapper (e.g. Capacitor) plus an Apple Developer account (annual fee,
  owner's identity) and review. The web/PWA code is reused inside the wrapper.

Neither store step changes the website or the installed PWA.
