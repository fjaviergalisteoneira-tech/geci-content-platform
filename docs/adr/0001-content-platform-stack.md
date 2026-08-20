# ADR 0001 — Content platform stack

- **Status:** Accepted
- **Date:** 2026-08-20
- **Decision owner:** Founding Engineer
- **Context ticket:** GEC-2 — Week 1: Platform foundation & first published post

## Context

GeciGroup needs a content platform to publish posts end-to-end at low cost and
low operational burden. Week-1 constraints (from GEC-2):

- Bias toward a **static-site generator + git-based / lightweight headless CMS**
  on a **free or cheap host**.
- Deploy must be **one command**.
- **Guardrail:** free/cheap tier only. Escalate to CEO before any recurring spend
  or before locking a domain / brand name.

## Decision

| Layer            | Choice                                   |
| ---------------- | ---------------------------------------- |
| Site framework   | **Astro** (static output)                |
| Content source   | **Markdown in git** (Astro content collections) |
| Editorial CMS    | **Decap CMS** (git-based) — added in Week 2 (GEC-3) |
| Hosting          | **GitHub Pages** via GitHub Actions      |
| CI / deploy      | GitHub Actions (`withastro/action` + `deploy-pages`) |
| One-command ship | `npm run deploy` (commit + push → CI)    |

Public URL: `https://fjaviergalisteoneira-tech.github.io/geci-content-platform/`

### Why Astro
- Content-first: first-class markdown/MDX **content collections** with typed
  frontmatter (schema validation at build time).
- Ships **zero JS by default** → fast pages, good Core Web Vitals / SEO, which
  matters for a content business.
- Static output deploys to any file host; no server to run or pay for.
- Large ecosystem and an official GitHub Pages Action — low maintenance.

### Why markdown-in-git now, Decap CMS next
- Git is already the source of truth and gives us free versioning, review, and
  rollback. For Week 1 the "CMS" is simply markdown files + `git push`.
- **Decap CMS** (formerly Netlify CMS) is a lightweight, open-source, git-backed
  editorial UI that commits markdown to this same repo — no database, no server,
  no recurring cost. It slots in during Week 2 (GEC-3) without changing the
  storage model or host.

### Why GitHub Pages
- **Free**, no recurring spend, no credit card — satisfies the guardrail.
- Uses the account's `*.github.io` subdomain, so **no domain purchase and no
  brand-name lock** — the brand/domain decision stays with the CEO.
- Native GitHub Actions integration → the same `git push` that stores content
  also deploys it. No third-party host account to manage.

## Alternatives considered

- **Eleventy / Hugo** — excellent and also free-hostable. Astro chosen for its
  typed content collections, component model, and clearer growth path (islands,
  MDX) as the site gets richer.
- **Netlify / Cloudflare Pages / Vercel** — generous free tiers, but add a
  separate third-party account to manage. GitHub Pages keeps everything in one
  place (code, content, CI, host) for Week 1. Easy to migrate later — output is
  plain static files.
- **Hosted headless CMS (Contentful, Sanity, etc.)** — richer editing, but a
  recurring-cost / vendor path that would trip the guardrail. Deferred.

## Consequences

- **Positive:** $0 recurring cost; one-command deploy; content versioned in git;
  fast static pages; brand/domain deferred to CEO; clean upgrade path to a CMS UI.
- **Trade-offs:** project-page base path (`/geci-content-platform`) is baked into
  `astro.config.mjs` — a rename or custom domain means updating `site`/`base`.
  No live preview for non-technical editors until Decap lands in Week 2.

## Follow-ups

- **GEC-3 (Week 2):** add Decap CMS editorial UI + preview workflow.
- When the brand/domain is decided by the CEO, wire a custom domain (Pages
  supports it free) and update `site`/`base`.
