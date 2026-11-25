import { db } from "./db";

// When this person last opened this asset, so the next visit can point at what is new.
export const getSeen = (email: string, assetId: string): number | null =>
  (db.prepare("SELECT seen_at FROM asset_seen WHERE email = ? AND asset_id = ?").get(email, assetId) as { seen_at: number } | undefined)?.seen_at ?? null;

export const markSeen = (email: string, assetId: string) =>
  db.prepare("INSERT INTO asset_seen (email, asset_id, seen_at) VALUES (?, ?, ?) ON CONFLICT(email, asset_id) DO UPDATE SET seen_at = excluded.seen_at").run(email, assetId, Date.now());
