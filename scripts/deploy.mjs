#!/usr/bin/env node
// One-command deploy: stage everything, commit (if there are changes), and push
// to `main`. The push triggers the GitHub Actions workflow which builds the
// Astro site and publishes it to GitHub Pages. Cross-platform (Node, no bash).
//
// Usage:  npm run deploy  [-- "optional commit message"]
import { execSync } from 'node:child_process';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const capture = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

const msg = process.argv.slice(2).join(' ') || `content: publish (${new Date().toISOString()})`;

try {
  run('git add -A');

  const staged = capture('git status --porcelain');
  if (staged) {
    run(`git commit -m ${JSON.stringify(msg)}`);
  } else {
    console.log('No content changes to commit — pushing current HEAD.');
  }

  const branch = capture('git rev-parse --abbrev-ref HEAD');
  run(`git push origin ${branch}`);

  console.log('\n✓ Pushed. GitHub Actions is now building and deploying the site.');
  console.log('  Watch: gh run watch   |   Live: check the Pages URL in the repo settings.');
} catch (err) {
  console.error('\n✗ Deploy failed:', err.message);
  process.exit(1);
}
