// Connection settings for outgoing mail. A plain module so BOTH the app (lib/mail.ts) and the
// `npm run mail:test` diagnostic use exactly the same options: what the test proves is what runs.

/** @param {string} url @param {Record<string, string | undefined>} env */
export function smtpOptions(url, env = process.env) {
  const prod = env.NODE_ENV === "production";
  const scheme = new URL(url).protocol; // smtps: implicit TLS; smtp: plain, upgraded with STARTTLS when offered
  return {
    pool: true, // reuse connections: a digest run sends many messages
    maxConnections: 3,
    maxMessages: 100,
    // a hung or black-holed server must fail fast instead of stalling the worker
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    // In production never send credentials or mail in the clear: insist on STARTTLS unless explicitly allowed.
    // Certificates are always verified (nodemailer's default); there is deliberately no "ignore TLS errors" switch.
    requireTLS: prod && scheme === "smtp:" && env.SMTP_ALLOW_PLAINTEXT !== "1",
  };
}
