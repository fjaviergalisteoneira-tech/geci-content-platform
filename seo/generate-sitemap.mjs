#!/usr/bin/env node
/**
 * Build sitemap.xml + robots.txt from site.config.json and seo/content-manifest.json.
 *
 * Usage:  node seo/generate-sitemap.mjs
 * Output: seo/sitemap.xml, seo/robots.txt  (copy/serve these from the site root)
 *
 * Deterministic: no network, no dependencies. Wire it into the Week-2 publish
 * pipeline so every publish regenerates the sitemap and pings Search Console.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const cfg = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const manifest = JSON.parse(readFileSync(join(here, "content-manifest.json"), "utf8"));

const base = cfg.siteUrl.replace(/\/$/, "");
const entries = [...(manifest.pages || []), ...(manifest.posts || [])];

const xmlEscape = (s) =>
  String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));

const urls = entries
  .map((e) => {
    const loc = base + e.path;
    const parts = [`    <loc>${xmlEscape(loc)}</loc>`];
    if (e.lastmod) parts.push(`    <lastmod>${xmlEscape(e.lastmod)}</lastmod>`);
    if (e.changefreq) parts.push(`    <changefreq>${xmlEscape(e.changefreq)}</changefreq>`);
    if (e.priority != null) parts.push(`    <priority>${e.priority.toFixed(1)}</priority>`);
    return `  <url>\n${parts.join("\n")}\n  </url>`;
  })
  .join("\n");

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

const robots = `# robots.txt for ${base}
User-agent: *
Allow: /

# Keep low-value / duplicate surfaces out of the index
Disallow: /api/
Disallow: /*?*utm_
Disallow: /search

Sitemap: ${base}${cfg.searchConsole.sitemapUrl}
`;

writeFileSync(join(here, "sitemap.xml"), sitemap);
writeFileSync(join(here, "robots.txt"), robots);
console.log(`Wrote sitemap.xml (${entries.length} urls) and robots.txt for ${base}`);
