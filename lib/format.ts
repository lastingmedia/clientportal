// Small presentation helpers shared by server and client components.
export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`;
  const mo = Math.round(d / 30); if (mo < 12) return `${mo}mo ago`;
  return `${Math.round(mo / 12)}y ago`;
}

export function formatBytes(n: number): string {
  if (!n) return "0 KB";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

// A stable colourful gradient for things without a cover image (like the purple/orange tiles in Frame.io).
export function gradientFor(seed: string): string {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 40 + (h >> 9) % 60) % 360;
  return `linear-gradient(135deg, hsl(${a} 70% 45%) 0%, hsl(${b} 75% 35%) 100%)`;
}

export const initials = (s: string) => (s.match(/[A-Za-z0-9]+/g) ?? ["?"]).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

// "ben.delamater@x.com" -> "Ben Delamater" (a readable stand-in for a person's name)
export function personName(email: string | null | undefined): string {
  if (!email) return "Unknown";
  return email.split("@")[0].split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") || email;
}

export const shortDate = (iso: string) => new Date(iso.replace(" ", "T") + "Z").toLocaleDateString([], { month: "short", day: "numeric" });
