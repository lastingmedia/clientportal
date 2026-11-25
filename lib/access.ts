import { db } from "./db";
import type { User } from "./auth";

const LIVE = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";

// What a person may do with an asset they can open. The team can always download and is never watermarked.
// A client's rights are the most generous of the share links that give them the asset: one link that allows
// downloads is enough to download; the watermark only applies if every link that shows it asks for one.
export function viewerFlags(user: User, assetId: string): { download: boolean; watermark: boolean } {
  if (user.owner) return { download: true, watermark: false };
  const rows = db.prepare(
    `SELECT s.allow_download AS dl, s.watermark AS wm FROM share_assets sa JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id
     WHERE sa.asset_id = ? AND r.email = ? AND ${LIVE}`).all(assetId, user.email, Date.now()) as { dl: number; wm: number }[];
  if (!rows.length) return { download: false, watermark: false };
  return { download: rows.some((r) => r.dl === 1), watermark: rows.every((r) => r.wm === 1) };
}

// Is there anything in this project the person may download? (decides whether the Download button shows)
export function canDownloadAny(user: User, projectId: string): boolean {
  if (user.owner) return true;
  return !!db.prepare(
    `SELECT 1 FROM share_assets sa JOIN assets a ON a.id = sa.asset_id JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id
     WHERE a.project_id = ? AND a.deleted_at IS NULL AND r.email = ? AND s.allow_download = 1 AND ${LIVE} LIMIT 1`).get(projectId, user.email, Date.now());
}
