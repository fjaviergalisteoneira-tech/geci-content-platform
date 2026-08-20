// Subscriber store — subscriber capture for the newsletter.
//
// Persistence is a single JSON file with atomic writes (write temp + rename) so
// a crash mid-write cannot corrupt the list. Each subscriber has an opaque token
// used for unsubscribe links and double-opt-in confirmation.
//
// Status lifecycle:
//   pending   -> captured, awaiting confirmation (only when double opt-in is on)
//   confirmed -> will receive newsletters
//   unsubscribed -> retained (for suppression) but never emailed

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

// Deliberately conservative: local part + domain with a dot. Good enough to
// reject obvious junk without pretending to fully validate RFC 5321.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  return typeof email === "string" && email.length <= 254 && EMAIL_RE.test(email);
}

function normalize(email) {
  return email.trim().toLowerCase();
}

export class SubscriberStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, "subscribers.json");
    this.dataDir = dataDir;
    this._load();
  }

  _load() {
    if (existsSync(this.file)) {
      this.records = JSON.parse(readFileSync(this.file, "utf8"));
    } else {
      this.records = [];
    }
    this.index = new Map(this.records.map((r) => [r.email, r]));
  }

  _persist() {
    mkdirSync(this.dataDir, { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.records, null, 2));
    renameSync(tmp, this.file); // atomic on same filesystem
  }

  // Idempotent capture. Re-subscribing an unsubscribed address reactivates it.
  // Returns { subscriber, created }.
  subscribe(rawEmail, { requireDoubleOptIn = false, source = "api", now = new Date() } = {}) {
    if (!isValidEmail(rawEmail)) {
      const err = new Error("invalid email address");
      err.code = "INVALID_EMAIL";
      throw err;
    }
    const email = normalize(rawEmail);
    const existing = this.index.get(email);
    const desiredStatus = requireDoubleOptIn ? "pending" : "confirmed";

    if (existing) {
      if (existing.status === "unsubscribed") {
        existing.status = desiredStatus;
        existing.resubscribedAt = now.toISOString();
        this._persist();
      }
      return { subscriber: existing, created: false };
    }

    const record = {
      email,
      token: randomBytes(24).toString("base64url"),
      status: desiredStatus,
      source,
      createdAt: now.toISOString(),
    };
    this.records.push(record);
    this.index.set(email, record);
    this._persist();
    return { subscriber: record, created: true };
  }

  confirm(token) {
    const rec = this.records.find((r) => r.token === token);
    if (!rec) return null;
    if (rec.status === "pending") {
      rec.status = "confirmed";
      rec.confirmedAt = new Date().toISOString();
      this._persist();
    }
    return rec;
  }

  unsubscribe(token) {
    const rec = this.records.find((r) => r.token === token);
    if (!rec) return null;
    if (rec.status !== "unsubscribed") {
      rec.status = "unsubscribed";
      rec.unsubscribedAt = new Date().toISOString();
      this._persist();
    }
    return rec;
  }

  active() {
    return this.records.filter((r) => r.status === "confirmed");
  }

  stats() {
    const by = { pending: 0, confirmed: 0, unsubscribed: 0 };
    for (const r of this.records) by[r.status] = (by[r.status] || 0) + 1;
    return { total: this.records.length, ...by };
  }
}
