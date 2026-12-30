// Add the installable-app (PWA) shell to every page, idempotently.
//
//   node scripts/pwa-pass.mjs
//
// Inserts the web app manifest, theme/apple meta, /css/pwa.css and
// /js/pwa.js before </head>, and normalises theme-color to the app navy.
// Run after adding a page; scripts/pwa-check.mjs verifies the result.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const THEME = '#172554';
const SNIPPET = [
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="StudyTools">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<link rel="stylesheet" href="/css/pwa.css">',
  '<script src="/js/pwa.js" defer></script>'
].join('\n');

let changed = 0;
for (const file of readdirSync(ROOT).filter(f => f.endsWith('.html')).sort()) {
  const path = join(ROOT, file);
  let html = readFileSync(path, 'utf8');
  const before = html;

  if (!html.includes('rel="manifest"')) {
    html = html.replace(/<\/head>/i, SNIPPET + '\n</head>');
  }
  if (/<meta name="theme-color"[^>]*>/i.test(html)) {
    html = html.replace(/<meta name="theme-color" content="[^"]*">/i,
      '<meta name="theme-color" content="' + THEME + '">');
  } else {
    html = html.replace(/<\/head>/i,
      '<meta name="theme-color" content="' + THEME + '">\n</head>');
  }
  // The home page used to register the service worker inline; /js/pwa.js
  // owns registration (and update prompts) now.
  html = html.replace(/<script>\s*\/\/ One registration at the root;[\s\S]*?<\/script>\s*/i, '');

  if (html !== before) {
    writeFileSync(path, html);
    changed++;
    console.log('pwa shell: ' + file);
  }
}
console.log(changed + ' page(s) updated');
