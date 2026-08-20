#!/usr/bin/env node
/**
 * Demo/verification harness: renders the full <head> + JSON-LD for the home
 * page and for a sample post, proving the metadata + structured-data modules
 * produce valid output against the seeded manifest.
 *
 * Usage: node seo/render-head.mjs [/path]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildMeta, renderHead } from "./metadata.mjs";
import { websiteJsonLd, organizationJsonLd, articleJsonLd, breadcrumbJsonLd, renderJsonLd } from "./structured-data.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const cfg = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const manifest = JSON.parse(readFileSync(join(here, "content-manifest.json"), "utf8"));

const wanted = process.argv[2] || "/p/the-first-1000-subscribers";
const all = [...manifest.pages, ...manifest.posts];
const page = all.find((p) => p.path === wanted) || all[0];

const meta = renderHead(buildMeta(cfg, page));
const ld = [organizationJsonLd(cfg), websiteJsonLd(cfg)];
if (page.type === "article") {
  ld.push(articleJsonLd(cfg, page));
  ld.push(breadcrumbJsonLd(cfg, [
    { name: "Home", path: "/" },
    { name: "Archive", path: "/archive" },
    { name: page.title, path: page.path },
  ]));
}

console.log(`<!-- <head> for ${page.path} -->`);
console.log(meta);
console.log(renderJsonLd(...ld));
