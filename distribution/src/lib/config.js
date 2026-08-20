// Loads config.json from the project root and resolves absolute paths.
// Environment variables override selected fields so the same code runs in
// dev (file adapter) and production (SMTP adapter) without edits.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..", "..");

let cached = null;

export function loadConfig() {
  if (cached) return cached;
  const raw = JSON.parse(readFileSync(path.join(ROOT, "config.json"), "utf8"));

  // Environment overrides (production wiring without touching config.json).
  if (process.env.SITE_URL) raw.site.url = process.env.SITE_URL;
  if (process.env.NEWSLETTER_ADAPTER) raw.newsletter.adapter = process.env.NEWSLETTER_ADAPTER;
  if (process.env.NEWSLETTER_FROM_EMAIL) raw.newsletter.fromEmail = process.env.NEWSLETTER_FROM_EMAIL;

  raw.site.url = raw.site.url.replace(/\/+$/, ""); // normalize trailing slash

  const abs = {
    ...raw,
    root: ROOT,
    absContent: path.join(ROOT, raw.paths.content),
    absPublic: path.join(ROOT, raw.paths.public),
    absData: path.join(ROOT, raw.paths.data),
  };
  cached = abs;
  return abs;
}

// Test/reset hook.
export function _resetConfigCache() {
  cached = null;
}
