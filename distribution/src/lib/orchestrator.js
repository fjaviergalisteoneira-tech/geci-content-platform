// The distribution pipeline. This is the "automated end-to-end" core:
//
//   published posts ──► regenerate RSS + JSON feeds  (syndication channel)
//                   └──► newsletter to confirmed subscribers for NEW posts only
//
// It is idempotent: re-running with no new posts regenerates feeds but sends no
// duplicate email. Triggered on demand (`distribute`), by the file watcher on a
// new post, or on a schedule (cron) — all call this same function.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadPosts } from "./posts.js";
import { buildRss, buildJsonFeed } from "./feeds.js";
import { SubscriberStore } from "./subscribers.js";
import { DistributionState } from "./state.js";
import { makeAdapter } from "./adapters.js";
import { sendPost } from "./newsletter.js";
import { log } from "./logger.js";

function stamp(now) {
  return now.toISOString().replace(/[:.]/g, "-");
}

export function generateFeeds(config, now = new Date()) {
  const posts = loadPosts(config.absContent, config.site);
  const rss = buildRss(posts, config.site, config.feeds, now);
  const json = buildJsonFeed(posts, config.site, config.feeds);
  mkdirSync(config.absPublic, { recursive: true });
  writeFileSync(path.join(config.absPublic, config.feeds.rssPath), rss);
  writeFileSync(path.join(config.absPublic, config.feeds.jsonPath), json);
  log.info("feeds.generated", { posts: posts.length, out: config.paths.public });
  return { posts, rss, json };
}

// Runs the full pipeline. Options:
//   dryRun     - regenerate feeds but do not send newsletters or mutate state
//   force      - re-send even posts already recorded as sent (careful!)
export async function distribute(config, { dryRun = false, force = false, now = new Date() } = {}) {
  const { posts } = generateFeeds(config, now);

  const store = new SubscriberStore(config.absData);
  const state = new DistributionState(config.absData);
  const active = store.active();

  const newPosts = posts.filter((p) => force || !state.wasSent(p.slug));
  const summary = {
    feeds: { rss: config.feeds.rssPath, json: config.feeds.jsonPath, items: posts.length },
    activeSubscribers: active.length,
    newPosts: newPosts.map((p) => p.slug),
    sent: [],
    dryRun,
  };

  if (dryRun) {
    log.info("distribute.dryRun", { newPosts: newPosts.length, subscribers: active.length });
    return summary;
  }

  if (newPosts.length === 0) {
    log.info("distribute.noNewPosts", { feedsItems: posts.length });
    state.setLastRun({ at: now.toISOString(), newPosts: 0, delivered: 0 });
    return summary;
  }

  const adapter = makeAdapter(config.newsletter.adapter, config.absData);
  const runStamp = stamp(now);

  // Oldest-first so the archive/outbox reads chronologically.
  for (const post of [...newPosts].reverse()) {
    if (active.length === 0) {
      // No audience yet: still mark sent so a later subscriber isn't blasted
      // with the entire backlog. Backfill is an explicit `--force` decision.
      state.markSent(post.slug, { at: now.toISOString(), delivered: 0, skipped: "no-subscribers" });
      summary.sent.push({ slug: post.slug, delivered: 0, failed: 0, note: "no-subscribers" });
      continue;
    }
    const results = await sendPost(post, active, adapter, config, runStamp);
    const delivered = results.filter((r) => r.ok).length;
    const failed = results.length - delivered;
    state.markSent(post.slug, { at: now.toISOString(), delivered, failed, adapter: config.newsletter.adapter });
    summary.sent.push({ slug: post.slug, delivered, failed });
    log.info("distribute.postSent", { slug: post.slug, delivered, failed });
  }

  const delivered = summary.sent.reduce((n, s) => n + (s.delivered || 0), 0);
  state.setLastRun({ at: now.toISOString(), newPosts: newPosts.length, delivered });
  return summary;
}
