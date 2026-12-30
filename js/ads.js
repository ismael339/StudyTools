// StudyTools ads controller — Monetag In-Page Push, the free tier's revenue.
//
//   <script src="/js/ads.js" defer></script>   (public pages)
//
// Rules enforced before anything loads from Monetag, in order:
//   1. Eligible page only: home, tools and guides yes; never the AI tutor,
//      checkout, login/register/profile, Pro or the Exam Pass page.
//   2. Real engagement first: the visitor has scrolled at least 35% of the
//      page or stayed 25 seconds. Bounces never see an ad, and the tool
//      above the fold is usable before any ad code arrives.
//   3. Cookie consent: Monetag sets ad cookies, so studytools_consent must
//      be 'all'. Accepting the banner later still counts (we re-check).
//   4. Never for Pro: "no ads anywhere" is a paid benefit, so entitlement is
//      verified with the server before loading. Pages that do not already
//      load Firebase get it lazily at this point, and if Pro status cannot
//      be determined we do not load the ad (fail closed).
//   5. Once per page, and fully inert while the zone id is empty
//      (the kill-switch).
//
// NOTE: Monetag's web platform does NOT offer rewarded video (SDK-for-TMA
// only), so STRewards.canReward() stays false on web. The server-side reward
// API (/api/reward) remains for a future rewarded provider.

(function () {
  'use strict';

  var ZONE_ID = '12064180'; // Monetag In-Page Push zone; empty = ads off
  var SCROLL_RATIO = 0.35;
  var DWELL_MS = 25000;
  var RECHECK_MS = 3000;
  var RECHECK_LIMIT = 100; // ~5 minutes of waiting for consent/auth

  var DENY = /^\/(study-assistant|login|register|profile|pro|pro-success|exam-pass|get-the-app|offline|delete-account|404)(\.html)?$/i;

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
      module.exports = { isEligiblePath: isEligiblePath, shouldLoad: shouldLoad, DENY: DENY };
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

  var engaged = false;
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

  function loadAd() {
    if (loaded || document.querySelector('script[data-st-monetag-loaded]')) return;
    loaded = true;
    var s = document.createElement('script');
    s.dataset.zone = ZONE_ID;
    s.dataset.stMonetagLoaded = '1';
    s.src = 'https://nap5k.com/tag.min.js';
    s.async = true;
    document.body.appendChild(s);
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
