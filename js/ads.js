// StudyTools ads controller — Monetag In-Page Push, the free tier's revenue.
//
//   <script src="/js/ads.js" defer></script>   (public pages)
//
// Rules enforced before anything loads from Monetag, in order:
//   1. Eligible page only: home, tools and guides yes; never the AI tutor,
//      checkout, login/register/profile, Pro or the Exam Pass page.
//   2. No engagement gate: the tag loads as soon as consent + not-Pro are
//      known, exactly like Monetag's own snippet. The previous scroll/dwell
//      gates meant real visitors (and the owner) never saw an ad at all.
//   3. Cookie consent: Monetag sets ad cookies, so studytools_consent must
//      be 'all'. Accepting the banner later still counts (we re-check).
//   4. Never for Pro: "no ads anywhere" is a paid benefit, so entitlement is
//      verified with the server before loading. Pages that do not already
//      load Firebase get it lazily at this point, and if Pro status cannot
//      be determined we do not load the ad (fail closed).
//   5. Once per page, and fully inert while the zone id is empty
//      (the kill-switch).
//   6. House fallback: if Monetag fails to load or shows nothing within
//      6 seconds (no fill is common at small traffic), a dismissible
//      Exam Pass promo card appears instead, under the same gates, so
//      the free tier still monetises. No popunder/direct link, ever.
//
// NOTE: Monetag's web platform does NOT offer rewarded video (SDK-for-TMA
// only), so STRewards.canReward() stays false on web. The server-side reward
// API (/api/reward) remains for a future rewarded provider.

