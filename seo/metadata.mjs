/**
 * metadata.mjs — build the <head> meta tags for a page.
 *
 * Framework-agnostic: returns an array of tag objects and a renderHead() helper
 * that serializes them to an HTML string. Use it from any SSR/SSG layer
 * (Next.js Head, Astro, 11ty, plain templates).
 *
 *   import { buildMeta, renderHead } from "./seo/metadata.mjs";
 *   const tags = buildMeta(cfg, { path:"/p/slug", title:"...", description:"...",
 *                                 type:"article", image:"/assets/x.png" });
 *   const headHtml = renderHead(tags);
 */

const abs = (base, path) => (/^https?:\/\//.test(path) ? path : base.replace(/\/$/, "") + path);

export function buildMeta(cfg, page) {
  const base = cfg.siteUrl.replace(/\/$/, "");
  const url = abs(base, page.path);
  const title = page.path === "/" ? cfg.brand.name : `${page.title} — ${cfg.brand.name}`;
  const description = page.description || cfg.brand.tagline;
  const image = abs(base, page.image || cfg.brand.defaultShareImage);
  const type = page.type === "article" ? "article" : "website";

  const tags = [
    { tag: "title", text: title },
    { name: "description", content: description },
    { rel: "canonical", href: url },

    // Open Graph
    { property: "og:type", content: type },
    { property: "og:site_name", content: cfg.brand.name },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:image", content: image },
    { property: "og:locale", content: cfg.locale },

    // Twitter / X
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:site", content: cfg.social.twitter },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
  ];

  if (type === "article") {
    if (page.datePublished) tags.push({ property: "article:published_time", content: page.datePublished });
    if (page.dateModified) tags.push({ property: "article:modified_time", content: page.dateModified });
    if (page.author) tags.push({ property: "article:author", content: page.author });
    (page.tags || []).forEach((t) => tags.push({ property: "article:tag", content: t }));
  }

  // Search Console HTML meta-tag verification (only emitted once a token is set)
  if (cfg.searchConsole?.verificationToken) {
    tags.push({ name: "google-site-verification", content: cfg.searchConsole.verificationToken });
  }

  return tags;
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));

export function renderHead(tags) {
  return tags
    .map((t) => {
      if (t.tag === "title") return `<title>${esc(t.text)}</title>`;
      if (t.rel) return `<link rel="${t.rel}" href="${esc(t.href)}">`;
      const key = t.property ? "property" : "name";
      const keyVal = t.property || t.name;
      return `<meta ${key}="${esc(keyVal)}" content="${esc(t.content)}">`;
    })
    .join("\n");
}
