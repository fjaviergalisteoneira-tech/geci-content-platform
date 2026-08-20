// @ts-check
import { defineConfig } from 'astro/config';

// Public site + base path for GitHub Pages project sites.
// If this repo is ever renamed or moved to a custom domain, update these two
// values (and the ADR) — nothing else needs to change.
export default defineConfig({
  site: 'https://fjaviergalisteoneira-tech.github.io',
  base: '/geci-content-platform',
});