(function () {
  'use strict';

  var ZONE_ID = '12619090'; // Monetag In-Page Push zone; empty = ads off
  var VIGNETTE_ZONE_ID = '12619968'; // Monetag Vignette Banner zone (owner-supplied)
  var SCROLL_RATIO = 0;
  var DWELL_MS = 0;
  var AD_FILL_WAIT_MS = 6000;
  var HOUSE_DISMISS_KEY = 'studytools_house_promo_dismissed_at';
  var HOUSE_DISMISS_DAYS = 7;
  var RECHECK_MS = 3000;
  var RECHECK_LIMIT = 100; // ~5 minutes of waiting for consent/auth

  var DENY = /^\/(study-assistant|login|register|profile|pro|pro-success|exam-pass|get-the-app|offline|404)(\.html)?$/i;

  // --- pure eligibility logic (unit-tested in scripts/monetization-check.mjs)
  function isEligiblePath(path) {
    var clean = String(path || '/').split('?')[0].split('#')[0];
    if (clean === '/' || clean === '/index.html') return true;
    return !DENY.test(clean);
  }

  function shouldLoad(state) {
    return Boolean(
      state.zoneId &&
      state.engaged &&
      state.consent === 'all' &&
      state.isPro === false &&
      isEligiblePath(state.path)
    );
  }

  if (typeof window === 'undefined') {
    // Node (tests): expose the pure logic, touch nothing else.
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        isEligiblePath: isEligiblePath, shouldLoad: shouldLoad, DENY: DENY,
        SCROLL_RATIO: SCROLL_RATIO, DWELL_MS: DWELL_MS,
        AD_FILL_WAIT_MS: AD_FILL_WAIT_MS, HOUSE_DISMISS_DAYS: HOUSE_DISMISS_DAYS
      };
    }
    return;
  }

  var ST_CONFIG = {
    monetag: {
      inPagePush: { zoneId: ZONE_ID },
      rewarded: { zoneId: '', rewardPerVideo: 3 }
    },
    maxDisplayPerArticle: 1
  };

  function consent() {
    try { return localStorage.getItem('studytools_consent'); } catch (e) { return null; }
  }

  var engaged = true; // no engagement gate (see header note 2)
  var loaded = false;
  var checking = false;
  var rechecks = 0;

  function markEngaged() { engaged = true; maybeLoad(); }

  function watchEngagement() {
    function onScroll() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      if (max <= 0 || window.scrollY / max >= SCROLL_RATIO) {
        window.removeEventListener('scroll', onScroll);
        markEngaged();
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    setTimeout(markEngaged, DWELL_MS);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[src="' + src + '"]')) return resolve();
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // Resolves true (Pro), false (free/anonymous) or null (unknown).
  var proPromise = null;
  function resolvePro() {
    // Fast path: a visitor with no sign-in flag cannot be Pro, so do not
    // load Firebase just to learn that (it delayed/skipped ads for the
    // anonymous majority). Logged-in visitors still verify server-side
    // below and unknown status stays fail-closed.
    try {
      if (localStorage.getItem('studytools_logged_in') !== 'true') {
        return Promise.resolve(false);
      }
    } catch (e) { /* storage unavailable: fall through to verification */ }
    if (proPromise) return proPromise;
    proPromise = (function () {
      var chain = Promise.resolve();
      if (typeof firebase === 'undefined' || !firebase.auth) {
        chain = chain
          .then(function () { return loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js'); })
          .then(function () { return loadScript('https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js'); })
          .then(function () { return loadScript('/js/firebase-config.js'); });
      }
      if (!window.PremiumLimits) {
        chain = chain.then(function () { return loadScript('/js/premium-limits.js'); });
      }
      return chain.then(function () {
        return new Promise(function (resolve) {
          var done = false;
          var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 6000);
          firebase.auth().onAuthStateChanged(function (user) {
            if (done) return;
            if (!user) { done = true; clearTimeout(timer); resolve(false); return; }
            window.PremiumLimits.refresh(true).then(function (state) {
              if (done) return;
              done = true; clearTimeout(timer);
              resolve(state && state.active === true);
            }).catch(function () {
              if (!done) { done = true; clearTimeout(timer); resolve(null); }
            });
          });
        });
      }).catch(function () { return null; });
    })();
    return proPromise;
  }

  var houseShown = false;
  function houseDismissedRecently() {
    try {
      var at = Number(localStorage.getItem(HOUSE_DISMISS_KEY) || 0);
      return at > 0 && (Date.now() - at) < HOUSE_DISMISS_DAYS * 24 * 60 * 60 * 1000;
    } catch (e) { return false; }
  }

  // Own Exam Pass promo when Monetag has no fill. Same gates as the ad
  // (eligible page, consent 'all', verified not-Pro: loadAd is
  // only reached through shouldLoad), once per page, dismissible for
  // 7 days. Sits below the cookie banner's z-index (99999).
  function showHousePromo() {
    if (houseShown || houseDismissedRecently()) return;
    if (!isEligiblePath(location.pathname) || consent() !== 'all') return;
    if (document.getElementById('st-house-promo')) return;
    houseShown = true;
    var card = document.createElement('div');
    card.id = 'st-house-promo';
    card.setAttribute('role', 'complementary');
    card.setAttribute('aria-label', 'Exam Pass offer');
    card.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99998;' +
      'width:min(340px,calc(100vw - 32px));box-sizing:border-box;' +
      'background:#172554;color:#fff;border-radius:16px;padding:18px;' +
      'box-shadow:0 18px 50px rgba(15,23,42,.35);' +
      'font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif';
    card.innerHTML =
      '<button type="button" aria-label="Dismiss" style="position:absolute;top:8px;right:12px;' +
      'background:none;border:0;color:#bfdbfe;font-size:20px;line-height:1;cursor:pointer;padding:4px">&times;</button>' +
      '<strong style="display:block;font-size:17px;margin:0 24px 6px 0">Exam week coming up?</strong>' +
      '<span style="display:block;color:#dbeafe;margin-bottom:12px">Get 7 days of Pro for \u20ac2.99, one payment: ' +
      '2000 AI requests a day, full answers, no ads. No subscription.</span>' +
      '<a href="/exam-pass.html" style="display:inline-block;background:#fff;color:#172554;' +
      'font-weight:800;text-decoration:none;border-radius:10px;padding:10px 16px">Get the Exam Pass</a>';
    card.querySelector('button').addEventListener('click', function () {
      try { localStorage.setItem(HOUSE_DISMISS_KEY, String(Date.now())); } catch (e) { /* private mode */ }
      if (card.parentNode) card.parentNode.removeChild(card);
    });
    document.body.appendChild(card);
  }

  function adElementPresent() {
    var nodes = document.body ? document.body.querySelectorAll('iframe, div') : [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.id === 'st-house-promo') continue;
      var marker = ((el.src || '') + ' ' + (el.id || '') + ' ' +
        (typeof el.className === 'string' ? el.className : '')).toLowerCase();
      if (marker.indexOf('monetag') !== -1 || marker.indexOf('nap5k') !== -1 || marker.indexOf('n6wxm') !== -1 || marker.indexOf('vignette') !== -1) return true;
    }
    return false;
  }

  function loadAd() {
    if (loaded || document.querySelector('script[data-st-monetag-loaded]')) return;
    loaded = true;
    var s = document.createElement('script');
    s.dataset.zone = ZONE_ID;
    s.dataset.stMonetagLoaded = '1';
    s.src = 'https://nap5k.com/tag.min.js';
    s.async = true;
    s.onload = function () {
      // Loaded is not shown: with no fill nothing appears, so fall back
      // to the house promo if no ad element shows up in time.
      setTimeout(function () { if (!adElementPresent()) showHousePromo(); }, AD_FILL_WAIT_MS + 4000);
    };
    s.onerror = function () { showHousePromo(); };
    // Monetag's own snippet appends the tag to the last of
    // [documentElement, body]; mirror it exactly so their loader
    // initialises the same way as a copy-pasted tag.
    [document.documentElement, document.body].filter(Boolean).pop().appendChild(s);
    // Second format: Vignette Banner, same gates, official snippet shape.
    // Two formats fill independently; house promo only if neither shows.
    if (VIGNETTE_ZONE_ID) {
      var v = document.createElement('script');
      v.dataset.zone = VIGNETTE_ZONE_ID;
      v.src = 'https://n6wxm.com/vignette.min.js';
      v.async = true;
      [document.documentElement, document.body].filter(Boolean).pop().appendChild(v);
    }
    if (window.StudyToolsAnalytics && window.StudyToolsAnalytics.adLoaded) {
      window.StudyToolsAnalytics.adLoaded(location.pathname);
    }
  }

  function maybeLoad() {
    if (loaded || checking || !engaged) return;
    if (!isEligiblePath(location.pathname) || !ZONE_ID) return;
    if (consent() !== 'all') return; // re-check timer keeps watching
    checking = true;
    resolvePro().then(function (isPro) {
      checking = false;
      if (shouldLoad({
        zoneId: ZONE_ID, engaged: engaged, consent: consent(),
        isPro: isPro, path: location.pathname
      })) {
        loadAd();
      }
      // isPro === null (unknown): stay unloaded; the re-check timer retries
      // with a fresh resolution rather than risking an ad for a subscriber.
      if (isPro === null) proPromise = null;
    });
  }

  var STRewards = {
    config: ST_CONFIG,
    canReward: function () { return false; },
    play: function (container, onComplete) { if (onComplete) onComplete(false); }
  };

  window.STAds = {
    config: ST_CONFIG,
    isEligiblePath: isEligiblePath,
    shouldLoad: shouldLoad,
    // Backwards-compatible name; now engagement-gated instead of immediate.
    injectDisplay: maybeLoad,
    canShowAds: function () {
      return Boolean(ZONE_ID) && isEligiblePath(location.pathname) && consent() === 'all';
    }
  };
  window.STRewards = STRewards;

  function start() {
    if (!ZONE_ID || !isEligiblePath(location.pathname)) return;
    watchEngagement();
    var timer = setInterval(function () {
      rechecks++;
      if (loaded || rechecks > RECHECK_LIMIT) { clearInterval(timer); return; }
      maybeLoad();
    }, RECHECK_MS);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
