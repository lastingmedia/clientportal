// Structured logging: one JSON object per line in production (what log shippers and `docker logs` want),
// readable text in development. Secrets are redacted by key name, and Errors are flattened.
const SECRET_KEY = /pass|secret|token|authorization|cookie|smtp_url|api[_-]?key|credential/i;

function flatten(v: unknown, depth = 0): unknown {
  if (v instanceof Error) return { name: v.name, message: v.message, stack: v.stack?.split("\n").slice(0, 4).join("\n") };
  if (v && typeof v === "object" && depth < 3) {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEY.test(k) ? "[redacted]" : flatten(x, depth + 1)]));
  }
  return v;
}

function emit(level: "info" | "warn" | "error", msg: string, rest: unknown[]) {
  const fields: Record<string, unknown> = {};
  const extra: unknown[] = [];
  for (const r of rest) {
    if (r instanceof Error) fields.err = flatten(r);
    else if (r && typeof r === "object") Object.assign(fields, flatten(r));
    else if (r !== undefined) extra.push(r);
  }
  if (extra.length) fields.detail = extra.join(" ");
  const out = level === "info" ? console.log : console.error;
  if (process.env.NODE_ENV === "production") out(JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields }));
  else out(`[${level}] ${msg}`, Object.keys(fields).length ? fields : "");
}

export const log = {
  info: (msg: string, ...rest: unknown[]) => emit("info", msg, rest),
  warn: (msg: string, ...rest: unknown[]) => emit("warn", msg, rest),
  error: (msg: string, ...rest: unknown[]) => emit("error", msg, rest),
};
