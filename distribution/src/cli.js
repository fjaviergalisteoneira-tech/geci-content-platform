#!/usr/bin/env node
// Command-line entry point for the distribution system.
//
//   dist build-feeds                  regenerate RSS + JSON feeds only
//   dist distribute [--dry-run]       full pipeline: feeds + newsletter for new posts
//         [--force]                   re-send posts already recorded as sent
//   dist subscribe <email>            capture a subscriber
//   dist unsubscribe <token>          suppress a subscriber
//   dist confirm <token>              confirm a double-opt-in subscriber
//   dist subscribers                  list subscriber stats
//   dist status                       show feed/subscriber/last-run status
//   dist watch                        watch content dir, auto-distribute on new posts

import { loadConfig } from "./lib/config.js";
import { distribute, generateFeeds } from "./lib/orchestrator.js";
import { SubscriberStore } from "./lib/subscribers.js";
import { DistributionState } from "./lib/state.js";
import { loadPosts } from "./lib/posts.js";
import { startWatcher } from "./watch.js";
import { log } from "./lib/logger.js";

function hasFlag(args, name) {
  return args.includes("--" + name);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const config = loadConfig();

  switch (cmd) {
    case "build-feeds": {
      generateFeeds(config);
      break;
    }
    case "distribute": {
      const summary = await distribute(config, {
        dryRun: hasFlag(rest, "dry-run"),
        force: hasFlag(rest, "force"),
      });
      process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
      break;
    }
    case "subscribe": {
      const email = rest[0];
      if (!email) return fail("usage: dist subscribe <email>");
      const store = new SubscriberStore(config.absData);
      const { subscriber, created } = store.subscribe(email, {
        requireDoubleOptIn: config.newsletter.requireDoubleOptIn,
        source: "cli",
      });
      log.info(created ? "subscriber.created" : "subscriber.exists", {
        email: subscriber.email,
        status: subscriber.status,
      });
      break;
    }
    case "confirm": {
      const store = new SubscriberStore(config.absData);
      const rec = store.confirm(rest[0]);
      if (!rec) return fail("no subscriber with that token");
      log.info("subscriber.confirmed", { email: rec.email, status: rec.status });
      break;
    }
    case "unsubscribe": {
      const store = new SubscriberStore(config.absData);
      const rec = store.unsubscribe(rest[0]);
      if (!rec) return fail("no subscriber with that token");
      log.info("subscriber.unsubscribed", { email: rec.email });
      break;
    }
    case "subscribers": {
      const store = new SubscriberStore(config.absData);
      process.stdout.write(JSON.stringify(store.stats(), null, 2) + "\n");
      break;
    }
    case "status": {
      const posts = loadPosts(config.absContent, config.site);
      const store = new SubscriberStore(config.absData);
      const state = new DistributionState(config.absData);
      process.stdout.write(
        JSON.stringify(
          {
            site: config.site.title,
            adapter: config.newsletter.adapter,
            publishedPosts: posts.length,
            latestPost: posts[0] ? { slug: posts[0].slug, date: posts[0].date.toISOString() } : null,
            subscribers: store.stats(),
            distributed: Object.keys(state.data.sent).length,
            lastRun: state.data.lastRun,
          },
          null,
          2
        ) + "\n"
      );
      break;
    }
    case "watch": {
      startWatcher(config);
      break;
    }
    default:
      fail(
        "commands: build-feeds | distribute [--dry-run|--force] | subscribe <email> | " +
          "confirm <token> | unsubscribe <token> | subscribers | status | watch"
      );
  }
}

function fail(msg) {
  log.error(msg);
  process.exitCode = 1;
}

main().catch((err) => {
  log.error("cli.error", { message: err.message });
  process.exitCode = 1;
});
