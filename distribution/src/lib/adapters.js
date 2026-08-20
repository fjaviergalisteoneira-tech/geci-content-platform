// Pluggable email delivery adapters. The pipeline depends only on the
// `send(message)` contract, so switching from local dev to a real provider is a
// config/env change, never a code change.
//
//   file    -> writes each message as an .eml file under data/outbox/ (default;
//              fully offline, produces inspectable artifacts)
//   console -> prints a summary to stdout (dry runs / CI)
//   smtp    -> speaks minimal SMTP over a TLS socket using Node stdlib only.
//              Guarded: throws with a clear message if SMTP_* env is missing.
//
// message = { to, from, replyTo, subject, text, html }

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { log } from "./logger.js";

function mimeMessage(msg) {
  const boundary = "gecdist_" + Buffer.from(msg.to + msg.subject).toString("hex").slice(0, 16);
  const headers = [
    `From: ${msg.from}`,
    `To: ${msg.to}`,
    msg.replyTo ? `Reply-To: ${msg.replyTo}` : null,
    `Subject: ${msg.subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].filter(Boolean);
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    "",
    msg.text,
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    "",
    msg.html,
    `--${boundary}--`,
    "",
  ];
  return headers.join("\r\n") + "\r\n\r\n" + body.join("\r\n");
}

class FileAdapter {
  constructor(dataDir) {
    this.outbox = path.join(dataDir, "outbox");
  }
  async send(msg) {
    mkdirSync(this.outbox, { recursive: true });
    const safe = msg.to.replace(/[^a-z0-9._-]/gi, "_");
    // Callers pass a per-run stamp via msg._stamp so filenames stay unique and
    // deterministic without relying on wall-clock inside the adapter.
    const name = `${msg._stamp || "msg"}__${safe}.eml`;
    writeFileSync(path.join(this.outbox, name), mimeMessage(msg));
    return { ok: true, id: name, adapter: "file" };
  }
}

class ConsoleAdapter {
  async send(msg) {
    log.info("newsletter.send", { adapter: "console", to: msg.to, subject: msg.subject });
    return { ok: true, id: `console:${msg.to}`, adapter: "console" };
  }
}

// Minimal SMTP client (AUTH LOGIN over implicit TLS, e.g. port 465). Intended
// for transactional providers (Postmark/SES/SendGrid SMTP). For higher volume,
// swap in the provider's HTTP API behind this same `send` contract.
class SmtpAdapter {
  constructor() {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
      throw new Error(
        "smtp adapter selected but SMTP_HOST/SMTP_USER/SMTP_PASS are not set"
      );
    }
    this.opts = { host: SMTP_HOST, port: Number(SMTP_PORT || 465), user: SMTP_USER, pass: SMTP_PASS };
  }
  async send(msg) {
    const data = mimeMessage(msg);
    await smtpExchange(this.opts, msg.from, msg.to, data);
    return { ok: true, id: `smtp:${msg.to}`, adapter: "smtp" };
  }
}

function smtpExchange(opts, from, to, data) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: opts.host, port: opts.port, servername: opts.host });
    const steps = [
      { expect: "220" },
      { send: `EHLO gec-distribution`, expect: "250" },
      { send: "AUTH LOGIN", expect: "334" },
      { send: Buffer.from(opts.user).toString("base64"), expect: "334" },
      { send: Buffer.from(opts.pass).toString("base64"), expect: "235" },
      { send: `MAIL FROM:<${extractAddr(from)}>`, expect: "250" },
      { send: `RCPT TO:<${extractAddr(to)}>`, expect: "250" },
      { send: "DATA", expect: "354" },
      { send: data.replace(/\r?\n\./g, "\r\n..") + "\r\n.", expect: "250" },
      { send: "QUIT", expect: "221" },
    ];
    let i = 0;
    let buf = "";
    const fail = (m) => { socket.destroy(); reject(new Error(m)); };
    socket.setEncoding("utf8");
    socket.on("error", (e) => fail(`smtp socket error: ${e.message}`));
    socket.on("data", (chunk) => {
      buf += chunk;
      if (!/\r?\n$/.test(buf)) return;
      const code = buf.trim().slice(0, 3);
      const step = steps[i];
      if (code !== step.expect) return fail(`smtp expected ${step.expect} got ${buf.trim()}`);
      buf = "";
      i++;
      if (i >= steps.length) return resolve();
      if (steps[i].send !== undefined) socket.write(steps[i].send + "\r\n");
    });
  });
}

function extractAddr(s) {
  const m = /<([^>]+)>/.exec(s);
  return m ? m[1] : s.trim();
}

export function makeAdapter(name, dataDir) {
  switch (name) {
    case "file":
      return new FileAdapter(dataDir);
    case "console":
      return new ConsoleAdapter();
    case "smtp":
      return new SmtpAdapter();
    default:
      throw new Error(`unknown newsletter adapter: ${name}`);
  }
}
