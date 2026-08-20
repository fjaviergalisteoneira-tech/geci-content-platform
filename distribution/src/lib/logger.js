// Minimal structured logger. Emits single-line JSON when DIST_LOG_JSON=1,
// otherwise human-friendly text. No external dependencies.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.DIST_LOG_LEVEL] ?? LEVELS.info;
const asJson = process.env.DIST_LOG_JSON === "1";

function emit(level, msg, fields) {
  if (LEVELS[level] < threshold) return;
  if (asJson) {
    const line = { level, msg, ...(fields || {}) };
    process.stdout.write(JSON.stringify(line) + "\n");
    return;
  }
  const tag = { debug: "·", info: "•", warn: "!", error: "✗" }[level];
  let out = `${tag} ${msg}`;
  if (fields && Object.keys(fields).length) {
    const pairs = Object.entries(fields)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(" ");
    out += `  ${pairs}`;
  }
  const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
  stream.write(out + "\n");
}

export const log = {
  debug: (msg, fields) => emit("debug", msg, fields),
  info: (msg, fields) => emit("info", msg, fields),
  warn: (msg, fields) => emit("warn", msg, fields),
  error: (msg, fields) => emit("error", msg, fields),
};
