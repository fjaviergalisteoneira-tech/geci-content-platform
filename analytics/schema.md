# Analytics data contract

The tracker (`analytics/track.js`) POSTs JSON to `analytics.ingestEndpoint`
(`/api/collect`). The collector is expected to (a) drop the raw IP after deriving
country, (b) not set cookies, and (c) append one row per event. The dashboard
(`analytics/dashboard.html`) reads a rolled-up JSON matching `sample-data.json`.

## Ingest event (written by track.js)
```jsonc
{
  "type": "pageview" | "event",
  "path": "/p/the-first-1000-subscribers",
  "title": "The First 1,000 Subscribers — The Content Co",
  "referrer": "news.ycombinator.com" | "(direct)" | "(internal)",
  "utm": { "source": "newsletter", "medium": "email", "campaign": "week3" },
  "screen": "1512x982",
  "ts": "2026-08-19T14:03:11.000Z",
  "name": "subscribe",          // events only
  "props": { "plan": "free" }   // events only
}
```

## Rolled-up dashboard feed (`sample-data.json`)
Produced by a daily aggregation job over the raw events. Shape:
```jsonc
{
  "generatedAt": "ISO-8601",
  "range": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "label": "Last 30 days" },
  "totals": { "pageviews": int, "visitors": int, "subscribers": int,
              "subscribersDelta": int, "avgTimeOnPageSec": int },
  "traffic": [ { "date": "YYYY-MM-DD", "pageviews": int, "visitors": int } ],
  "topContent": [ { "path": str, "title": str, "pageviews": int, "avgTimeSec": int } ],
  "referrers": [ { "source": str, "visitors": int } ],
  "subscribers": [ { "date": "YYYY-MM-DD", "total": int, "new": int } ],
  "channels": [ { "channel": str, "visitors": int } ]
}
```

Keeping the dashboard on this rolled-up contract (not raw events) means the
front end stays fast and the same file can be served from a static host, a
GA4/Plausible export shim, or the self-hosted collector — whatever wins.
