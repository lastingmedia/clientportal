import { db } from "./db";
import { normEmail, type User } from "./auth";

export const STATUSES = ["needs_review", "changes_requested", "approved"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };

const SORTS = {
  newest: "a.created_at DESC, a.rowid DESC",
  oldest: "a.created_at ASC, a.rowid ASC",
  name: "a.name COLLATE NOCASE ASC, a.rowid ASC",
  // what needs a person's eyes first
  attention: "CASE a.status WHEN 'changes_requested' THEN 0 WHEN 'needs_review' THEN 1 ELSE 2 END, a.created_at DESC, a.rowid DESC",
} as const;
export type Sort = keyof typeof SORTS;
export const SORT_LABEL: Record<Sort, string> = { newest: "Newest", oldest: "Oldest", name: "Name", attention: "Needs attention first" };

export const PAGE_SIZE = 24;
const MAX_PAGE = 1000;

export type Query = { q: string; status: Status | null; reviewer: string | null; sort: Sort; page: number };
export type Item = { id: string; name: string; status: Status; created_at: string; versions: number; thumb: string | null; mime: string; pages: number | null; open: number };
export type Result = { items: Item[]; total: number; counts: Record<"all" | Status, number>; page: number; pageCount: number };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// Every value is validated here; nothing from the URL reaches SQL except as a bound parameter or a whitelisted key.
export function parseQuery(sp: Record<string, string | string[] | undefined>, user: User): Query {
  const status = STATUSES.find((s) => s === one(sp.status)) ?? null;
  const sort = (Object.keys(SORTS) as Sort[]).find((s) => s === one(sp.sort)) ?? "newest";
  const page = /^\d{1,4}$/.test(one(sp.page) ?? "") ? Math.min(Math.max(Number(one(sp.page)), 1), MAX_PAGE) : 1;
  // filtering by reviewer reveals who is invited to what, so it is an owner-only filter
  const reviewer = user.owner ? normEmail(one(sp.reviewer)) || null : null;
  return { q: (one(sp.q) ?? "").trim().slice(0, 100), status, reviewer, sort, page };
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const LIVE = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";
const sharedWith = `a.id IN (SELECT sa.asset_id FROM share_assets sa JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id WHERE r.email = ? AND ${LIVE})`;

export function listAssets(user: User, qy: Query): Result {
  const where: string[] = ["a.deleted_at IS NULL"];
  const args: (string | number)[] = [];
  if (!user.owner) { where.push(sharedWith); args.push(user.email, Date.now()); } // reviewers only ever see their own
  if (qy.q) { where.push("a.name LIKE ? ESCAPE '\\'"); args.push(`%${likeEscape(qy.q)}%`); }
  if (qy.reviewer) { where.push(sharedWith); args.push(qy.reviewer, Date.now()); }
  const base = where.length ? `WHERE ${where.join(" AND ")}` : "";

  // the status chips count everything that matches except the status filter itself
  const counts: Result["counts"] = { all: 0, needs_review: 0, changes_requested: 0, approved: 0 };
  for (const r of db.prepare(`SELECT a.status AS status, COUNT(*) AS n FROM assets a ${base} GROUP BY a.status`).all(...args) as { status: Status; n: number }[]) {
    if (r.status in counts) counts[r.status] = r.n;
    counts.all += r.n;
  }

  const total = qy.status ? counts[qy.status] : counts.all;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(qy.page, pageCount);
  const filtered = qy.status ? `${base ? `${base} AND` : "WHERE"} a.status = ?` : base;
  const latest = "(SELECT v.%s FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1)";
  const rows = db
    .prepare(
      `SELECT a.id, a.name, a.status, a.created_at,
              (SELECT COUNT(*) FROM versions v WHERE v.asset_id = a.id) AS versions,
              ${latest.replace("%s", "thumb")} AS thumb, ${latest.replace("%s", "mime")} AS mime, ${latest.replace("%s", "pages")} AS pages,
              (SELECT COUNT(*) FROM comments c WHERE c.parent_id IS NULL ${user.owner ? "" : "AND c.internal = 0"} AND c.completed = 0
                 AND c.version_id = (SELECT v.id FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1)) AS open
       FROM assets a ${filtered} ORDER BY ${SORTS[qy.sort]} LIMIT ? OFFSET ?`
    )
    .all(...args, ...(qy.status ? [qy.status] : []), PAGE_SIZE, (page - 1) * PAGE_SIZE) as (Omit<Item, "thumb"> & { thumb: string | null })[];

  return { items: rows.map((r) => ({ ...r, thumb: r.thumb || null })), total, counts, page, pageCount }; // '' = tried, none
}

// distinct addresses with a live invitation, for the owner's reviewer filter
export function listReviewers(): string[] {
  return (
    db
      .prepare(`SELECT DISTINCT r.email FROM share_reviewers r JOIN shares s ON s.id = r.share_id WHERE ${LIVE} ORDER BY r.email`)
      .all(Date.now()) as { email: string }[]
  ).map((r) => r.email);
}

// PDF versions still waiting for a browser-rendered thumbnail (owners render these)
export function pendingPdfThumbs(limit = 12) {
  return db
    .prepare("SELECT asset_id AS assetId, number, file_name AS fileName FROM versions WHERE thumb IS NULL AND mime = 'application/pdf' ORDER BY rowid DESC LIMIT ?")
    .all(limit) as { assetId: string; number: number; fileName: string }[];
}

export function pendingImageThumbs(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM versions WHERE thumb IS NULL AND mime LIKE 'image/%'").get() as { n: number }).n;
}
