"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePdfDoc, type PdfDoc } from "@/lib/pdf";
import { postPdfThumb, renderPdfThumb } from "@/lib/pdf-thumb";
import Compare, { type Media, type Side } from "./compare";
import CompareNav from "./compare-nav";
import PdfPages from "./pdf-pages";
import { Icon } from "@/components/icons";
import { formatBytes } from "@/lib/format";
import AttachmentList from "./attachments";
import type { Approval } from "@/lib/approvals";
import MentionText from "./mention-text";
import Marks from "./marks";
import Menu from "@/components/menu";
import Modal from "@/components/modal";
import Avatar from "@/components/avatar";
import type { Comment, Draft, Pt, Tool } from "./types";
import { isVideoFile, timecode, uploadVideo } from "@/lib/video-upload";

type Asset = { id: string; name: string; status: string };
type Version = { id: string; number: number; file_name: string; mime: string; pages: number | null; size: number | null; duration: number | null; createdAt: string; comments: number };
type Meta = { uploader: string; createdAt: string; project: string; projectId: string; folder: string };
type Mode = "single" | "side" | "overlay";
type Initial = { mode?: "side" | "overlay"; a?: string; b?: string; page?: number; version?: string; comment?: string };

const clamp = (n: number) => Math.min(1, Math.max(0, n));
// SQLite datetime('now') is UTC without a zone marker
const ts = (s: string) => new Date(s.replace(" ", "T") + "Z").getTime();
const when = (s: string) => new Date(s.replace(" ", "T") + "Z").toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const src = (v: Version) => `/api/files/${v.file_name}`;
const kindOf = (v: Version): "pdf" | "video" | "image" => (v.mime === "application/pdf" ? "pdf" : v.mime.startsWith("video/") ? "video" : "image");

