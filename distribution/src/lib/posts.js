// Reads published posts from content/posts/*.md.
//
// Each file has a YAML-ish frontmatter block delimited by `---` lines followed
// by Markdown body. We intentionally parse a small, well-defined subset of YAML
// (scalars + inline `[a, b]` lists) instead of taking a dependency, because the
// frontmatter schema here is fixed and small.
//
// Supported frontmatter keys:
//   title    (string, required)
//   date     (ISO date or YYYY-MM-DD, required)
//   slug     (string, optional — defaults to filename without date prefix)
//   excerpt  (string, optional — defaults to first paragraph)
//   tags     (inline list, optional)
//   draft    (bool, optional — draft posts are never distributed)
//   author   (string, optional)

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export class PostError extends Error {}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function parseScalar(value) {
  const v = value.trim();
  if (v === "") return "";
  if (v === "true") return true;
  if (v === "false") return false;
  // Inline list: [a, b, c]
  if (v.startsWith("[") && v.endsWith("]")) {
    const inner = v.slice(1, -1).trim();
    if (inner === "") return [];
    return inner.split(",").map((s) => stripQuotes(s.trim())).filter(Boolean);
  }
  return stripQuotes(v);
}

function stripQuotes(s) {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

export function parseFrontmatter(raw) {
  const m = FRONTMATTER_RE.exec(raw);
  if (!m) throw new PostError("missing or malformed frontmatter block");
  const [, fmBlock, body] = m;
  const meta = {};
  for (const rawLine of fmBlock.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx === -1) throw new PostError(`bad frontmatter line: ${line}`);
    const key = line.slice(0, idx).trim();
    meta[key] = parseScalar(line.slice(idx + 1));
  }
  return { meta, body: body.trim() };
}

// A tiny, safe Markdown-to-HTML pass sufficient for email + feed content:
// paragraphs, headings, bold/italic/code inline, links, and unordered lists.
// All text is HTML-escaped first, so no raw HTML injection from post bodies.
export function renderMarkdown(md) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s) =>
    esc(s)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => `<a href="${href}">${t}</a>`)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");

  const blocks = md.split(/\r?\n\r?\n+/);
  const out = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    if (/^#{1,6}\s/.test(lines[0]) && lines.length === 1) {
      const level = lines[0].match(/^#+/)[0].length;
      out.push(`<h${level}>${inline(lines[0].replace(/^#+\s/, ""))}</h${level}>`);
    } else if (lines.every((l) => /^[-*]\s/.test(l))) {
      const items = lines.map((l) => `<li>${inline(l.replace(/^[-*]\s/, ""))}</li>`).join("");
      out.push(`<ul>${items}</ul>`);
    } else {
      out.push(`<p>${inline(block.replace(/\r?\n/g, " "))}</p>`);
    }
  }
  return out.join("\n");
}

function firstParagraph(md) {
  const block = md.split(/\r?\n\r?\n+/).find((b) => b.trim() && !/^#{1,6}\s/.test(b.trim()));
  if (!block) return "";
  return block.replace(/\r?\n/g, " ").replace(/[*`_#\[\]]/g, "").trim();
}

export function toPost(filename, raw, site) {
  const { meta, body } = parseFrontmatter(raw);
  if (!meta.title) throw new PostError(`${filename}: missing title`);
  if (!meta.date) throw new PostError(`${filename}: missing date`);
  const date = new Date(meta.date);
  if (Number.isNaN(date.getTime())) throw new PostError(`${filename}: invalid date "${meta.date}"`);

  const base = path.basename(filename, ".md");
  const slug = meta.slug || base.replace(/^\d{4}-\d{2}-\d{2}-/, "");
  const excerpt = meta.excerpt || firstParagraph(body).slice(0, 280);

  return {
    slug,
    title: meta.title,
    date,
    tags: Array.isArray(meta.tags) ? meta.tags : meta.tags ? [meta.tags] : [],
    author: meta.author || site.author,
    draft: meta.draft === true,
    excerpt,
    body,
    html: renderMarkdown(body),
    url: `${site.url}/posts/${slug}`,
    sourceFile: filename,
  };
}

// Returns published (non-draft) posts, newest first.
export function loadPosts(contentDir, site) {
  let files;
  try {
    files = readdirSync(contentDir).filter((f) => f.endsWith(".md"));
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const posts = [];
  for (const f of files) {
    const raw = readFileSync(path.join(contentDir, f), "utf8");
    const post = toPost(f, raw, site);
    if (!post.draft) posts.push(post);
  }
  posts.sort((a, b) => b.date - a.date);
  return posts;
}
