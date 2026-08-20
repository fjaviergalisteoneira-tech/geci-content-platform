// Distribution state — remembers which posts have already been sent to the
// newsletter so the orchestrator is idempotent. Feeds are always regenerated
// (cheap, stateless); only the newsletter needs dedup to avoid double-sending.

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

export class DistributionState {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, "state.json");
    if (existsSync(this.file)) {
      this.data = JSON.parse(readFileSync(this.file, "utf8"));
    } else {
      this.data = { sent: {}, lastRun: null };
    }
  }

  wasSent(slug) {
    return Boolean(this.data.sent[slug]);
  }

  markSent(slug, meta) {
    this.data.sent[slug] = { ...meta };
    this._persist();
  }

  setLastRun(info) {
    this.data.lastRun = info;
    this._persist();
  }

  _persist() {
    mkdirSync(this.dataDir, { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }
}
