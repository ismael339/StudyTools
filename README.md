# StudyTools

Free study tools for students, live at [www.studytools.pro](https://www.studytools.pro)
(also deployed on Vercel). Static HTML pages plus Vercel serverless functions —
no build step, no framework.

## What's here

- **Tool pages** (root `*.html`): AI tutor (`study-assistant.html`), exam solver,
  AI notes (`app.html`), flashcard maker, citation generator, grade / GPA /
  percentage calculators, GPA goal calculator, word counter, quiz maker,
  Cornell notes generator, exam countdown, planner, study schedule and
  Pomodoro timer. The home page (`index.html`) is a searchable directory of
  all 20 tools.
- **Study guides**: long-form articles listed from the hub in `blog.html`.
  Every guide must appear there exactly once (enforced by `seo:check`).
- **`api/`**: Vercel functions — AI tutor/chat, planner coach, PayPal billing
  and webhooks, newsletter. Do not break these when editing pages.
- **`css/` / `js/`**: shared design (`studytools-design.css`), tool-page styles
  (`tools.css`), client-side tool logic (`js/tools.js`), consent/analytics,
  Firebase auth and premium status helpers.
- **`scripts/`**: maintenance and verification scripts (below).
- **`vercel.json`**: redirects (including 301s from removed pages to their
  closest surviving equivalent), security/cache headers, function config, crons.

Client-side tools run entirely in the browser: no account, no uploads.
Analytics is GTM + GA4 behind Consent Mode v2 (`js/consent.js` must load
before GTM on every public page).

## Checks

```sh
npm run seo:check    # titles/canonicals unique, no broken or redirected
                     # internal links, no orphans, sitemap + blog hub in sync,
                     # consent/GTM shell present. Must pass with 0 errors.
npm run tools:test   # logic tests for js/tools.js (word counter, percentage,
                     # GPA goal, exam plan, quiz parsing, Cornell markdown)
npm run sitemap      # regenerate sitemap.xml from the pages on disk
npm run tutor:check  # AI tutor wiring checks
```

Run `npm run sitemap` after adding or removing a page, then `npm run seo:check`.

## Adding a new tool

1. Copy the shell of an existing tool page (e.g. `word-counter.html`): consent
   script first, then GA4, `analytics-events.js`, then GTM; unique `<title>`
   (≤70 chars), meta description (50–165 chars), canonical, OG/Twitter tags,
   one `<h1>`, shared header/footer.
2. Put logic in `js/tools.js` as a pure function (exported for Node) plus DOM
   wiring guarded by element existence; style with `css/tools.css`.
3. Add a test case in `scripts/tools-check.mjs`.
4. Add the page to the `TOOLS` set in `scripts/build-sitemap.mjs` (priority
   0.9; anything left at 0.8 is treated as a guide and must be added to
   `blog.html`), add a card to the home-page directory in `index.html`, and
   link it from related tools.
5. `npm run sitemap && npm run seo:check && npm run tools:test` — all green
   before committing.

## Removing a page

Delete the file, remove internal links to it, add a 301 in `vercel.json` to
the closest surviving page (never the home page without a reason), then
regenerate the sitemap and run `seo:check`.
