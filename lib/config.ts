import { normEmail } from "./auth";
import { log } from "./log";

export type Problem = { level: "error" | "warn"; msg: string };

const isUrl = (s: string) => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };

// Everything that must be right before this process serves traffic. Pure (takes the env), so it is testable.
export function checkConfig(env: NodeJS.ProcessEnv = process.env): Problem[] {
  const prod = env.NODE_ENV === "production";
  const out: Problem[] = [];
  const err = (msg: string) => out.push({ level: "error", msg });
  const warn = (msg: string) => out.push({ level: "warn", msg });

  const owners = (env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  if (!owners.length) err("OWNER_EMAILS is empty: nobody could sign in as an owner");
  for (const o of owners) if (!normEmail(o)) err(`OWNER_EMAILS has an invalid address: ${o}`);

  if (!["local", "s3", undefined, ""].includes(env.STORAGE)) err(`STORAGE must be "local" or "s3" (got "${env.STORAGE}")`);
  if (env.STORAGE === "s3") {
    if (!env.S3_BUCKET) err("STORAGE=s3 needs S3_BUCKET");
    if (!env.S3_REGION && !env.AWS_REGION) warn("STORAGE=s3 without S3_REGION: using the SDK default region");
    if (!!env.AWS_ACCESS_KEY_ID !== !!env.AWS_SECRET_ACCESS_KEY) err("AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set together");
  }
  if (env.DIGEST_LEASE_SECONDS && !(Number(env.DIGEST_LEASE_SECONDS) >= 10)) warn("DIGEST_LEASE_SECONDS below 10 is unsafe: a slow run could lose its lease");
  if (env.DIGEST_TICK_SECONDS && !(Number(env.DIGEST_TICK_SECONDS) >= 5)) warn("DIGEST_TICK_SECONDS below 5 is raised to 5");

  if (prod) {
    if (!env.APP_URL) err("APP_URL is required in production (it is used for every emailed link)");
    else if (!isUrl(env.APP_URL)) err(`APP_URL is not a valid http(s) URL: ${env.APP_URL}`);
    else if (!env.APP_URL.startsWith("https://") && env.ALLOW_INSECURE_HTTP !== "1") err("APP_URL must be https:// in production (set ALLOW_INSECURE_HTTP=1 only for a private test)");
    if (!env.SMTP_URL) err("SMTP_URL is required in production: sign-in links are delivered by email");
    if (!env.MAIL_FROM) err("MAIL_FROM is required in production (a deliverable sender address)");
    if (env.DIGEST_WORKER === "off" && !env.CRON_SECRET) err("DIGEST_WORKER=off needs CRON_SECRET and an external scheduler, or digests never send");
    if (env.CRON_SECRET && env.CRON_SECRET.length < 24) warn("CRON_SECRET is short; use at least 24 random characters");
    if (env.TRUST_PROXY !== "1") warn("TRUST_PROXY is not set: per-IP sign-in limiting is disabled (set TRUST_PROXY=1 only behind a proxy that overwrites X-Forwarded-For)");
  }
  return out;
}

// Called once at server start. In production a misconfiguration stops the process instead of
// half-working (for example, "sign in" silently never delivering email).
export function assertConfig() {
  const problems = checkConfig();
  for (const p of problems) log[p.level === "error" ? "error" : "warn"](`config: ${p.msg}`);
  if (problems.some((p) => p.level === "error") && process.env.NODE_ENV === "production") {
    log.error("refusing to start: fix the configuration errors above");
    process.exit(1);
  }
}
