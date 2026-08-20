# Google Search Console — verification & indexing runbook

This is the operator runbook to satisfy the GEC-4 DoD clause *"Search Console verified; crawl/index issues fixed."* Every code artifact it depends on already exists in this repo; the only steps that cannot be automated from this sandbox are the ones that require the **live production domain** and a Google account that owns it.

## Prerequisites (external, owner = domain/GSC owner — see final comment)
1. Production domain is live and serving the content site (depends on Week 1–2 deploy).
2. Access to a Google account that will own the Search Console property.

## Step 1 — Create the property & verify
Recommended method: **HTML meta tag** (no DNS access needed, survives redeploys).

1. In [Search Console](https://search.google.com/search-console) → *Add property* → **URL prefix** → enter `https://www.example-content.co` (swap for the real domain in `site.config.json`).
2. Choose the **HTML tag** verification method and copy the `content="…"` token.
3. Paste that token into `site.config.json` → `searchConsole.verificationToken`.
4. Redeploy. `seo/metadata.mjs` emits `<meta name="google-site-verification" content="…">` on every page automatically once the token is set (verified: the tag is omitted while the token is blank, so no broken tag ships before setup).
5. Click **Verify** in Search Console.

> Alternative for whole-domain coverage: **Domain property** via a DNS TXT record. Use this if you also want `http`, `m.`, and other subdomains covered in one property.

## Step 2 — Submit the sitemap
1. `node seo/generate-sitemap.mjs` writes `seo/sitemap.xml` + `seo/robots.txt`. Serve them from the site root (`/sitemap.xml`, `/robots.txt`).
2. In Search Console → *Sitemaps* → submit `sitemap.xml`.
3. `robots.txt` already advertises the sitemap (`Sitemap:` line), so other crawlers discover it too.

## Step 3 — Fix crawl/index issues (recurring)
Work the **Pages** (index coverage) and **Enhancements** reports:

| Symptom in GSC | Likely cause | Fix in this repo |
| --- | --- | --- |
| "Discovered – currently not indexed" | thin/new content, weak internal links | ensure post is in `content-manifest.json`; add internal links from `/archive` |
| "Duplicate, Google chose different canonical" | missing/incorrect canonical | canonical is emitted by `metadata.mjs`; confirm one canonical per URL |
| "Blocked by robots.txt" | over-broad Disallow | review `Disallow:` rules in `generate-sitemap.mjs` |
| "Excluded by 'noindex'" | stray noindex tag | search templates for `noindex`; only utility pages should carry it |
| Structured-data errors | malformed JSON-LD | re-run `node seo/render-head.mjs` and paste into the [Rich Results Test](https://search.google.com/test/rich-results) |

## Step 4 — Ongoing hygiene (wire into the publish pipeline)
- Regenerate + resubmit the sitemap on every publish (`generate-sitemap.mjs` in the Week-2 pipeline).
- Ping Google after a publish: `GET https://www.google.com/ping?sitemap=<absolute-sitemap-url>` (best-effort; GSC submission is the source of truth).
- Watch Core Web Vitals in GSC against the budget in `performance/budget.json`.

## Verification status from this sandbox
- ✅ Verification tag wiring, sitemap generator, robots.txt, and structured data are **implemented and runnable** (`node seo/generate-sitemap.mjs`, `node seo/render-head.mjs`).
- ⛔ Actually creating/verifying the GSC property and confirming index coverage **requires the live domain + a Google account** and cannot be executed from this environment. Those steps are the runbook above and are owned by the domain/GSC owner.
