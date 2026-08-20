#!/usr/bin/env node
/**
 * Generates analytics/sample-data.json: a realistic 30-day rollup matching the
 * contract in schema.md. Seeded PRNG so output is deterministic/reproducible.
 * Replace with the real aggregation job once the collector is live; the
 * dashboard reads whatever lands at this path.
 *
 * Usage: node analytics/generate-sample-data.mjs
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

// Deterministic PRNG (mulberry32)
let seed = 0x9e3779b9;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const END = new Date("2026-08-19T00:00:00Z");
const DAYS = 30;
const dateStr = (d) => d.toISOString().slice(0, 10);

const traffic = [];
const subscribers = [];
let subsTotal = 180; // starting subscriber base coming into Week 3
let subsStart = null;

for (let i = DAYS - 1; i >= 0; i--) {
  const d = new Date(END);
  d.setUTCDate(END.getUTCDate() - i);
  const dow = d.getUTCDay();
  const weekendDip = dow === 0 || dow === 6 ? 0.65 : 1;
  // Gentle upward trend across the month + noise
  const trend = 1 + (DAYS - i) * 0.02;
  const visitors = Math.round((140 + rnd() * 90) * weekendDip * trend);
  const pageviews = Math.round(visitors * (1.7 + rnd() * 0.5));
  traffic.push({ date: dateStr(d), pageviews, visitors });

  const newSubs = Math.round((visitors / 60) * (0.8 + rnd() * 0.9));
  subsTotal += newSubs;
  if (subsStart === null) subsStart = subsTotal - newSubs;
  subscribers.push({ date: dateStr(d), total: subsTotal, new: newSubs });
}

const sum = (arr, k) => arr.reduce((a, x) => a + x[k], 0);
const totalPV = sum(traffic, "pageviews");
const totalVis = sum(traffic, "visitors");

const topContent = [
  { path: "/p/the-first-1000-subscribers", title: "The First 1,000 Subscribers", share: 0.34, avgTimeSec: 214 },
  { path: "/p/why-content-businesses-compound", title: "Why Content Businesses Compound", share: 0.27, avgTimeSec: 198 },
  { path: "/", title: "Home", share: 0.18, avgTimeSec: 42 },
  { path: "/archive", title: "Archive", share: 0.11, avgTimeSec: 58 },
  { path: "/subscribe", title: "Subscribe", share: 0.06, avgTimeSec: 71 },
  { path: "/about", title: "About", share: 0.04, avgTimeSec: 36 },
].map((c) => ({ path: c.path, title: c.title, pageviews: Math.round(totalPV * c.share), avgTimeSec: c.avgTimeSec }));

const referrers = [
  { source: "(direct)", share: 0.31 },
  { source: "news.ycombinator.com", share: 0.19 },
  { source: "google.com", share: 0.17 },
  { source: "twitter.com", share: 0.12 },
  { source: "linkedin.com", share: 0.08 },
  { source: "reddit.com", share: 0.07 },
  { source: "newsletter (email)", share: 0.06 },
].map((r) => ({ source: r.source, visitors: Math.round(totalVis * r.share) }));

const channels = [
  { channel: "Direct", visitors: Math.round(totalVis * 0.31) },
  { channel: "Referral", visitors: Math.round(totalVis * 0.26) },
  { channel: "Organic Search", visitors: Math.round(totalVis * 0.17) },
  { channel: "Social", visitors: Math.round(totalVis * 0.2) },
  { channel: "Email", visitors: Math.round(totalVis * 0.06) },
];

const data = {
  generatedAt: "2026-08-20T00:00:00Z",
  range: { start: traffic[0].date, end: traffic[traffic.length - 1].date, label: "Last 30 days" },
  totals: {
    pageviews: totalPV,
    visitors: totalVis,
    subscribers: subsTotal,
    subscribersDelta: subsTotal - subsStart,
    avgTimeOnPageSec: Math.round(sum(topContent, "avgTimeSec") / topContent.length),
  },
  traffic,
  topContent,
  referrers,
  subscribers,
  channels,
};

writeFileSync(join(here, "sample-data.json"), JSON.stringify(data, null, 2));
console.log(`Wrote sample-data.json: ${totalPV} pageviews, ${totalVis} visitors, ${subsTotal} subscribers over ${DAYS}d`);
