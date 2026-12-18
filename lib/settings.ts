import { db } from "./db";

// Site-wide settings an admin can change in the app. Each falls back to an environment variable, then a default.
export const FREQUENCY_VALUES = ["instant", "15m", "hourly", "daily", "off"] as const;

export function getSetting(key: string): string | null {
  const r = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return r?.value ?? null;
}
export function setSetting(key: string, value: string | null) {
  if (value === null || value === "") db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export const workspaceName = () => getSetting("workspace_name") || process.env.WORKSPACE_NAME || "Lasting Media Client Portal";

// Notification frequency for people who haven't chosen their own.
export const defaultFrequency = (): (typeof FREQUENCY_VALUES)[number] => {
  const v = getSetting("default_frequency");
  return (FREQUENCY_VALUES as readonly string[]).includes(v ?? "") ? (v as (typeof FREQUENCY_VALUES)[number]) : "15m";
};

export const MIN_SESSION_DAYS = 1, MAX_SESSION_DAYS = 90, DEFAULT_SESSION_DAYS = 14;
export const sessionDays = () => {
  const n = Number(getSetting("session_days"));
  return Number.isInteger(n) && n >= MIN_SESSION_DAYS && n <= MAX_SESSION_DAYS ? n : DEFAULT_SESSION_DAYS;
};
export const sessionMs = () => sessionDays() * 24 * 3600 * 1000;

export const requireTeam2fa = () => getSetting("require_2fa_team") === "1";

export function siteSettings() {
  return { workspaceName: getSetting("workspace_name") ?? "", defaultFrequency: defaultFrequency(), sessionDays: sessionDays(), require2fa: requireTeam2fa() };
}
