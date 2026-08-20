// Renders a published post into a newsletter email (HTML + plain text) and
// sends it to every confirmed subscriber through the configured adapter.
// Each recipient gets a personal unsubscribe link (CAN-SPAM / list hygiene).

function textVersion(post, site, unsubUrl) {
  return [
    post.title,
    "",
    post.excerpt,
    "",
    `Read it online: ${post.url}`,
    "",
    "—",
    `${site.title}`,
    `Unsubscribe: ${unsubUrl}`,
  ].join("\n");
}

function htmlVersion(post, site, unsubUrl) {
  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#f4f4f5;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
        <tr><td style="padding:28px 32px 8px 32px;">
          <div style="font-size:13px;color:#71717a;text-transform:uppercase;letter-spacing:.05em;">${site.title}</div>
          <h1 style="margin:8px 0 4px 0;font-size:24px;line-height:1.25;color:#18181b;">${post.title}</h1>
          <div style="font-size:13px;color:#a1a1aa;">${post.date.toISOString().slice(0, 10)}${post.author ? " · " + post.author : ""}</div>
        </td></tr>
        <tr><td style="padding:8px 32px 24px 32px;font-size:16px;line-height:1.6;color:#27272a;">
          ${post.html}
        </td></tr>
        <tr><td style="padding:0 32px 28px 32px;">
          <a href="${post.url}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:14px;">Read online</a>
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #e4e4e7;font-size:12px;color:#a1a1aa;">
          You are receiving this because you subscribed to ${site.title}.<br>
          <a href="${unsubUrl}" style="color:#71717a;">Unsubscribe</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function buildMessage(post, subscriber, config) {
  const { site, newsletter } = config;
  const unsubUrl = `${site.url}/unsubscribe?token=${subscriber.token}`;
  const subject = `${newsletter.subjectPrefix || ""}${post.title}`.trim();
  return {
    to: subscriber.email,
    from: `${newsletter.fromName} <${newsletter.fromEmail}>`,
    replyTo: newsletter.replyTo,
    subject,
    text: textVersion(post, site, unsubUrl),
    html: htmlVersion(post, site, unsubUrl),
  };
}

// Sends `post` to all active subscribers. Returns a per-recipient result set.
// `stamp` makes file-adapter artifact names deterministic per send batch.
export async function sendPost(post, subscribers, adapter, config, stamp) {
  const results = [];
  for (const sub of subscribers) {
    const msg = buildMessage(post, sub, config);
    msg._stamp = `${stamp}__${post.slug}`;
    try {
      const res = await adapter.send(msg);
      results.push({ email: sub.email, ok: true, ...res });
    } catch (err) {
      results.push({ email: sub.email, ok: false, error: err.message });
    }
  }
  return results;
}
