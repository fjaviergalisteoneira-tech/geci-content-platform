// File watcher — the "auto-triggered by new posts" mechanism.
//
// Watches the content directory. When a .md file is added or changed, it
// debounces briefly (editors emit several events per save) and then runs the
// full distribute pipeline. Because the pipeline is idempotent, redundant
// triggers are harmless. For servers without inotify, a periodic cron calling
// `dist distribute` is the documented fallback (see HARDENING.md).

import { watch } from "node:fs";
import { distribute } from "./lib/orchestrator.js";
import { log } from "./lib/logger.js";

export function startWatcher(config, { debounceMs = 750 } = {}) {
  log.info("watch.start", { dir: config.paths.content });
  let timer = null;
  let running = false;
  let pending = false;

  const run = async () => {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      const summary = await distribute(config);
      if (summary.sent.length) log.info("watch.distributed", { sent: summary.sent });
    } catch (err) {
      log.error("watch.distributeFailed", { message: err.message });
    } finally {
      running = false;
      if (pending) {
        pending = false;
        schedule();
      }
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  };

  const watcher = watch(config.absContent, (_event, filename) => {
    if (filename && filename.endsWith(".md")) {
      log.debug("watch.change", { filename });
      schedule();
    }
  });

  process.on("SIGINT", () => {
    watcher.close();
    log.info("watch.stop");
    process.exit(0);
  });

  return watcher;
}
