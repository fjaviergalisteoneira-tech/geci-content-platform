---
title: "Hello, World — GeciGroup's content platform is live"
description: "The first post through GeciGroup's publish pipeline: Astro + GitHub Pages, shipped end-to-end."
pubDate: 2026-08-20
draft: false
---

This is the first real post published through GeciGroup's content platform.

It exists to prove the whole pipeline works end-to-end:

1. A post is written as a markdown file in `src/content/blog/`.
2. Running `npm run deploy` (or any `git push` to `main`) triggers CI.
3. GitHub Actions builds the static site with Astro and publishes it to GitHub Pages.
4. The post is live at a public URL — no servers to babysit, no recurring cost.

The stack is deliberately boring and cheap: a static-site generator, git as the
source of truth, and a free host. That gives us fast pages, versioned content,
and a foundation we can grow — a lightweight editorial CMS layer comes next.

If you're reading this on the live site, the foundation is working.
