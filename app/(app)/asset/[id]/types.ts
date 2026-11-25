export type Comment = {
  id: string; parent_id: string | null; author: string; text: string;
  page: number | null; ts?: number | null; x: number | null; y: number | null; w: number | null; h: number | null;
  shape?: "arrow" | "draw" | null; path?: Pt[] | null;
  completed: number; internal?: number; edited_at?: number | null; created_at: string;
  authorName?: string | null; authorAvatar?: string | null;
  mentions?: { label: string }[];
  files?: { id: string; name: string; size: number; mime: string; image: boolean }[];
};
export type Tool = "pin" | "rect" | "arrow" | "draw" | "hand";
export type Pt = [number, number];
// page is set for anchors placed on a PDF page
export type Draft = { x: number; y: number; w?: number; h?: number; page?: number; shape?: "arrow" | "draw"; path?: Pt[] };
