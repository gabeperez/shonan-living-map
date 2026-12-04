// Tracking loader. Reads window.SLM_CONFIG (served by the Worker at /config.js from wrangler.jsonc vars).
// A tag loads only when its id is set; with CONSENT_BANNER on, nothing loads until the visitor accepts.
(function () {
  var C = window.SLM_CONFIG || {}, loaded = false, KEY = 'slm-consent';
  var any = !!(C.ga4 || C.googleAds || C.metaPixel || C.xPixel || C.tiktokPixel);
  function script(src) { var s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); }
  function consent() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function load() {
    if (loaded || !any) return; loaded = true;
    if (C.ga4 || C.googleAds) {
      script('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(C.ga4 || C.googleAds));
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      gtag('js', new Date());
      if (C.ga4) gtag('config', C.ga4);
      if (C.googleAds) gtag('config', C.googleAds);
    }
    if (C.metaPixel) {
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', C.metaPixel); fbq('track', 'PageView');
    }
    if (C.xPixel) {
      !function (e, t, n, s, u, a) { e.twq || (s = e.twq = function () { s.exe ? s.exe.apply(s, arguments) : s.queue.push(arguments); }, s.version = '1.1', s.queue = [], u = t.createElement(n), u.async = !0, u.src = 'https://static.ads-twitter.com/uwt.js', a = t.getElementsByTagName(n)[0], a.parentNode.insertBefore(u, a)); }(window, document, 'script');
      twq('config', C.xPixel);
    }
    if (C.tiktokPixel) {
      !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent']; ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.instance = function (t) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e; }; ttq.load = function (e, n) { var r = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date; ttq._o = ttq._o || {}; ttq._o[e] = n || {}; n = document.createElement('script'); n.type = 'text/javascript'; n.async = !0; n.src = r + '?sdkid=' + e + '&lib=' + t; e = document.getElementsByTagName('script')[0]; e.parentNode.insertBefore(n, e); }; }(window, document, 'ttq');
      ttq.load(C.tiktokPixel); ttq.page();
    }
  }
  window.SLM_TRACK = {
    // in-app navigation (drilling into a town, neighbourhood or chome) counts as a page view on every platform
    page: function (path, title) {
      if (!loaded) return;
      if (window.gtag && C.ga4) gtag('event', 'page_view', {page_location: location.origin + path, page_path: path, page_title: title});
      if (window.fbq) fbq('track', 'PageView');
      if (window.twq) twq('config', C.xPixel);
      if (window.ttq) ttq.page();
    },
    // sign_up fires after the email sign-in completes; sign_up_start when the button is pressed
    event: function (name) {
      if (!loaded) return;
      var done = name === 'sign_up';
      if (window.gtag && C.ga4) gtag('event', name, {method: 'email'});
      if (done && window.gtag && C.googleAds && C.googleAdsSignupLabel) gtag('event', 'conversion', {send_to: C.googleAds + '/' + C.googleAdsSignupLabel});
      if (window.fbq) fbq('track', done ? 'CompleteRegistration' : 'Lead');
      if (done && window.twq && C.xSignupEvent) twq('event', C.xSignupEvent, {});
      if (window.ttq) ttq.track(done ? 'CompleteRegistration' : 'ClickButton');
    }
  };
  if (!C.consentBanner) { load(); return; }
  var c = consent();
  if (c === 'granted') { load(); return; }
  if (c === 'denied' || !any) return;
  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('div');
    b.className = 'consent'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Cookie consent');
    b.innerHTML = '<p>We use analytics and advertising cookies to count visits and measure ads. <a href="#privacy">Details</a></p><div><button type="button" data-c="denied">Decline</button><button type="button" data-c="granted">Accept</button></div>';
    b.addEventListener('click', function (e) {
      var v = e.target.getAttribute && e.target.getAttribute('data-c'); if (!v) return;
      try { localStorage.setItem(KEY, v); } catch (x) {}
      b.remove(); if (v === 'granted') load();
    });
    document.body.appendChild(b);
  });
})();
