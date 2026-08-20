# GeciGroup content platform

A deliberately boring, low-cost publishing stack: **Astro** static site, content
versioned in **git**, hosted free on **GitHub Pages**.

- **Live site:** https://fjaviergalisteoneira-tech.github.io/geci-content-platform/
- **Stack rationale:** [`docs/adr/0001-content-platform-stack.md`](docs/adr/0001-content-platform-stack.md)

## Publish a post (the pipeline)

1. Add a markdown file to `src/content/blog/` with frontmatter:
   ```markdown
   ---
   title: "Your title"
   description: "One-line summary."
   pubDate: 2026-08-20
   draft: false
   ---
   Your content…
   ```
2. Ship it with **one command**:
   ```bash
   npm run deploy
   ```
   This commits, pushes to `main`, and triggers GitHub Actions, which builds the
   site and publishes it to GitHub Pages. Set `draft: true` to keep a post out of
   the build.

## Local development

```bash
npm install     # first time
npm run dev      # local preview at http://localhost:4321/geci-content-platform
npm run build    # production build into dist/
npm run preview  # serve the production build locally
```

## How deployment works

- Every push to `main` runs `.github/workflows/deploy.yml`.
- The workflow builds with `withastro/action` and publishes via
  `actions/deploy-pages` — no servers, no recurring cost.
- Pages source is set to **GitHub Actions** (repo → Settings → Pages).

## Structure

```
src/
  content/blog/       # posts (markdown) — the publish surface
  content.config.ts   # blog collection schema (typed frontmatter)
  layouts/            # shared page shell
  pages/              # index (post list) + blog/[...slug] (post page)
public/               # static assets (favicon, etc.)
docs/adr/             # architecture decision records
scripts/deploy.mjs    # `npm run deploy`
.github/workflows/    # CI: build + deploy to Pages
```

## Notes

- The `*.github.io` URL and repo name are provisional — the brand/domain is a
  CEO decision (see ADR). Changing them means updating `site`/`base` in
  `astro.config.mjs`.
- Next: a git-based editorial CMS (Decap) for non-technical publishing — Week 2 (GEC-3).
