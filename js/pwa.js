// StudyTools installable app (PWA) controller.
//
// One codebase, two surfaces: the public website and the installed app on
// Android, iPhone/iPad, Windows, macOS and ChromeOS. This script:
//   1. registers the service worker (offline tools + cached pages),
//   2. captures the browser install prompt and offers it from any
//      [data-pwa-install] button plus a dismissible banner,
//   3. explains the manual Share -> Add to Home Screen flow on iOS,
//   4. adds app-style bottom navigation when running installed, and
//   5. surfaces service-worker updates instead of silently serving stale UI.
//
// It never blocks content, never shows on auth/checkout pages, waits for the
// cookie banner to be answered, and remembers a dismissal for 30 days.
//
// Store mode: the Google Play app (Trusted Web Activity) launches with
// ?source=play and an android-app:// referrer. Play policy forbids selling
// digital goods through PayPal inside the app or steering to external
// payment, so store mode hides buy CTAs ([data-buy-cta]) and the checkout
// scripts refuse to render PayPal buttons. Login and existing Pro keep
// working; the plain website is unchanged.

(function () {
  'use strict';

  var DISMISS_KEY = 'studytools_pwa_dismissed_at';
  var DISMISS_DAYS = 30;
  var BANNER_DELAY_MS = 12000;
  var NO_BANNER = /^\/(login|register|profile|pro|pro-success|exam-pass|delete-account|404)(\.html)?$/i;
  var STORE_KEY = 'studytools_store_mode';

  var deferredPrompt = null;
  var bannerShown = false;
  var refreshing = false;

  function detectStoreMode() {
    try {
      var source = new URLSearchParams(window.location.search).get('source');
      if (source === 'play' || (document.referrer || '').indexOf('android-app://') === 0) {
        window.localStorage.setItem(STORE_KEY, 'play');
      }
      return window.localStorage.getItem(STORE_KEY) === 'play';
    } catch (e) {
      return new URLSearchParams(window.location.search).get('source') === 'play';
    }
  }

  var storeMode = detectStoreMode();
  if (storeMode && document.documentElement) {
    document.documentElement.classList.add('store-mode');
  }

  function isStandalone() {
    return Boolean(
      (window.matchMedia && (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches
      )) ||
      window.navigator.standalone === true
    );
  }

  function isIOS() {
    var ua = window.navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  }

  function isSafari() {
    var ua = window.navigator.userAgent || '';
    return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  }

  function dismissedRecently() {
    try {
      var at = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      return at > 0 && (Date.now() - at) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
    } catch (e) { return false; }
  }

  function rememberDismissal() {
    try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) { /* private mode */ }
  }

  function analytics(eventName) {
    var a = window.StudyToolsAnalytics;
    if (a && typeof a.pwaEvent === 'function') a.pwaEvent(eventName);
  }

  function toast(message, actionLabel, action) {
    var old = document.querySelector('.st-pwa-toast');
    if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'st-pwa-toast';
    box.setAttribute('role', 'status');
    var text = document.createElement('span');
    text.textContent = message;
    box.appendChild(text);
    if (actionLabel && action) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = actionLabel;
      btn.addEventListener('click', function () { box.remove(); action(); });
      box.appendChild(btn);
    }
    document.body.appendChild(box);
    window.setTimeout(function () { if (box.parentNode) box.remove(); }, 12000);
    return box;
  }

  // --- install ------------------------------------------------------------
  function install() {
    if (isStandalone()) {
      toast('StudyTools is already installed on this device.');
      return Promise.resolve('installed');
    }
    if (deferredPrompt) {
      var promptEvent = deferredPrompt;
      deferredPrompt = null;
      return promptEvent.prompt()
        .then(function () { return promptEvent.userChoice; })
        .then(function (choice) {
          analytics(choice && choice.outcome === 'accepted' ? 'pwa_install_accepted' : 'pwa_install_dismissed');
          hideBanner();
          return choice && choice.outcome;
        })
        .catch(function () { return 'error'; });
    }
    if (isIOS()) {
      toast('In Safari, tap Share, then “Add to Home Screen”, then Add.');
      analytics('pwa_ios_instructions');
      return Promise.resolve('ios-instructions');
    }
    toast('Open your browser menu and choose “Install app” or “Add to Home screen”.');
    return Promise.resolve('manual');
  }

  function hideBanner() {
    var banner = document.querySelector('.st-pwa-banner');
    if (banner) banner.remove();
  }

  function showBanner() {
    if (bannerShown || isStandalone() || dismissedRecently()) return;
    if (NO_BANNER.test(window.location.pathname)) return;
    if (document.getElementById('st-consent')) return; // cookie choice first
    if (!deferredPrompt && !(isIOS() && isSafari())) return;
    bannerShown = true;

    var banner = document.createElement('div');
    banner.className = 'st-pwa-banner';
    banner.setAttribute('role', 'complementary');
    banner.setAttribute('aria-label', 'Install the StudyTools app');

    var icon = document.createElement('img');
    icon.src = '/icons/icon-192.png';
    icon.alt = '';
    banner.appendChild(icon);

    var copy = document.createElement('div');
    copy.className = 'st-pwa-banner-copy';
    var title = document.createElement('strong');
    title.textContent = 'Install the StudyTools app';
    var sub = document.createElement('span');
    sub.textContent = isIOS()
      ? 'Tap Share, then “Add to Home Screen”. Same tools, one tap away.'
      : 'Same free tools, one tap away — with offline calculators and focus timer.';
    copy.appendChild(title);
    copy.appendChild(sub);
    banner.appendChild(copy);

    var actions = document.createElement('div');
    actions.className = 'st-pwa-actions';
    var installBtn = document.createElement('button');
    installBtn.type = 'button';
    installBtn.className = 'st-pwa-install';
    installBtn.textContent = isIOS() ? 'How to install' : 'Install app';
    installBtn.addEventListener('click', function () { install(); });
    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'st-pwa-dismiss';
    dismissBtn.setAttribute('aria-label', 'Not now');
    dismissBtn.textContent = '×';
    dismissBtn.addEventListener('click', function () {
      rememberDismissal();
      hideBanner();
      analytics('pwa_banner_dismissed');
    });
    actions.appendChild(installBtn);
    actions.appendChild(dismissBtn);
    banner.appendChild(actions);
    document.body.appendChild(banner);
    analytics('pwa_banner_shown');
  }

  function scheduleBanner() {
    window.setTimeout(function () {
      showBanner();
      if (!bannerShown) window.setTimeout(showBanner, 15000);
    }, BANNER_DELAY_MS);
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredPrompt = event;
    document.querySelectorAll('[data-pwa-install]').forEach(function (btn) {
      btn.hidden = false;
    });
    scheduleBanner();
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    hideBanner();
    analytics('pwa_installed');
    toast('StudyTools installed. Find it on your home screen or app list.');
  });

  // --- installed-app navigation -------------------------------------------
  function addAppNav() {
    if (!isStandalone() || document.querySelector('.st-app-nav')) return;
    document.body.classList.add('st-standalone');
    var path = window.location.pathname;
    var items = [
      ['/', '⌂', 'Home'],
      ['/study-assistant.html', '✦', 'AI Tutor'],
      ['/app.html', '▤', 'AI Notes'],
      ['/pomodoro-timer.html', '◷', 'Focus'],
      ['/profile.html', '◉', 'Profile']
    ];
    var nav = document.createElement('nav');
    nav.className = 'st-app-nav';
    nav.setAttribute('aria-label', 'StudyTools app');
    items.forEach(function (item) {
      var a = document.createElement('a');
      a.href = item[0];
      if (path === item[0] || (item[0] === '/' && path === '/index.html')) {
        a.setAttribute('aria-current', 'page');
      }
      var icon = document.createElement('span');
      icon.className = 'st-app-nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = item[1];
      var label = document.createElement('span');
      label.textContent = item[2];
      a.appendChild(icon);
      a.appendChild(label);
      nav.appendChild(a);
    });
    document.body.appendChild(nav);
  }

  // --- service worker + updates ---------------------------------------------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').then(function (registration) {
      function watchInstalling(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            toast('A new version of StudyTools is ready.', 'Update', function () {
              worker.postMessage({ type: 'SKIP_WAITING' });
            });
          }
        });
      }
      if (registration.waiting && navigator.serviceWorker.controller) {
        watchInstalling(registration.waiting);
        toast('A new version of StudyTools is ready.', 'Update', function () {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        });
      }
      registration.addEventListener('updatefound', function () {
        watchInstalling(registration.installing);
      });
    }).catch(function () { /* the website still works without offline support */ });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  function wireInstallButtons() {
    document.querySelectorAll('[data-pwa-install]').forEach(function (btn) {
      btn.addEventListener('click', function () { install(); });
    });
    var status = document.querySelector('[data-pwa-status]');
    if (status) {
      status.textContent = isStandalone()
        ? 'You are using the installed StudyTools app on this device.'
        : 'StudyTools installs from the browser — no app-store account needed.';
    }
  }

  function start() {
    if (storeMode) {
      document.querySelectorAll('[data-buy-cta]').forEach(function (el) { el.hidden = true; });
    }
    addAppNav();
    wireInstallButtons();
    registerServiceWorker();
    if (isIOS() && isSafari() && !isStandalone()) scheduleBanner();
    window.addEventListener('offline', function () {
      toast('You are offline. Cached tools still work; AI and account features need a connection.');
    });
    window.addEventListener('online', function () {
      toast('Back online.');
    });
  }

  window.StudyToolsPWA = {
    storeMode: storeMode,
    install: install,
    isStandalone: isStandalone,
    canInstall: function () { return Boolean(deferredPrompt) || (isIOS() && isSafari()); }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
