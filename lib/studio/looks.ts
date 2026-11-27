import { getSetting, setSetting } from "../settings";

// "Studio looks": up to three named looks of the studio (a label and a photo each) the customer chooses from when booking. A look only appears
// on the booking form when it has both a label and a photo; with none set up, the form has no such step. The choice is saved on the booking.
export const LOOK_SLOTS = 3;
export type LookSlot = { label: string; image: string }; // image = the stored file's name
const KEY = "studio_looks";

export function readLooks(): LookSlot[] {
  let raw: unknown = [];
  try { raw = JSON.parse(getSetting(KEY) ?? "[]"); } catch { raw = []; }
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: LOOK_SLOTS }, (_, i) => {
    const l = (list[i] ?? {}) as Partial<LookSlot>;
    return { label: typeof l.label === "string" ? l.label : "", image: typeof l.image === "string" ? l.image : "" };
  });
}
export const writeLooks = (looks: LookSlot[]) => setSetting(KEY, looks.some((l) => l.label || l.image) ? JSON.stringify(looks) : null);

export const imageUrl = (slot: number, image: string) => `/api/book/look/${slot}?v=${image.slice(0, 8)}`;
// What customers are offered.
export const publicLooks = () => readLooks().map((l, slot) => ({ slot, label: l.label.trim(), image: l.image })).filter((l) => l.label && l.image).map((l) => ({ slot: l.slot, label: l.label, imageUrl: imageUrl(l.slot, l.image) }));
// A submitted choice: it must be one of the offered looks (an unknown one is ignored), and one is required when any are offered.
export function checkLook(choice: unknown): { ok: true; look: string } | { ok: false; error: string } {
  const offered = publicLooks();
  if (!offered.length) return { ok: true, look: "" };
  const c = typeof choice === "string" ? choice.trim() : "";
  const hit = offered.find((l) => l.label === c);
  return hit ? { ok: true, look: hit.label } : { ok: false, error: "Please choose a studio look." };
}