export default function Viewer({ asset, versions, owner, email, initial, meta, approval: approval0, flags, lastSeen: lastSeen0 }: { lastSeen: number | null; flags: { download: boolean; watermark: boolean }; asset: Asset; versions: Version[]; owner: boolean; email: string; initial?: Initial; meta: Meta; approval: Approval }) {
  const router = useRouter();
  const latest = versions[versions.length - 1];
  const previous = versions[versions.length - 2] ?? latest;
  const [vid, setVid] = useState(initial?.version ?? latest.id);
  const [mode, setMode] = useState<Mode>(initial?.mode ?? "single");
  const [aId, setAId] = useState(initial?.a ?? previous.id);
  const [bId, setBId] = useState(initial?.b ?? latest.id);
  const [opacity, setOpacity] = useState(50);
  const [difference, setDifference] = useState(false);
  const [showA, setShowA] = useState(true);
  const [showB, setShowB] = useState(true);
  const [status, setStatus] = useState(asset.status);
  const [by, setBy] = useState<Record<string, Comment[]>>({});
  const [tool, setTool] = useState<Tool>("pin");
  // ----- zoom and pan (images) -----
  const [vw, setVw] = useState({ s: 1, x: 0, y: 0 }); // scale relative to "fit", and the pan offset in px
  const [space, setSpace] = useState(false);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  // two fingers on a touch screen: pinch to zoom (and drag to pan) the picture
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; cx: number; cy: number } | null>(null);
  const two = () => { const [a, b] = [...ptrs.current.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; };
  const stage = useRef<HTMLDivElement>(null);
  const zoomer = useRef<HTMLDivElement>(null);
  const MIN_Z = 0.2, MAX_Z = 8;
  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const st = stage.current, z = zoomer.current; if (!st || !z) return;
    const r = st.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top; // cursor inside the stage
    setVw((v) => {
      const ns = Math.min(MAX_Z, Math.max(MIN_Z, v.s * factor));
      const lx = (px - z.offsetLeft - v.x) / v.s, ly = (py - z.offsetTop - v.y) / v.s; // the point under the cursor, in image space
      return { s: ns, x: px - z.offsetLeft - ns * lx, y: py - z.offsetTop - ns * ly };
    });
  }, []);
  const vwRef = useRef(vw); vwRef.current = vw;
  const actualSizeRef = useRef<() => void>(() => {});
  const fit = () => setVw({ s: 1, x: 0, y: 0 });
  actualSizeRef.current = () => actualSize();
  function actualSize() {
    const img = zoomer.current?.querySelector("img"); if (!img || !img.naturalWidth) return;
    const target = img.naturalWidth / (img.clientWidth || img.naturalWidth); // clientWidth ignores the zoom transform
    zoomAt(target / vwRef.current.s);
  }
  const [draft, setDraft] = useState<Draft | null>(null);
  const [sel, setSel] = useState<string | null>(initial?.comment ?? null);
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"comments" | "fields">("comments");
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const [order, setOrder] = useState<"new" | "old">("old");
  const [q, setQ] = useState("");
  const [name, setName] = useState(asset.name);
  const [approval, setApproval] = useState<Approval>(approval0);
  const [askList, setAskList] = useState<{ id: string; label: string }[]>([]);
  const [askId, setAskId] = useState("");
  const showResolved = filter !== "open";
  const [curPage, setCurPage] = useState(initial?.page ?? 1); // PDF single view: page in view
  const [jump, setJump] = useState<{ page: number; n: number } | null>(null);
  const [cpage, setCpage] = useState(initial?.page ?? 1); // PDF compare: page shown on both sides
  const [pageOnly, setPageOnly] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [postErr, setPostErr] = useState("");
  const [sending, setSending] = useState(false);
  const filePick = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // @-tagging: who can be tagged, which were picked, and the open suggestion list
  const [internal, setInternal] = useState(false); // team-only note
  const [lastSeen] = useState(lastSeen0); // fixed for this visit, so "new" doesn't vanish when the page refreshes
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [delTarget, setDelTarget] = useState<Comment | null>(null);
  const [busyEdit, setBusyEdit] = useState(false);
  const [editErr, setEditErr] = useState("");
  const [cands, setCands] = useState<{ id: string; label: string; avatarUrl?: string | null }[]>([]);
  const [picked, setPicked] = useState<{ id: string; label: string; avatarUrl?: string | null }[]>([]);
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null);
  const [mIdx, setMIdx] = useState(0);
  useEffect(() => { fetch(`/api/assets/${asset.id}/mentionable${internal ? "?internal=1" : ""}`).then((r) => (r.ok ? r.json() : [])).then(setCands).catch(() => {}); }, [asset.id, internal]);
  const shown = mention ? cands.filter((c) => c.label.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 6) : [];
  function onType(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value, caret = e.target.selectionStart ?? v.length;
    setText(v);
    if (kind === "video" && lockedTs === null && v.trim()) lockTime();
    const m = /(^|\s)@([^\s@]*)$/.exec(v.slice(0, caret));
    setMention(m ? { query: m[2], start: caret - m[2].length - 1, end: caret } : null);
    setMIdx(0);
  }
  function insertMention(c: { id: string; label: string; avatarUrl?: string | null }) {
    if (!mention) return;
    const next = `${text.slice(0, mention.start)}@${c.label} ${text.slice(mention.end)}`;
    setText(next);
    setPicked((p) => (p.some((x) => x.id === c.id) ? p : [...p, c]));
    setMention(null);
    const pos = mention.start + c.label.length + 2;
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(pos, pos); });
  }
  const drag = useRef<{ x: number; y: number } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const byId = (id: string) => versions.find((v) => v.id === id)!;
  const version = byId(vid);
  const va = byId(aId), vb = byId(bId);
  const comments = by[vid] ?? [];

  // ----- where the comment list is scrolled -----
  // New visit: land on the newest comment (the box to reply is right below it). While you read, the list
  // never moves on its own; if you've scrolled up and something new arrives, a button offers the jump.
  const listRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const mine = useRef(false); // I just posted: follow my comment
  const seen = useRef<number | null>(null);
  const [newBelow, setNewBelow] = useState(false);
  const loadedList = mode === "single" ? by[vid] !== undefined : by[aId] !== undefined && by[bId] !== undefined;
  const listTotal = mode === "single" ? comments.length : (by[aId]?.length ?? 0) + (by[bId]?.length ?? 0);
  const toBottom = useCallback((smooth: boolean) => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: smooth ? "smooth" : "auto" }); }, []);
  useEffect(() => { seen.current = null; atBottom.current = true; setNewBelow(false); }, [vid, mode, aId, bId, tab]);
  useEffect(() => {
    if (tab !== "comments" || !loadedList) return;
    if (seen.current === null) {
      seen.current = listTotal;
      const el = listRef.current, d = el?.querySelector<HTMLElement>(".newdiv");
      if (el && d) el.scrollTop = Math.max(0, d.offsetTop - 12); else toBottom(false); // land on what is new, otherwise on the latest
      return;
    }
    if (listTotal > seen.current) {
      if (atBottom.current || mine.current) toBottom(true);
      else setNewBelow(true);
      mine.current = false;
    }
    seen.current = listTotal;
  }, [tab, loadedList, listTotal, toBottom]);
  // choosing a pin or box on the image brings its comment into view
  useEffect(() => {
    if (!sel || tab !== "comments") return;
    listRef.current?.querySelector(`[data-cid="${CSS.escape(sel)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [sel, tab, loadedList]);
  const canCompare = versions.length > 1 && kindOf(latest) !== "video";
  const comparing = mode !== "single";
  const kind = kindOf(version);
  const kindsMatch = kindOf(va) === kindOf(vb);
  const compareKind = kindOf(va);
  const imageSingle = !comparing && kind === "image";
  const zoomable = imageSingle || (comparing && kindsMatch && compareKind === "image"); // pictures zoom; PDFs have their own page zoom

  // ----- video: the player is ours, so comments can be tied to a moment and shown as marks on the timeline -----
  const isVideo = !comparing && kind === "video";
  const vref = useRef<HTMLVideoElement>(null);
  const vbox = useRef<HTMLDivElement>(null);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(version.duration ?? 0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [vidErr, setVidErr] = useState(false);
  const [lockedTs, setLockedTs] = useState<number | null>(null); // the moment a comment in progress is about
  const [timed, setTimed] = useState(true);
  const [vidUp, setVidUp] = useState<number | null>(null);
  useEffect(() => { setCur(0); setPlaying(false); setVidErr(false); setLockedTs(null); setDur(version.duration ?? 0); }, [vid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // a smooth clock while playing (timeupdate alone only ticks a few times a second)
    if (!playing) return;
    let raf = 0;
    const tick = () => { if (vref.current) setCur(vref.current.currentTime); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const seek = useCallback((t: number) => { const v = vref.current; if (!v) return; v.currentTime = Math.max(0, Math.min(t, v.duration || t)); setCur(v.currentTime); }, []);
  const toggle = useCallback(() => { const v = vref.current; if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); }, []);
  const lockTime = () => { const v = vref.current; if (!v) return; v.pause(); setLockedTs(v.currentTime); };
  const FPS = 30; // frame step: the file's real frame rate isn't exposed to the page, so this is a close approximation
  useEffect(() => {
    if (!isVideo) return;
    const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.tagName) || e.isContentEditable); };
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = vref.current; if (!v) return;
      if (e.code === "Space") { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); v.pause(); seek(v.currentTime - (e.shiftKey ? 5 : 1 / FPS)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); v.pause(); seek(v.currentTime + (e.shiftKey ? 5 : 1 / FPS)); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [isVideo, toggle, seek]);
  useEffect(() => { // the picture takes whatever height the stage has left after the control bar
    const st = stage.current; if (!isVideo || !st) return;
    const fit_ = () => { if (!document.fullscreenElement) vbox.current?.style.setProperty("--vmax", `${Math.max(120, st.clientHeight - 36 - 56)}px`); };
    fit_();
    const ro = new ResizeObserver(fit_); ro.observe(st);
    return () => ro.disconnect();
  }, [isVideo, vid]);
  function scrub(e: React.PointerEvent<HTMLDivElement>) {
    if (e.type === "pointermove" && !(e.buttons & 1)) return;
    const b = e.currentTarget.getBoundingClientRect();
    seek(((e.clientX - b.left) / b.width) * (dur || 0));
  }

  // a new version, mode or asset starts at "fit"
  useEffect(() => { setVw({ s: 1, x: 0, y: 0 }); }, [vid, mode, aId, bId, asset.id]);
  useEffect(() => { if (!imageSingle && (tool === "hand")) setTool("pin"); }, [imageSingle, tool]);
  // ctrl/cmd + scroll (or a pinch) zooms at the cursor; plain scroll pans once zoomed in
  useEffect(() => {
    const el = stage.current; if (!el || !zoomable) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.012), e.clientX, e.clientY); }
      else if (vwRef.current.s > 1.001) { e.preventDefault(); setVw((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })); }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomable, zoomAt]);
  // keys: hold Space to pan, + / - to zoom, 0 for fit, 1 for 100%
  useEffect(() => {
    if (!zoomable) return;
    const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Space") { e.preventDefault(); setSpace(true); }
      else if (e.key === "+" || e.key === "=") zoomAt(1.25);
      else if (e.key === "-") zoomAt(0.8);
      else if (e.key === "0") setVw({ s: 1, x: 0, y: 0 });
      else if (e.key === "1") actualSizeRef.current();
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [zoomable, zoomAt]);

  // pdf.js documents are loaded only for what is on screen, and cached by url
  const single = usePdfDoc(!comparing && kind === "pdf" ? src(version) : null);
  const docA = usePdfDoc(comparing && kindsMatch && compareKind === "pdf" ? src(va) : null);
  const docB = usePdfDoc(comparing && kindsMatch && compareKind === "pdf" ? src(vb) : null);

  // arriving from a search result on a PDF comment: bring its page into view once the document is ready
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || !initial?.comment || !loadedList || !single.doc) return;
    const c = comments.find((x) => x.id === initial.comment);
    jumped.current = true;
    if (c?.page != null) setJump({ page: c.page, n: Date.now() });
  }, [loadedList, single.doc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load comments for every version currently on screen.
  const load = useCallback(async () => {
    const ids = [...new Set(mode === "single" ? [vid] : [aId, bId])];
    const got = await Promise.all(
      ids.map(async (id) => {
        const r = await fetch(`/api/assets/${asset.id}/comments?version=${id}`);
        return r.ok ? ([id, (await r.json()) as Comment[]] as const) : null;
      })
    );
    setBy((prev) => ({ ...prev, ...Object.fromEntries(got.filter((x) => x !== null)) }));
  }, [asset.id, mode, vid, aId, bId]);

  // Poll so other reviewers' comments appear; swap for SSE/websockets later.
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const rel = (e: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
  };

  function down(e: React.PointerEvent) {
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) { drag.current = null; panRef.current = null; setPanning(false); setDraft(null); pinch.current = two(); return; }
    if (ptrs.current.size > 2) return;
    // hand tool, Space held, or the middle mouse button: drag the picture around
    if (e.button === 1 || tool === "hand" || space) {
      panRef.current = { px: e.clientX, py: e.clientY, x: vw.x, y: vw.y };
      setPanning(true);
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    if ((e.target as HTMLElement).closest(".pin")) return;
    if (kind === "video") lockTime(); // a comment on a video is about this exact moment
    drag.current = rel(e);
    setDraft(tool === "draw" ? { ...drag.current, shape: "draw", path: [[drag.current.x, drag.current.y]] } : { ...drag.current });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && ptrs.current.size === 2) {
      const n = two(), o = pinch.current;
      zoomAt(n.d / o.d, n.cx, n.cy);
      setVw((v) => ({ ...v, x: v.x + (n.cx - o.cx), y: v.y + (n.cy - o.cy) }));
      pinch.current = n;
      return;
    }
    const pan = panRef.current;
    if (pan) { setVw((v) => ({ ...v, x: pan.x + e.clientX - pan.px, y: pan.y + e.clientY - pan.py })); return; }
    if (!drag.current) return;
    const p = rel(e), st = drag.current;
    if (tool === "rect") setDraft({ x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) });
    else if (tool === "arrow") setDraft({ x: st.x, y: st.y, shape: "arrow", path: [[st.x, st.y], [p.x, p.y]] });
    else if (tool === "draw") setDraft((d) => {
      if (!d?.path) return d;
      const last = d.path[d.path.length - 1];
      return Math.hypot(p.x - last[0], p.y - last[1]) < 0.004 ? d : { ...d, path: [...d.path, [p.x, p.y]] };
    });
  }
  function up(e?: React.PointerEvent) {
    if (e) ptrs.current.delete(e.pointerId);
    if (pinch.current) { if (ptrs.current.size < 2) pinch.current = null; return; }
    if (panRef.current) { panRef.current = null; setPanning(false); return; }
    const wasRect = tool === "rect";
    drag.current = null;
    // a rectangle, arrow or scribble that is just a click collapses to a pin
    if (wasRect && draft && (draft.w ?? 0) < 0.01 && (draft.h ?? 0) < 0.01) setDraft({ x: draft.x, y: draft.y });
    else if (draft?.path) {
      const len = draft.path.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - draft.path![i][0], q[1] - draft.path![i][1]), 0);
      if (len < 0.012) setDraft({ x: draft.x, y: draft.y });
      else if (draft.path.length > 300) { const k = Math.ceil(draft.path.length / 300); setDraft({ ...draft, path: draft.path.filter((_, i) => i % k === 0 || i === draft.path!.length - 1).slice(0, 300) as Pt[] }); }
    }
    setSel(null);
  }

  // compare view: no annotating here, so a drag just moves the pictures and two fingers pinch
  function cDown(e: React.PointerEvent) {
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) { panRef.current = null; pinch.current = two(); return; }
    if (ptrs.current.size > 2 || (e.target as HTMLElement).closest(".pin")) return;
    panRef.current = { px: e.clientX, py: e.clientY, x: vw.x, y: vw.y };
    setPanning(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function cMove(e: React.PointerEvent) { move(e); }
  function cUp(e: React.PointerEvent) {
    ptrs.current.delete(e.pointerId);
    if (pinch.current) { if (ptrs.current.size < 2) pinch.current = null; return; }
    panRef.current = null; setPanning(false);
  }

  // A reply belongs to the same version as the comment it answers (matters in compare mode).
  const versionOfComment = (id: string) => Object.entries(by).find(([, list]) => list.some((c) => c.id === id))?.[0];

  async function post(body: { parentId?: string } & Partial<Draft>) {
    const versionId = body.parentId ? versionOfComment(body.parentId) : vid;
    if (!versionId || sending) return;
    setSending(true); setPostErr("");
    const payload = { versionId, text, mentions: picked.filter((p) => text.includes(`@${p.label}`)), ...(internal && owner && !body.parentId ? { internal: true } : {}), ...(kind === "video" && timed && !body.parentId ? { ts: lockedTs ?? vref.current?.currentTime ?? 0 } : {}), ...body };
    let init: RequestInit;
    if (files.length) {
      const fd = new FormData();
      fd.set("data", JSON.stringify(payload));
      for (const f of files) fd.append("files", f);
      init = { method: "POST", body: fd };
    } else init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
    try {
      const r = await fetch(`/api/assets/${asset.id}/comments`, init);
      if (r.ok) { setText(""); setDraft(null); setPageOnly(false); setFiles([]); setPicked([]); setMention(null); setLockedTs(null); mine.current = true; load(); }
      else setPostErr((await r.json().catch(() => ({}))).error ?? "Could not post the comment");
    } catch { setPostErr("Could not reach the server"); }
    setSending(false);
  }
  function addFiles(list: File[]) {
    if (!list.length) return;
    const all = [...files, ...list];
    if (all.length > 5) setPostErr("At most 5 files per comment");
    else if (list.some((f) => f.size > 25 * 1024 * 1024)) setPostErr("Files can be up to 25 MB each");
    else setPostErr("");
    setFiles(all.slice(0, 5).filter((f) => f.size <= 25 * 1024 * 1024));
  }

  async function setCompleted(id: string, completed: boolean) {
    await fetch(`/api/comments/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed }) });
    load();
  }
  async function reloadApproval() {
    const r = await fetch(`/api/assets/${asset.id}`);
    if (r.ok) setApproval((await r.json()).approval);
  }
  async function changeStatus(s: string) {
    setStatus(s);
    await fetch(`/api/assets/${asset.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: s }) });
    reloadApproval();
  }
  async function requestApproval() {
    if (!askId) return;
    const r = await fetch(`/api/assets/${asset.id}/approval`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: askId }) });
    if (r.ok) { setApproval(await r.json()); setAskId(""); }
  }
  async function cancelApproval() {
    const r = await fetch(`/api/assets/${asset.id}/approval`, { method: "DELETE" });
    if (r.ok) setApproval(await r.json());
  }
  // who can be asked to approve: the same people who can be @-tagged on this asset
  useEffect(() => { if (tab === "fields" && owner) fetch(`/api/assets/${asset.id}/mentionable`).then((r) => (r.ok ? r.json() : [])).then(setAskList).catch(() => {}); }, [tab, owner, asset.id]);
  async function newVersion(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    setUploadErr("");
    e.target.value = "";
    if (isVideoFile(f)) {
      setVidUp(0);
      const r = await uploadVideo(f, { assetId: asset.id }, (p) => setVidUp(p));
      setVidUp(null);
      if (r.error) return setUploadErr(r.error);
      location.reload();
      return;
    }
    const fd = new FormData(); fd.set("file", f); fd.set("assetId", asset.id);
    const r = await fetch("/api/assets", { method: "POST", body: fd });
    if (!r.ok) return setUploadErr((await r.json().catch(() => ({}))).error ?? "Upload failed");
    const { version, kind } = await r.json();
    if (kind === "pdf") await postPdfThumb(asset.id, version, await renderPdfThumb(f)).catch(() => {});
    location.reload();
  }
  function switchMode(m: Mode) { setMode(m); setSel(null); setDraft(null); setText(""); setJump(null); }

  // Choosing a comment from the list also brings its page into view (PDFs).
  function pick(c: Comment) {
    setSel(c.id);
    if (c.ts != null && !comparing) { vref.current?.pause(); seek(c.ts); }
    if (c.page == null) return;
    if (comparing) setCpage(c.page);
    else setJump({ page: c.page, n: Date.now() });
  }

  const parents = comments.filter((c) => !c.parent_id);
  const needle = q.trim().toLowerCase();
  const matches = (c: Comment, all: Comment[]) =>
    (filter === "all" || (filter === "open" ? !c.completed : !!c.completed)) &&
    (!needle || c.text.toLowerCase().includes(needle) || c.author.toLowerCase().includes(needle) || all.some((r) => r.parent_id === c.id && r.text.toLowerCase().includes(needle)));
  const visible = (order === "old" ? parents : [...parents].reverse()).filter((c) => matches(c, comments));
  const openCount = parents.filter((c) => !c.completed).length;
  const anchored = parents.filter((c) => c.x != null && (showResolved || !c.completed));
  const num = (id: string) => parents.findIndex((c) => c.id === id) + 1;
  // on a video, a pin or drawing shows only near the moment it was made (or while it is selected)
  const pinned = isVideo ? anchored.filter((c) => c.ts == null || sel === c.id || Math.abs(cur - c.ts) <= 1.5) : anchored;
  const overlay = (list: Comment[]) => (
    <>
      {list.map((c) => c.w != null ? (
        <div key={c.id} className={`box ${c.completed ? "done" : ""}`} style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%`, width: `${c.w * 100}%`, height: `${c.h! * 100}%` }} />
      ) : null)}
      {list.map((c) => (
        <div key={c.id} className={`pin ${c.completed ? "done" : ""} ${sel === c.id ? "sel" : ""}`} title={c.text}
          style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%` }} onClick={() => setSel(c.id)}>{num(c.id)}</div>
      ))}
      {draft && (draft.w != null
        ? <div className="box" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h! * 100}%`, borderStyle: "dashed" }} />
        : <div className="pin" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, opacity: 0.6 }}>+</div>)}
      <Marks inv={1 / vw.s} marks={list.filter((c) => c.shape && c.path).map((c) => ({ id: c.id, shape: c.shape!, path: c.path!, done: !!c.completed, sel: sel === c.id }))}
        draft={draft?.shape && draft.path ? { shape: draft.shape, path: draft.path } : null} />
    </>
  );

  // One comment thread; `all` is the comment list of its version.
  async function saveEdit() {
    if (!editing) return;
    setBusyEdit(true); setEditErr("");
    const r = await fetch(`/api/comments/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: editing.text }) });
    setBusyEdit(false);
    if (r.ok) { setEditing(null); load(); } else setEditErr((await r.json().catch(() => ({}))).error ?? "Could not save");
  }
  async function confirmDelete() {
    if (!delTarget) return;
    setBusyEdit(true);
    const r = await fetch(`/api/comments/${delTarget.id}`, { method: "DELETE" });
    setBusyEdit(false);
    if (r.ok) { if (sel === delTarget.id) setSel(null); setDelTarget(null); load(); } else setEditErr("Could not delete");
  }
  // the "…" menu on a comment: its author can edit and delete it, the team can delete any
  const rowMenu = (c: Comment) => {
    const mine = c.author === email;
    if (!mine && !owner) return null;
    return (
      <span style={{ marginLeft: "auto" }} onClick={(e) => e.stopPropagation()}>
        <Menu align="right" label="Comment actions" trigger={<span className="icon-btn" style={{ width: 24, height: 24, pointerEvents: "none" }}><Icon name="dots" size={16} /></span>}
          items={[
            ...(mine ? [{ label: "Edit", icon: "edit" as const, onSelect: () => { setEditErr(""); setEditing({ id: c.id, text: c.text }); } }] : []),
            { label: "Delete", icon: "trash" as const, danger: true, onSelect: () => setDelTarget(c) },
          ]} />
      </span>
    );
  };
  const fresh = (x: Comment) => lastSeen != null && x.author !== email && ts(x.created_at) > lastSeen;
  const threadIsNew = (c: Comment, all: Comment[]) => fresh(c) || all.some((r) => r.parent_id === c.id && fresh(r));
  const body = (c: Comment) => editing?.id === c.id ? (
    <div onClick={(e) => e.stopPropagation()} style={{ display: "grid", gap: 6, margin: "6px 0" }}>
      <textarea rows={3} autoFocus value={editing.text} onChange={(e) => setEditing({ id: c.id, text: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveEdit(); }} />
      {editErr && <span className="err" role="alert" style={{ fontSize: 12 }}>{editErr}</span>}
      <div style={{ display: "flex", gap: 6 }}><button className="mini primary" disabled={busyEdit} onClick={saveEdit}>Save</button><button className="mini" onClick={() => setEditing(null)}>Cancel</button></div>
    </div>
  ) : (<>{c.text && <div className="ctext"><MentionText text={c.text} mentions={c.mentions} /></div>}</>);

  const thread = (c: Comment, all: Comment[]) => {
    const n = all.filter((x) => !x.parent_id).findIndex((x) => x.id === c.id) + 1;
    return (
      <div key={c.id}>
        <div className={`c ${sel === c.id ? "sel" : ""} ${c.internal ? "internal" : ""}`} data-cid={c.id} onClick={() => pick(c)} style={{ opacity: c.completed ? 0.6 : 1 }}>
          <div className="meta">
            <Avatar url={c.authorAvatar} name={c.authorName || c.author} size={22} /><span className="who">{c.authorName || c.author}</span><span>{when(c.created_at)}</span>
            {c.x != null && <span className="tag">#{n}</span>}{c.page != null && <span className="tag">p{c.page}</span>}{c.ts != null && <button type="button" className="tag tc" title="Jump to this moment" onClick={(e) => { e.stopPropagation(); vref.current?.pause(); seek(c.ts!); setSel(c.id); }}>{timecode(c.ts)}</button>}
            {c.completed ? <span className="tag" style={{ color: "var(--ok)" }}>Resolved</span> : null}{c.internal ? <span className="tag tag-internal">Team only</span> : null}{c.edited_at ? <span className="tag">edited</span> : null}{fresh(c) ? <span className="tag tag-new">new</span> : null}{rowMenu(c)}
          </div>
          {body(c)}
          <AttachmentList files={c.files} />
          <button className="mini btn-ico" onClick={(e) => { e.stopPropagation(); setCompleted(c.id, !c.completed); }}>
            <Icon name="check" size={13} />{c.completed ? "Reopen" : "Resolve"}
          </button>
        </div>
        {all.filter((r) => r.parent_id === c.id).map((r) => (
          <div key={r.id} className="c reply"><div className="meta"><Avatar url={r.authorAvatar} name={r.authorName || r.author} size={20} /><span className="who">{r.authorName || r.author}</span><span>{when(r.created_at)}</span>{r.edited_at ? <span className="tag">edited</span> : null}{fresh(r) ? <span className="tag tag-new">new</span> : null}{rowMenu(r)}</div>{body(r)}<AttachmentList files={r.files} /></div>
        ))}
      </div>
    );
  };

  const sideOf = (v: Version, label: "A" | "B", doc?: PdfDoc): Side | null => {
    const media: Media | null = kindOf(v) === "image" ? { kind: "image", src: src(v) } : doc ? { kind: "pdf", doc, page: cpage } : null;
    return media ? { label, number: v.number, media, comments: by[v.id] ?? [] } : null;
  };
  const compareSection = (v: Version, label: "A" | "B") => {
    const all = by[v.id] ?? [];
    const top = all.filter((c) => !c.parent_id && (showResolved || !c.completed) && matches(c, all));
    const open = all.filter((c) => !c.parent_id && !c.completed).length;
    return (
      <div key={label}>
        <div className="sect">{label} · v{v.number} · {open} open</div>
        {top.map((c) => thread(c, all))}
        {top.length === 0 && <p className="badge">No comments on v{v.number}.</p>}
      </div>
    );
  };

  const sameVersion = aId === bId;
  const sa = sideOf(va, "A", docA.doc), sb = sideOf(vb, "B", docB.doc);
  const pdfCompare = comparing && kindsMatch && compareKind === "pdf";
  const pdfError = docA.error ?? docB.error;
  const totalPages = Math.max(docA.doc?.pages ?? 0, docB.doc?.pages ?? 0);
  const compareProps = { mode: (mode === "side" ? "side" : "overlay") as "side" | "overlay", name: asset.name, sel, onSel: setSel, showResolved, opacity, difference, showA, showB };

  const showPageToggle = kind === "pdf" && !comparing && !sel && !draft;
  const placeholder = comparing
    ? sel ? "Reply to selected comment…" : "Select a comment to reply. Switch to Single to add pins."
    : sel ? "Reply to selected comment…"
    : draft ? (draft.page != null ? `Comment on page ${draft.page}…` : "Comment on this spot…")
    : pageOnly ? `Comment on page ${curPage}…` : "General comment…";

  const tools = (
    <>
      <div className="seg2" role="group" aria-label="Annotation tool">
        <button aria-pressed={tool === "pin"} onClick={() => setTool("pin")} className="btn-ico" title="Drop a pin"><Icon name="pin" size={15} /><span className="tl">Pin</span></button>
        <button aria-pressed={tool === "rect"} onClick={() => setTool("rect")} className="btn-ico" title="Draw a box"><Icon name="rect" size={15} /><span className="tl">Box</span></button>
        <button aria-pressed={tool === "arrow"} onClick={() => setTool("arrow")} className="btn-ico" title="Draw an arrow"><Icon name="arrow" size={15} /><span className="tl">Arrow</span></button>
        <button aria-pressed={tool === "draw"} onClick={() => setTool("draw")} className="btn-ico" title="Draw freehand"><Icon name="edit" size={15} /><span className="tl">Draw</span></button>
        {imageSingle && <button aria-pressed={tool === "hand"} onClick={() => setTool("hand")} className="btn-ico" title="Move the picture (or hold Space)"><Icon name="hand" size={15} /><span className="tl">Hand</span></button>}
      </div>
    </>
  );

  const ctx = sel ? "Replying to a comment" : draft ? (draft.shape === "arrow" ? "Arrow" : draft.shape === "draw" ? "Drawing" : draft.w != null ? "Box" : "Pin") + (draft.page != null ? ` · page ${draft.page}` : "") : pageOnly ? `Page ${curPage}` : null;
  const send = () => (sel ? post({ parentId: sel }) : post(draft ?? (pageOnly && kind === "pdf" ? { page: curPage } : {})));
  const typeLabel = kind === "video" ? `Video · ${version.mime === "video/quicktime" ? "MOV" : (version.mime.split("/")[1] ?? "").toUpperCase()}${version.duration ? ` · ${timecode(version.duration)}` : ""}` : kind === "pdf" ? `PDF${version.pages ? ` · ${version.pages} ${version.pages === 1 ? "page" : "pages"}` : ""}` : (version.mime.split("/")[1] ?? "image").toUpperCase();

  async function rename() {
    const n = name.trim();
    if (!n || n === asset.name) return setName(asset.name);
    const r = await fetch(`/api/assets/${asset.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }) });
    if (r.ok) router.refresh(); else setName(asset.name);
  }

  return (
    <div className="vwr">
      <div className="vstage">
        <div className="vbar">
          {canCompare && (
            <div className="seg2" role="group" aria-label="View mode">
              <button aria-pressed={mode === "single"} onClick={() => switchMode("single")}>Single</button>
              <button aria-pressed={mode === "side"} onClick={() => switchMode("side")}>Side by side</button>
              <button aria-pressed={mode === "overlay"} onClick={() => switchMode("overlay")}>Overlay</button>
            </div>
          )}
          {!comparing ? (
            <>
              <select aria-label="Version" value={vid} onChange={(e) => { setVid(e.target.value); setDraft(null); setSel(null); setCurPage(1); }}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.number}</option>)}
              </select>
              {tools}
            </>
          ) : (
            <div className="grp">
              <label className="badge">A <select aria-label="Version A" value={aId} onChange={(e) => { setAId(e.target.value); setSel(null); }}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.number}</option>)}</select></label>
              <button className="icon-btn" aria-label="Swap A and B" title="Swap A and B" onClick={() => { setAId(bId); setBId(aId); setSel(null); }}><Icon name="arrow" size={16} /></button>
              <label className="badge">B <select aria-label="Version B" value={bId} onChange={(e) => { setBId(e.target.value); setSel(null); }}>
                {versions.map((v) => <option key={v.id} value={v.id}>v{v.number}</option>)}</select></label>
            </div>
          )}
          {zoomable && (
            <div className="zoombar" role="group" aria-label="Zoom">
              <button aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomAt(0.8)} disabled={vw.s <= MIN_Z}>−</button>
              <span className="pct" aria-live="polite">{(() => { const img = zoomer.current?.querySelector("img"); return img && img.naturalWidth && img.clientWidth ? Math.round(vw.s * img.clientWidth / img.naturalWidth * 100) : Math.round(vw.s * 100); })()}%</span>
              <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomAt(1.25)} disabled={vw.s >= MAX_Z}>+</button>
              <button title="Fit to screen (0)" onClick={fit}>Fit</button>
              <button title="Actual size (1)" onClick={actualSize}>100%</button>
            </div>
          )}
          {mode === "overlay" && (
            <>
              <label className="grp badge">B opacity
                <input type="range" min={0} max={100} value={opacity} disabled={difference} onChange={(e) => setOpacity(+e.target.value)} style={{ width: 110, padding: 0 }} aria-label="B opacity" />
                <span style={{ width: 32 }}>{difference ? "—" : `${opacity}%`}</span>
              </label>
              <label className="badge"><input type="checkbox" checked={difference} onChange={(e) => setDifference(e.target.checked)} style={{ width: "auto" }} /> Difference</label>
              <label className="badge"><input type="checkbox" checked={showA} onChange={(e) => setShowA(e.target.checked)} style={{ width: "auto" }} /> A pins</label>
              <label className="badge"><input type="checkbox" checked={showB} onChange={(e) => setShowB(e.target.checked)} style={{ width: "auto" }} /> B pins</label>
            </>
          )}
          <span style={{ flex: 1 }} />
          {comparing && sameVersion && <span className="badge">A and B are the same version.</span>}
          {comparing && mode === "overlay" && <div className="legend"><span>A: blue ring, dashed</span><span>B: white ring</span></div>}
          {flags.download && (
            <Menu align="right" label="Download" trigger={<span className="chip-btn"><Icon name="download" size={15} /><span className="tl">Download</span></span>}
              items={[
                { label: `Original file (v${version.number})`, icon: "download", onSelect: () => { window.location.href = `/api/assets/${asset.id}/download?version=${version.number}`; } },
                { label: "Comments (CSV)", icon: "file", onSelect: () => { window.location.href = `/api/assets/${asset.id}/feedback?format=csv`; } },
                { label: "Annotated feedback (PDF)", icon: "page", onSelect: () => { window.location.href = `/api/assets/${asset.id}/feedback?format=pdf`; } },
              ]} />
          )}
          {owner && (
            <label className="btn-ico" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--dim)" }}>
              <Icon name="upload" size={15} />{vidUp !== null ? `Uploading ${vidUp}%` : "New version"}
              <input type="file" hidden accept={latest.mime === "application/pdf" ? "application/pdf" : latest.mime.startsWith("video/") ? "video/mp4,video/quicktime,video/webm" : "image/*"} onChange={newVersion} />
            </label>
          )}
        </div>
        {uploadErr && <p style={{ color: "var(--danger)", margin: "6px 16px 0" }} role="alert">{uploadErr}</p>}
      <div ref={stage} className={`vcanvas ${zoomable ? `zoomable ${tool === "hand" || space || comparing ? "pan" : ""} ${panning ? "panning" : ""}` : ""}`} style={{ position: "relative" }}>
          {flags.watermark && <div className="wm" aria-hidden>{Array.from({ length: 30 }).map((_, i) => <span key={i}>{email}</span>)}</div>}
        {!comparing ? (
          kind === "video" ? (
            <div ref={vbox} className="vidbox">
              <div ref={canvas} className="canvas place vid" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                <video ref={vref} src={src(version)} playsInline preload="metadata" muted={muted} aria-label={asset.name}
                  onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); if (vref.current) setCur(vref.current.currentTime); }}
                  onEnded={() => setPlaying(false)} onSeeked={(e) => setCur(e.currentTarget.currentTime)} onError={() => setVidErr(true)} />
                {overlay(pinned)}
              </div>
              {vidErr ? <p className="pdf-err">Your browser can't play this video (some MOV and HEVC files need a different format). Download the original, or upload an H.264 MP4.</p> : (
                <div className="vctl">
                  <button type="button" className="icon-btn" aria-label={playing ? "Pause" : "Play"} title="Play / pause (Space)" onClick={toggle}>{playing ? "❚❚" : "▶"}</button>
                  <span className="vtime">{timecode(cur)} / {timecode(dur)}</span>
                  <div className="vscrub" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(cur)} tabIndex={0}
                    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e); }} onPointerMove={scrub}>
                    <i style={{ width: `${dur ? Math.min(100, (cur / dur) * 100) : 0}%` }} />
                    {dur > 0 && parents.filter((c) => c.ts != null && (showResolved || !c.completed)).map((c) => (
                      <b key={c.id} className={`${c.completed ? "done" : ""} ${sel === c.id ? "sel" : ""}`} style={{ left: `${Math.min(100, (c.ts! / dur) * 100)}%` }} title={`${timecode(c.ts!)} · ${c.text.slice(0, 60)}`}
                        onPointerDown={(e) => { e.stopPropagation(); vref.current?.pause(); seek(c.ts!); setSel(c.id); }} />
                    ))}
                  </div>
                  <button type="button" className="icon-btn" aria-label="Previous frame" title="Previous frame (←)" onClick={() => { vref.current?.pause(); seek((vref.current?.currentTime ?? 0) - 1 / FPS); }}>‹</button>
                  <button type="button" className="icon-btn" aria-label="Next frame" title="Next frame (→)" onClick={() => { vref.current?.pause(); seek((vref.current?.currentTime ?? 0) + 1 / FPS); }}>›</button>
                  <select aria-label="Speed" value={rate} onChange={(e) => { setRate(+e.target.value); if (vref.current) vref.current.playbackRate = +e.target.value; }}>{[0.5, 1, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}</select>
                  <button type="button" className="icon-btn" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>{muted ? "🔇" : "🔊"}</button>
                  <button type="button" className="icon-btn" aria-label="Full screen" onClick={() => vbox.current?.requestFullscreen?.().catch(() => {})}>⛶</button>
                </div>
              )}
            </div>
          ) : kind === "pdf" ? (
            single.doc ? (
              <PdfPages key={single.doc.proxy.fingerprints[0]} doc={single.doc} comments={parents} showResolved={showResolved} sel={sel} onSel={setSel}
                tool={tool} draft={draft} setDraft={setDraft} num={num} jump={jump} initialPage={initial?.page} onPage={setCurPage} />
            ) : <p className={single.error ? "pdf-err" : "badge"}>{single.error ?? "Loading PDF…"}</p>
          ) : (
            <div ref={zoomer} className="zoomer" style={{ transform: `translate(${vw.x}px, ${vw.y}px) scale(${vw.s})`, ["--inv" as string]: 1 / vw.s }}>
            <div ref={canvas} className="canvas place" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(version)} alt={asset.name} draggable={false} />
              {overlay(anchored)}
            </div>
            </div>
          )
        ) : !kindsMatch ? (
          <p className="badge">A PDF can't be compared with an image. Pick two versions of the same kind.</p>
        ) : pdfCompare ? (
          pdfError ? <p className="pdf-err">{pdfError}</p>
          : sa && sb && docA.doc && docB.doc ? (
            <div className="pdf-wrap">
              <CompareNav page={Math.min(cpage, Math.max(totalPages, 1))} total={totalPages} onPage={setCpage}
                note={`A: ${docA.doc.pages} ${docA.doc.pages === 1 ? "page" : "pages"} · B: ${docB.doc.pages} ${docB.doc.pages === 1 ? "page" : "pages"}`} />
              <Compare {...compareProps} a={sa} b={sb} />
            </div>
          ) : <p className="badge">Loading PDFs…</p>
        ) : sa && sb ? (
          // two pictures: zoom and pan them together; drag anywhere to move, pinch or Ctrl/Cmd+scroll to zoom
          <div ref={zoomer} className="zoomer" style={{ transform: `translate(${vw.x}px, ${vw.y}px) scale(${vw.s})`, ["--inv" as string]: 1 / vw.s, padding: 14 }}
            onPointerDown={cDown} onPointerMove={cMove} onPointerUp={cUp} onPointerCancel={cUp}>
            <Compare {...compareProps} inv={1 / vw.s} a={sa} b={sb} />
          </div>
        ) : null}
      </div>
      </div>

      <aside className="vpanel">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "comments"} onClick={() => setTab("comments")}>Comments{parents.length ? ` (${parents.length})` : ""}</button>
          <button role="tab" aria-selected={tab === "fields"} onClick={() => setTab("fields")}>Fields</button>
        </div>

        {tab === "comments" ? (
          <>
            <div className="ctools">
              <select aria-label="Filter comments" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ padding: "5px 8px" }}>
                <option value="all">All comments</option><option value="open">Open ({openCount})</option><option value="resolved">Resolved</option>
              </select>
              <select aria-label="Sort comments" value={order} onChange={(e) => setOrder(e.target.value as typeof order)} style={{ padding: "5px 8px" }}>
                <option value="old">Oldest first</option><option value="new">Newest first</option>
              </select>
              <input type="search" aria-label="Search comments" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 0, padding: "5px 9px" }} />
            </div>
            <div className="clist" ref={listRef} onScroll={(e) => {
              const el = e.currentTarget, near = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
              atBottom.current = near;
              if (near) setNewBelow(false);
            }}>
              {!comparing ? (
                visible.length ? (() => { let marked = false; return visible.map((c) => { const mark = !marked && threadIsNew(c, comments); if (mark) marked = true; return <div key={c.id}>{mark && <div className="newdiv"><span>New since your last visit</span></div>}{thread(c, comments)}</div>; }); })() : (
                  <div className="cempty">
                    <div className="bubble"><Icon name="comment" size={28} /></div>
                    <strong style={{ color: "var(--text)", display: "block", marginBottom: 4 }}>{parents.length ? "No matching comments" : "No comments – yet"}</strong>
                    {!parents.length && <span>{kind === "pdf" ? "Click a page to drop a pin, or drag with Rectangle." : "Click the image to drop a pin, or drag with Rectangle."}</span>}
                  </div>
                )
              ) : (
                <>{compareSection(va, "A")}{!sameVersion && compareSection(vb, "B")}</>
              )}
              {newBelow && <button className="newbelow" onClick={() => { toBottom(true); setNewBelow(false); }}>New comments <Icon name="chevron-down" size={14} /></button>}
            </div>
            <div className={`composer ${internal && owner && !sel ? "internal" : ""}`}>
              {isVideo && !sel && (
                <label className="badge"><input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} style={{ width: "auto" }} /> Comment at <b className="tc-now">{timecode(lockedTs ?? cur)}</b>{lockedTs !== null ? " (paused here)" : ""}</label>
              )}
              {showPageToggle && (
                <label className="badge"><input type="checkbox" checked={pageOnly} onChange={(e) => setPageOnly(e.target.checked)} style={{ width: "auto" }} /> Attach to page {curPage} (no pin)</label>
              )}
              {ctx && (
                <span className="ctx">{ctx}
                  <button className="icon-btn" aria-label="Clear" style={{ width: 18, height: 18 }} onClick={() => { setSel(null); setDraft(null); setPageOnly(false); setLockedTs(null); }}><Icon name="x" size={12} /></button>
                </span>
              )}
              <textarea rows={3} disabled={comparing && !sel} placeholder={placeholder === "General comment…" ? (internal && owner ? "Internal note: only your team can see this… (type @ to tag)" : "Leave your comment… (type @ to tag someone)") : placeholder} value={text} ref={box}
                onChange={onType}
                onKeyDown={(e) => {
                  if (mention && shown.length) {
                    if (e.key === "ArrowDown") { e.preventDefault(); setMIdx((mIdx + 1) % shown.length); return; }
                    if (e.key === "ArrowUp") { e.preventDefault(); setMIdx((mIdx + shown.length - 1) % shown.length); return; }
                    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(shown[mIdx]); return; }
                    if (e.key === "Escape") { e.preventDefault(); setMention(null); return; }
                  }
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && (text.trim() || files.length)) send();
                }}
                onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } }} />
              {mention && shown.length > 0 && (
                <div className="mention-pop" role="listbox" aria-label="Tag someone">
                  {shown.map((c, i) => <button type="button" key={c.id} role="option" aria-selected={i === mIdx} className={i === mIdx ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); insertMention(c); }}><Avatar url={c.avatarUrl} name={c.label} size={22} />@{c.label}</button>)}
                </div>
              )}
              {files.length > 0 && (
                <div className="attach-chips">
                  {files.map((f, i) => (
                    <span key={i} className="achip" title={f.name}><Icon name={f.type.startsWith("image/") ? "image" : "file"} size={14} /><span className="an">{f.name}</span><span className="badge">{formatBytes(f.size)}</span>
                      <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} style={{ width: 18, height: 18 }} onClick={() => setFiles(files.filter((_, j) => j !== i))}><Icon name="x" size={12} /></button></span>
                  ))}
                </div>
              )}
              {postErr && <span className="err" role="alert" style={{ color: "var(--danger)", fontSize: 12 }}>{postErr}</span>}
              <div className="crow">
                <input ref={filePick} type="file" multiple hidden onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
                <button type="button" className="icon-btn" aria-label="Attach files" title="Attach files" disabled={comparing && !sel} onClick={() => filePick.current?.click()}><Icon name="paperclip" size={18} /></button>
                {owner && !sel && !comparing ? (
                  <div className="seg2" role="group" aria-label="Who can see this comment">
                    <button type="button" aria-pressed={!internal} onClick={() => { setInternal(false); setPicked([]); }}>Public</button>
                    <button type="button" aria-pressed={internal} onClick={() => { setInternal(true); setPicked([]); }}>Internal</button>
                  </div>
                ) : null}
                <span className="badge" style={{ flex: 1, textAlign: "right" }}>{comparing && !sel ? "Select a comment to reply" : internal && owner && !sel ? "Team only" : "⌘↵ to send"}</span>
                <button className="primary btn-ico" disabled={(!text.trim() && !files.length) || sending || (comparing && !sel)} onClick={send}><Icon name="send" size={15} />{sel ? "Reply" : "Comment"}</button>
              </div>
            </div>
          </>
        ) : (
          <div className="fields">
            <dl>
              <div><dt>Status</dt><dd>
                <select aria-label="Status" value={status} onChange={(e) => changeStatus(e.target.value)}>
                  <option value="needs_review">Needs review</option><option value="changes_requested">Changes requested</option><option value="approved">Approved</option>
                </select></dd></div>
              <div><dt>Name</dt><dd>{owner
                ? <input aria-label="Asset name" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                : asset.name}</dd></div>
              <div><dt>Uploaded by</dt><dd>{meta.uploader}</dd></div>
              <div><dt>Date</dt><dd>{when(version.createdAt)}</dd></div>
              <div><dt>Type</dt><dd>{typeLabel}{version.size ? ` · ${formatBytes(version.size)}` : ""}</dd></div>
              <div><dt>Location</dt><dd><a href={`/project/${meta.projectId}`}>{meta.project}</a>{meta.folder ? ` / ${meta.folder}` : ""}</dd></div>
            </dl>
            <div>
              <div className="sect" style={{ paddingTop: 0 }}>Approval</div>
              {approval.pending
                ? <div className="vrow"><span>Waiting for <strong>{approval.pending.mine ? "you" : approval.pending.name}</strong><span className="badge" style={{ display: "block" }}>Asked by {approval.pending.by} · {new Date(approval.pending.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span></span>
                    {owner && <button className="mini" onClick={cancelApproval}>Cancel</button>}</div>
                : <span className="badge">No approval has been requested.</span>}
              {owner && (
                <div className="row" style={{ marginTop: 8 }}>
                  <select aria-label="Ask someone to approve" value={askId} onChange={(e) => setAskId(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
                    <option value="">Ask someone to approve…</option>{askList.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                  <button disabled={!askId} onClick={requestApproval}>Request</button>
                </div>
              )}
              {approval.history.length > 0 && (
                <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
                  {approval.history.map((h, i) => (
                    <div key={i} className="badge" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <span className={`pill ${h.to}`}>{h.to === "approved" ? "Approved" : h.to === "changes_requested" ? "Changes requested" : "Needs review"}</span>
                      <span>{h.system ? "New version started review over" : `by ${h.actor}`}{h.version ? ` · v${h.version}` : ""} · {new Date(h.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <div className="sect" style={{ paddingTop: 0 }}>Versions</div>
              {[...versions].reverse().map((v) => (
                <div key={v.id} className="vrow" style={{ cursor: "pointer", outline: v.id === vid ? "1px solid var(--accent)" : "none" }}
                  onClick={() => { setMode("single"); setVid(v.id); setSel(null); setDraft(null); setCurPage(1); }}>
                  <span><strong>v{v.number}</strong> · {when(v.createdAt)}</span>
                  <span className="badge">{v.comments} {v.comments === 1 ? "comment" : "comments"}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
      {delTarget && (
        <Modal title="Delete this comment?" onClose={() => setDelTarget(null)}>
          <div className="modal-body">
            <p style={{ margin: 0 }}>{(by[vid] ?? []).some((x) => x.parent_id === delTarget.id) ? "Its replies will be deleted with it. " : ""}This can&apos;t be undone.</p>
            {editErr && <span className="err" role="alert">{editErr}</span>}
          </div>
          <div className="modal-foot"><button onClick={() => setDelTarget(null)}>Cancel</button><button className="primary" disabled={busyEdit} onClick={confirmDelete}>Delete</button></div>
        </Modal>
      )}
    </div>
  );
}
