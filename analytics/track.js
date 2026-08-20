/**
 * track.js — tiny (~1KB), cookieless, privacy-respecting page + event tracker.
 *
 * Drop `<script src="/analytics/track.js" defer></script>` into the site layout.
 * It sends a pageview on load (and on SPA route changes) plus an easy API for
 * custom events (e.g. subscribe conversions). No cookies, no fingerprinting;
 * honours Do Not Track. Posts to config.analytics.ingestEndpoint.
 *
 * Payload shape is documented in analytics/schema.md.
 */
(function () {
  var ENDPOINT = "/api/collect"; // keep in sync with site.config.json analytics.ingestEndpoint
  var RESPECT_DNT = true;

  if (RESPECT_DNT && (navigator.doNotTrack === "1" || window.doNotTrack === "1")) return;

  function referrerHost() {
    try {
      if (!document.referrer) return "(direct)";
      var h = new URL(document.referrer).hostname;
      if (h === location.hostname) return "(internal)";
      return h;
    } catch (e) {
      return "(unknown)";
    }
  }

  function utm() {
    var p = new URLSearchParams(location.search);
    return {
      source: p.get("utm_source") || null,
      medium: p.get("utm_medium") || null,
      campaign: p.get("utm_campaign") || null,
    };
  }

  function send(type, extra) {
    var body = JSON.stringify(
      Object.assign(
        {
          type: type,
          path: location.pathname,
          title: document.title,
          referrer: referrerHost(),
          utm: utm(),
          screen: screen.width + "x" + screen.height,
          ts: new Date().toISOString(),
        },
        extra || {}
      )
    );
    // sendBeacon survives page unload; fall back to fetch keepalive.
    if (navigator.sendBeacon) navigator.sendBeacon(ENDPOINT, body);
    else fetch(ENDPOINT, { method: "POST", body: body, keepalive: true, headers: { "Content-Type": "application/json" } });
  }

  // Public API: window.track('subscribe', { plan:'free' })
  window.track = function (name, props) {
    send("event", { name: name, props: props || {} });
  };

  // Initial + SPA pageviews
  send("pageview");
  var lastPath = location.pathname;
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    history[m] = function () {
      var r = orig.apply(this, arguments);
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        send("pageview");
      }
      return r;
    };
  });
  window.addEventListener("popstate", function () {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      send("pageview");
    }
  });
})();
