// Syndication: generates an RSS 2.0 feed and a JSON Feed 1.1 document from the
// published posts. This is the distribution channel that is fully automated
// end-to-end (no external credentials required) and satisfies the DoD.

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// RFC-822 date without locale dependency (feeds require this format).
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function rfc822(date) {
  const p = (n) => String(n).padStart(2, "0");
  return (
    `${DOW[date.getUTCDay()]}, ${p(date.getUTCDate())} ${MON[date.getUTCMonth()]} ` +
    `${date.getUTCFullYear()} ${p(date.getUTCHours())}:${p(date.getUTCMinutes())}:${p(date.getUTCSeconds())} GMT`
  );
}

export function buildRss(posts, site, feeds, buildDate) {
  const items = posts.slice(0, feeds.maxItems).map((post) => {
    const cats = post.tags.map((t) => `      <category>${xmlEscape(t)}</category>`).join("\n");
    return `    <item>
      <title>${xmlEscape(post.title)}</title>
      <link>${xmlEscape(post.url)}</link>
      <guid isPermaLink="true">${xmlEscape(post.url)}</guid>
      <pubDate>${rfc822(post.date)}</pubDate>
      <description>${xmlEscape(post.excerpt)}</description>
      <content:encoded><![CDATA[${post.html}]]></content:encoded>
${cats}${cats ? "\n" : ""}    </item>`;
  });

  const self = `${site.url}/${feeds.rssPath}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEscape(site.title)}</title>
    <link>${xmlEscape(site.url)}</link>
    <atom:link href="${xmlEscape(self)}" rel="self" type="application/rss+xml" />
    <description>${xmlEscape(site.description)}</description>
    <language>${xmlEscape(site.language)}</language>
    <lastBuildDate>${rfc822(buildDate)}</lastBuildDate>
    <generator>gec-distribution</generator>
${items.join("\n")}
  </channel>
</rss>
`;
}

export function buildJsonFeed(posts, site, feeds) {
  return JSON.stringify(
    {
      version: "https://jsonfeed.org/version/1.1",
      title: site.title,
      home_page_url: site.url,
      feed_url: `${site.url}/${feeds.jsonPath}`,
      description: site.description,
      language: site.language,
      authors: [{ name: site.author }],
      items: posts.slice(0, feeds.maxItems).map((post) => ({
        id: post.url,
        url: post.url,
        title: post.title,
        summary: post.excerpt,
        content_html: post.html,
        date_published: post.date.toISOString(),
        tags: post.tags,
        authors: [{ name: post.author }],
      })),
    },
    null,
    2
  );
}
