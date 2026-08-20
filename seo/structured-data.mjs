/**
 * structured-data.mjs — JSON-LD builders (schema.org) for rich results.
 *
 *   import { websiteJsonLd, organizationJsonLd, articleJsonLd, breadcrumbJsonLd, renderJsonLd }
 *     from "./seo/structured-data.mjs";
 *
 * Emit websiteJsonLd + organizationJsonLd on every page (site-wide identity),
 * and articleJsonLd + breadcrumbJsonLd on post pages.
 */

const abs = (base, path) => (/^https?:\/\//.test(path) ? path : base.replace(/\/$/, "") + path);

export function organizationJsonLd(cfg) {
  const base = cfg.siteUrl.replace(/\/$/, "");
  const sameAs = [cfg.social.twitterUrl, cfg.social.linkedin].filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: cfg.brand.name,
    legalName: cfg.brand.legalName,
    url: base,
    logo: abs(base, cfg.brand.logoPath),
    description: cfg.brand.tagline,
    sameAs,
  };
}

export function websiteJsonLd(cfg) {
  const base = cfg.siteUrl.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: cfg.brand.name,
    url: base,
    description: cfg.brand.tagline,
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${base}/search?q={query}` },
      "query-input": "required name=query",
    },
  };
}

export function articleJsonLd(cfg, post) {
  const base = cfg.siteUrl.replace(/\/$/, "");
  const url = abs(base, post.path);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    image: [abs(base, post.image || cfg.brand.defaultShareImage)],
    datePublished: post.datePublished,
    dateModified: post.dateModified || post.datePublished,
    author: { "@type": "Organization", name: post.author || cfg.brand.name },
    publisher: {
      "@type": "Organization",
      name: cfg.brand.name,
      logo: { "@type": "ImageObject", url: abs(base, cfg.brand.logoPath) },
    },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    keywords: (post.tags || []).join(", "),
  };
}

/** crumbs: [{ name, path }] ordered root -> current */
export function breadcrumbJsonLd(cfg, crumbs) {
  const base = cfg.siteUrl.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: abs(base, c.path),
    })),
  };
}

export function renderJsonLd(...objects) {
  return objects
    .map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`)
    .join("\n");
}
