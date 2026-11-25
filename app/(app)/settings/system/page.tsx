import fs from "node:fs";
import path from "node:path";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { db, dataDir } from "@/lib/db";
import { storage } from "@/lib/storage";
import { formatBytes, timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";

const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;

export default async function System() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fsystem");
  if (!user.admin) notFound();
  let version = "";
  try { version = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")).version; } catch {}
  let backup: { name: string; at: number } | null = null;
  try {
    const dir = path.join(dataDir, "backups");
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("review-")).map((f) => ({ name: f, at: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at);
    backup = files[0] ?? null;
  } catch {}
  let dbSize = 0;
  try { dbSize = fs.statSync(path.join(dataDir, "review.db")).size; } catch {}
  let storageOk = false;
  try { storageOk = await storage.ping(); } catch {}
  const age = backup ? Date.now() - backup.at : null;
  return (
    <div style={{ maxWidth: 620 }}>
      <h1 style={{ marginBottom: 8 }}>System</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Read-only status for admins. These values come from the server&apos;s environment.</p>
      <dl className="kv">
        <dt>Version</dt><dd>{version || "—"} · {process.env.NODE_ENV}</dd>
        <dt>Site address</dt><dd>{process.env.APP_URL ?? "—"}</dd>
        <dt>File storage</dt><dd>{storage.kind === "s3" ? "S3 bucket" : `Local folder (${path.join(dataDir, "uploads")})`} · {storageOk ? "working" : <span className="err">not reachable</span>}</dd>
        <dt>Database</dt><dd>{formatBytes(dbSize)} · {dataDir}</dd>
        <dt>Contents</dt><dd>{count("SELECT COUNT(*) n FROM projects WHERE is_default = 0 OR id IN (SELECT project_id FROM assets)")} projects · {count("SELECT COUNT(*) n FROM assets WHERE deleted_at IS NULL")} assets · {count("SELECT COUNT(*) n FROM comments")} comments</dd>
        <dt>People</dt><dd>{count("SELECT COUNT(*) n FROM users WHERE role != 'client'") || 0} team · {count("SELECT COUNT(*) n FROM users WHERE role = 'client'")} clients</dd>
        <dt>Last backup</dt><dd>{backup ? <>{timeAgo(backup.at)}{age! > 25 * 3600_000 && <span className="err"> · older than a day</span>}</> : <span className="err">No backup found. Run <code>npm run backup</code> (see the deploy guide).</span>}</dd>
      </dl>
    </div>
  );
}
