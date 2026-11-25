"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { gradientFor } from "@/lib/format";
import { postPdfThumb, renderPdfThumb } from "@/lib/pdf-thumb";
import { Icon } from "./icons";
import Menu, { type MenuItem } from "./menu";
import Modal from "./modal";
import ProjectDetailsDialog, { type ClientOption } from "./project-details-dialog";
import AssetStatus from "./asset-status";
import ShareDialog from "./share-dialog";
import MembersDialog from "./members-dialog";
import { isVideoFile, timecode, uploadVideo } from "@/lib/video-upload";

type Asset = {
  id: string; name: string; status: string; uploader: string | null; uploaderName: string; awaiting: string | null; date: string; ago: string; versions: number;
  thumb: string | null; mime: string; pages: number | null; duration: number | null; comments: number; open: number; size: number; folderId: string | null;
};
type Folder = { id: string; parentId: string | null; name: string; items: number; assets: number; previews: string[] };
type Node = { id: string; parentId: string | null; name: string; items: number; assets: number };
type Share = { id: string; name: string; enabled: boolean; reviewers: number; assets: number; thumb: string | null };
type Proj = { id: string; name: string; client: string | null; clientId: string | null; description: string | null; cover: string | null; assets: number; reviewers: number | null; isDefault: boolean; archived: boolean };
type Dialog =
  | { kind: "folder" } | { kind: "rename-folder"; f: Folder } | { kind: "rename-asset"; a: Asset } | { kind: "delete-folder"; f: Folder }
  | { kind: "move"; type: "asset" | "folder"; ids: string[] } | { kind: "delete"; ids: string[] } | { kind: "share" };
type Upload = { id: number; name: string; pct: number; state: "up" | "thumb" | "done" | "error"; error?: string };

const STATUS: Record<string, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };
const SORTS = { newest: "Newest", oldest: "Oldest", name: "Name", attention: "Needs attention" } as const;
const SIZES = { s: "Small cards", m: "Medium cards", l: "Large cards" } as const;
const CARD = { s: 190, m: 236, l: 310 } as const;

async function call(url: string, method: string, body?: object) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}

export default function ProjectView(props: {
  project: Proj; projects: { id: string; name: string }[]; tree: Node[]; folderId: string | null; deleted: boolean;
  sort: keyof typeof SORTS; q: string; size: keyof typeof SIZES; owner: boolean; workspace: string; canDownload: boolean; clients: ClientOption[];
  folders: Folder[]; assets: Asset[]; totalSize: string; shares: Share[];
}) {
  const { clients, canDownload, project, projects, tree, folderId, deleted, sort, size, owner, folders, assets, totalSize, shares } = props;
  const router = useRouter();
  const base = `/project/${project.id}`;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [members, setMembers] = useState(false);
  const [searching, setSearching] = useState(!!props.q);
  const [q, setQ] = useState(props.q);
  const picker = useRef<HTMLInputElement>(null);

  // ----- navigation: the URL is the state -----
  function href(patch: Record<string, string | null>) {
    const cur = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
    for (const [k, v] of Object.entries(patch)) (v ? cur.set(k, v) : cur.delete(k));
    const s = cur.toString();
    return s ? `${base}?${s}` : base;
  }
  const go = (patch: Record<string, string | null>) => router.replace(href(patch));

  useEffect(() => { setSel(new Set()); }, [folderId, deleted]);
  useEffect(() => {
    if (q === props.q) return;
    const t = setTimeout(() => go({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- the folder tree on the left -----
  const kids = useMemo(() => { const m = new Map<string | null, Node[]>(); for (const n of tree) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n]); return m; }, [tree]);
  const ancestors = useMemo(() => { const out = new Set<string>(); let cur = tree.find((n) => n.id === folderId); while (cur?.parentId) { out.add(cur.parentId); cur = tree.find((n) => n.id === cur!.parentId); } return out; }, [tree, folderId]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const isOpen = (id: string) => open.has(id) || ancestors.has(id);
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (isOpen(id)) { n.delete(id); } else n.add(id); return n; });

  function TreeRows({ parent, depth }: { parent: string | null; depth: number }) {
    return <>{(kids.get(parent) ?? []).map((f) => {
      const hasKids = (kids.get(f.id) ?? []).length > 0;
      return (
        <div key={f.id}>
          <div className={`tree-row ${folderId === f.id && !deleted ? "on" : ""}`} style={{ paddingLeft: 9 + depth * 16 }} onClick={() => router.push(href({ folder: f.id, view: null, q: null }))}>
            <button className="caret" aria-label={isOpen(f.id) ? "Collapse" : "Expand"} style={{ visibility: hasKids ? "visible" : "hidden" }} onClick={(e) => { e.stopPropagation(); toggle(f.id); }}><Icon name={isOpen(f.id) ? "chevron-down" : "chevron-right"} size={14} /></button>
            <Icon name="folder" size={18} /><span className="tl">{f.name}</span>
          </div>
          {hasKids && isOpen(f.id) && <TreeRows parent={f.id} depth={depth + 1} />}
        </div>
      );
    })}</>;
  }

  // ----- uploads (real progress via XHR; PDFs get a thumbnail rendered here afterwards) -----
  function uploadFiles(files: File[]) {
    if (!owner || deleted || !files.length) return;
    const start = Date.now();
    const items = files.map((f, i) => ({ id: start + i, file: f }));
    setUploads((u) => [...u, ...items.map((it) => ({ id: it.id, name: it.file.name, pct: 0, state: "up" as const }))]);
    const patch = (id: number, p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...p } : x)));
    (async () => {
      for (const it of items) {
        if (isVideoFile(it.file)) {
          const r = await uploadVideo(it.file, { projectId: project.id, folderId: folderId ?? undefined }, (pct, phase) => patch(it.id, { pct, state: phase }));
          if (r.error) patch(it.id, { state: "error", error: r.error }); else { patch(it.id, { state: "done", pct: 100 }); router.refresh(); }
          continue;
        }
        await new Promise<void>((resolve) => {
          const fd = new FormData();
          fd.set("file", it.file); fd.set("projectId", project.id); if (folderId) fd.set("folderId", folderId);
          const x = new XMLHttpRequest();
          x.open("POST", "/api/assets");
          x.upload.onprogress = (e) => e.lengthComputable && patch(it.id, { pct: Math.round((e.loaded / e.total) * 100) });
          x.onerror = () => { patch(it.id, { state: "error", error: "Network error" }); resolve(); };
          x.onload = async () => {
            let d: { id?: string; version?: number; kind?: string; error?: string } = {};
            try { d = JSON.parse(x.responseText); } catch {}
            if (x.status !== 201 || !d.id) { patch(it.id, { state: "error", error: d.error ?? `Upload failed (${x.status})` }); return resolve(); }
            if (d.kind === "pdf") { patch(it.id, { state: "thumb", pct: 100 }); await postPdfThumb(d.id, d.version ?? 1, await renderPdfThumb(it.file)).catch(() => {}); }
            patch(it.id, { state: "done", pct: 100 });
            router.refresh();
            resolve();
          };
          x.send(fd);
        });
      }
    })();
  }

  // ----- dialogs -----
  const close = () => { setDialog(null); setErr(""); setBusy(false); };
  const open_ = (d: Dialog, t = "") => { setText(t); setErr(""); setBusy(false); setDialog(d); };
  async function act(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true); setErr("");
    try { await fn(); after?.(); close(); router.refresh(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  // ----- per-item menus (owners) -----
  const assetMenu = (a: Asset): MenuItem[] => deleted
    ? [{ label: "Restore", icon: "restore", onSelect: () => act(() => call(`/api/assets/${a.id}/restore`, "POST")) }]
    : [
      { label: "Open", icon: "arrow", onSelect: () => router.push(`/asset/${a.id}`) },
      { label: "Rename", icon: "edit", onSelect: () => open_({ kind: "rename-asset", a }, a.name) },
      { label: "Move to…", icon: "move", onSelect: () => open_({ kind: "move", type: "asset", ids: [a.id] }) },
      { label: "Use as project cover", icon: "image", disabled: !a.thumb, onSelect: () => act(() => call(`/api/projects/${project.id}`, "PATCH", { coverAssetId: a.id })) },
      { divider: true },
      { label: "Delete", icon: "trash", danger: true, onSelect: () => open_({ kind: "delete", ids: [a.id] }) },
    ];
  const folderMenu = (f: Folder): MenuItem[] => [
    { label: "Open", icon: "arrow", onSelect: () => router.push(href({ folder: f.id, view: null, q: null })) },
    { label: "Rename", icon: "edit", onSelect: () => open_({ kind: "rename-folder", f }, f.name) },
    { label: "Move to…", icon: "move", onSelect: () => open_({ kind: "move", type: "folder", ids: [f.id] }) },
    { divider: true },
    { label: "Delete", icon: "trash", danger: true, onSelect: () => open_({ kind: "delete-folder", f }) },
  ];

  const toggleSel = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = assets.length > 0 && assets.every((a) => sel.has(a.id));
  const selecting = sel.size > 0;
  const swatch = (n: string) => ({ background: gradientFor(n) });
  const total = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  return (
    <div className="proj"
      onDragOver={(e) => { if (owner && !deleted && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); uploadFiles([...e.dataTransfer.files]); }}>

      {/* ---------------- left panel ---------------- */}
      <aside className="sidepanel" aria-label="Project navigation">
        <div className="sp-head">
          <span className="mini-cover" style={project.cover ? undefined : swatch(project.name)}>{/* eslint-disable-next-line @next/next/no-img-element */}{project.cover && <img src={`/api/files/${project.cover}`} alt="" />}</span>
          <div style={{ flex: 1, minWidth: 0 }}><strong>{project.name}</strong><span className="badge">{project.client ? `${project.client} · ` : ""}{owner ? total(project.reviewers ?? 0, "reviewer") : total(project.assets, "asset")}</span></div>
          {owner && <button className="icon-btn" aria-label="Edit project details" title="Edit project details" onClick={() => setEditing(true)}><Icon name="edit" size={16} /></button>}
          <Menu align="right" label="Switch project" trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="chevron-updown" size={17} /></span>}
            items={[{ label: "All Projects", icon: "home", onSelect: () => router.push("/") }, { divider: true }, ...projects.map((p) => ({ label: p.name, checked: p.id === project.id, onSelect: () => router.push(`/project/${p.id}`) }))]} />
        </div>
        {project.archived && <div style={{ margin: "14px 14px 10px" }}><span className="status-pill">Archived</span></div>}
        {project.description && <p className="badge" style={{ margin: "0 14px 8px", whiteSpace: "pre-wrap" }}>{project.description}</p>}
        <div className="sp-scroll">
          <div className={`tree-row ${!folderId && !deleted ? "on" : ""}`} onClick={() => router.push(href({ folder: null, view: null, q: null }))}>
            <span className="caret" style={{ visibility: "hidden" }}><Icon name="chevron-right" size={14} /></span>
            <Icon name="assets" size={18} /><span className="tl">Assets</span>
            {owner && <Menu align="right" label="Add to project" trigger={<span className="icon-btn" style={{ width: 24, height: 24, pointerEvents: "none" }}><Icon name="plus" size={16} /></span>}
              items={[{ label: "Upload files", icon: "upload", onSelect: () => picker.current?.click() }, { label: "New folder", icon: "folder-plus", onSelect: () => open_({ kind: "folder" }) }]} />}
          </div>
          <TreeRows parent={null} depth={1} />
          {owner && (
            <div className={`tree-row ${deleted ? "on" : ""}`} onClick={() => router.push(href({ view: "deleted", folder: null, q: null }))}>
              <span className="caret" style={{ visibility: "hidden" }}><Icon name="chevron-right" size={14} /></span><Icon name="trash" size={18} /><span className="tl">Recently Deleted</span>
            </div>
          )}
          {owner && (
            <>
              <div className="sp-sec"><span>Share Links</span>
                <button className="icon-btn" aria-label="New share link" style={{ width: 26, height: 26 }} onClick={() => open_({ kind: "share" })}><Icon name="plus" size={16} /></button></div>
              <button className="sl-row" onClick={() => open_({ kind: "share" })}><span className="sl-thumb"><Icon name="list" size={16} /></span><span className="sl-t">All Share Links ({shares.length})</span></button>
              {shares.slice(0, 8).map((s) => (
                <button key={s.id} className={`sl-row ${s.enabled ? "" : "off"}`} onClick={() => open_({ kind: "share" })} title={s.enabled ? undefined : "Turned off"}>
                  <span className="sl-thumb" style={s.thumb ? undefined : swatch(s.name)}>{/* eslint-disable-next-line @next/next/no-img-element */}{s.thumb && <img src={`/api/files/${s.thumb}`} alt="" />}</span>
                  <span className="sl-t">{s.name}</span></button>
              ))}
            </>
          )}
        </div>
      </aside>

      {/* ---------------- main ---------------- */}
      <section className={`pmain ${dragging ? "dragover" : ""}`}>
        <div className="ptoolbar">
          <Menu label="Card size" trigger={<span className="chip-btn"><Icon name="grid" size={18} /><b>Appearance</b></span>}
            items={(Object.keys(SIZES) as (keyof typeof SIZES)[]).map((k) => ({ label: SIZES[k], checked: size === k, onSelect: () => go({ size: k === "m" ? null : k }) }))} />
          <Menu label="Sort assets" trigger={<span className="chip-btn"><Icon name="sort" size={18} />Sorted by <b>{SORTS[sort]}</b></span>}
            items={(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => ({ label: SORTS[k], checked: sort === k, onSelect: () => go({ sort: k === "newest" ? null : k }) }))} />
          {searching
            ? <input autoFocus type="search" aria-label="Search this project" placeholder="Search this folder" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => { if (!q) setSearching(false); }} style={{ width: 220 }} />
            : <button className="icon-btn" aria-label="Search this folder" onClick={() => setSearching(true)}><Icon name="search" size={19} /></button>}
          {owner && !deleted && (
            <Menu label="Add" trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="plus" size={20} /></span>}
              items={[{ label: "Upload files", icon: "upload", onSelect: () => picker.current?.click() }, { label: "New folder", icon: "folder-plus", onSelect: () => open_({ kind: "folder" }) }]} />
          )}
          <span className="spacer" />
          {canDownload && !deleted && (
            <Menu align="right" label="Download" trigger={<span className="chip-btn"><Icon name="download" size={16} />Download</span>}
              items={[
                { label: folderId ? "Download this folder (zip)" : "Download everything (zip)", icon: "download", onSelect: () => { window.location.href = `/api/download/zip?project=${project.id}${folderId ? `&folder=${folderId}` : ""}`; } },
                { label: "Export all comments (CSV)", icon: "file", onSelect: () => { window.location.href = `/api/projects/${project.id}/feedback`; } },
              ]} />
          )}
          {owner && <button className="members" title="People with access" aria-label="People with access" onClick={() => setMembers(true)}><Icon name="users" size={16} />{project.reviewers ?? 0}<span style={{ marginLeft: 6 }}>People</span></button>}
          {owner && !deleted && <button className="primary btn-ico" onClick={() => open_({ kind: "share" })}><Icon name="share" size={16} />Share</button>}
        </div>

        <div className="pscroll">
          {deleted && <p className="badge" style={{ margin: "6px 0 0" }}>Deleted assets are hidden from everyone but owners. Restore one to bring it back, with its comments and versions.</p>}

          {folders.length > 0 && (
            <>
              <div className="sec-head"><b>{total(folders.length, "Folder")}</b></div>
              <div className="fgrid">
                {folders.map((f) => (
                  <div key={f.id} className="fcard">
                    <div className="fbody">
                      <Link href={href({ folder: f.id, view: null, q: null })} aria-label={`Open folder ${f.name}`}>
                        <div className={`fprev ${f.previews.length <= 1 ? "one" : ""}`}>
                          {f.previews.length === 0 && <span className="e"><Icon name="folder" size={30} /></span>}
                          {f.previews.map((t) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={t} src={`/api/files/${t}`} alt="" loading="lazy" />)}
                        </div>
                      </Link>
                      <div className="fmeta">
                        <Link href={href({ folder: f.id, view: null, q: null })} style={{ minWidth: 0 }}><strong>{f.name}</strong><span>{total(f.items, "Item")}</span></Link>
                        {owner && <Menu align="right" label={`Actions for ${f.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={folderMenu(f)} />}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {assets.length > 0 && (
            <>
              <div className="sec-head">
                {owner && !deleted && <button className="acheck" style={{ position: "static", opacity: 1, borderColor: "var(--line-2)", background: allSelected ? "var(--accent)" : "transparent", color: "var(--on-accent)" }} aria-pressed={allSelected} aria-label="Select all" onClick={() => setSel(allSelected ? new Set() : new Set(assets.map((a) => a.id)))}>{allSelected && <Icon name="check" size={14} />}</button>}
                <b>{total(assets.length, "Asset")}</b>{totalSize !== "0 KB" && <span>• {totalSize}</span>}
              </div>
              <div className={`agrid ${selecting ? "selecting" : ""}`} style={{ ["--card" as string]: `${CARD[size]}px` }}>
                {assets.map((a) => (
                  <div key={a.id} className={`acard ${sel.has(a.id) ? "sel" : ""}`}>
                    {owner && !deleted && <button className="acheck" aria-pressed={sel.has(a.id)} aria-label={`Select ${a.name}`} onClick={() => toggleSel(a.id)}>{sel.has(a.id) && <Icon name="check" size={14} />}</button>}
                    <Link href={`/asset/${a.id}`} className="athumb" aria-label={`Open ${a.name}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {a.thumb ? <img src={`/api/files/${a.thumb}`} alt="" loading="lazy" /> : <span className="ph">{a.mime === "application/pdf" ? "PDF" : a.mime.startsWith("video/") ? "VIDEO" : "IMAGE"}</span>}
                      <span className="athumb-bar"><span><Icon name="comment" size={14} />{a.comments}</span><span>{a.mime === "application/pdf" ? `PDF · ${a.pages ?? "?"} p` : a.mime.startsWith("video/") ? `${a.duration ? `${timecode(a.duration)} · ` : ""}v${a.versions}` : `v${a.versions}`}{a.mime === "application/pdf" && a.versions > 1 ? ` · v${a.versions}` : ""}</span></span>
                    </Link>
                    <div className="ameta">
                      <Link href={`/asset/${a.id}`} className="an"><strong title={a.name}>{a.name}</strong><div className="au">{a.uploaderName} • {a.date}</div></Link>
                      {owner && <Menu align="right" label={`Actions for ${a.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={assetMenu(a)} />}
                    </div>
                    <div className="astatus"><AssetStatus id={a.id} status={a.status} disabled={deleted} />{a.awaiting && <span className="pill awaiting" style={{ marginLeft: 6 }} title="Approval requested">Awaiting {a.awaiting}</span>}{a.open > 0 && <span className="pill" style={{ marginLeft: 6 }}>{a.open} open</span>}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {folders.length === 0 && assets.length === 0 && (
            owner && !deleted && !props.q ? (
              <div className="dropzone">
                <h2>Drop files here</h2><p>Images and PDFs up to 25 MB. You can also create folders to keep things organised.</p>
                <div className="row" style={{ justifyContent: "center", marginTop: 14 }}>
                  <button className="primary btn-ico" onClick={() => picker.current?.click()}><Icon name="upload" size={16} />Upload files</button>
                  <button className="btn-ico" onClick={() => open_({ kind: "folder" })}><Icon name="folder-plus" size={16} />New folder</button>
                </div>
              </div>
            ) : <div className="empty"><h2>{props.q ? "No matches" : deleted ? "Nothing deleted" : "Nothing here yet"}</h2><p>{props.q ? `Nothing in this folder matches “${props.q}”.` : deleted ? "Deleted assets appear here." : "Files will appear here when they're added."}</p></div>
          )}
        </div>

        {selecting && owner && (
          <div className="selbar" role="toolbar" aria-label="Selection actions">
            <strong>{sel.size} selected</strong>
            <button className="btn-ico" onClick={() => open_({ kind: "share" })}><Icon name="share" size={15} />Share</button>
            <button className="btn-ico" onClick={() => { window.location.href = `/api/download/zip?ids=${[...sel].join(",")}`; }}><Icon name="download" size={15} />Download</button>
            <button className="btn-ico" onClick={() => open_({ kind: "move", type: "asset", ids: [...sel] })}><Icon name="move" size={15} />Move</button>
            <button className="btn-ico danger" onClick={() => open_({ kind: "delete", ids: [...sel] })}><Icon name="trash" size={15} />Delete</button>
            <button className="icon-btn" aria-label="Clear selection" onClick={() => setSel(new Set())}><Icon name="x" size={16} /></button>
          </div>
        )}
      </section>

      <input ref={picker} type="file" multiple hidden accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,video/mp4,video/quicktime,video/webm" onChange={(e) => { uploadFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />

      {uploads.length > 0 && (
        <div className="tray" role="status" aria-live="polite">
          <h3 className="row" style={{ justifyContent: "space-between" }}>{uploads.every((u) => u.state === "done" || u.state === "error") ? "Uploads finished" : "Uploading…"}
            {uploads.every((u) => u.state === "done" || u.state === "error") && <button className="icon-btn" aria-label="Dismiss" onClick={() => setUploads([])}><Icon name="x" size={15} /></button>}</h3>
          <div style={{ maxHeight: 220, overflow: "auto" }}>
            {uploads.map((u) => (
              <div key={u.id} className="tray-row"><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
                {u.state === "error" ? <span className="err">{u.error}</span> : <><div className="bar"><i style={{ width: `${u.pct}%` }} /></div>
                  <span className="badge">{u.state === "done" ? "Done" : u.state === "thumb" ? "Making thumbnail…" : `${u.pct}%`}</span></>}</div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- dialogs ---------------- */}
      {members && <MembersDialog projectId={project.id} projectName={project.name} onClose={() => setMembers(false)} onChanged={() => router.refresh()} />}
      {editing && <ProjectDetailsDialog project={{ id: project.id, name: project.name, clientId: project.clientId, description: project.description }} clients={clients} onClose={() => setEditing(false)} />}
      {dialog && (dialog.kind === "folder" || dialog.kind === "rename-folder" || dialog.kind === "rename-asset") && (
        <Modal title={dialog.kind === "folder" ? "New folder" : dialog.kind === "rename-folder" ? "Rename folder" : "Rename asset"} onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); act(() => dialog.kind === "folder" ? call(`/api/projects/${project.id}/folders`, "POST", { name: text, parentId: folderId }) : dialog.kind === "rename-folder" ? call(`/api/folders/${dialog.f.id}`, "PATCH", { name: text }) : call(`/api/assets/${dialog.a.id}`, "PATCH", { name: text })); }}>
            <div className="modal-body"><label className="field"><span>Name</span><input value={text} maxLength={dialog.kind === "rename-asset" ? 200 : 120} onChange={(e) => setText(e.target.value)} /></label>{err && <span className="err" role="alert">{err}</span>}</div>
            <div className="modal-foot"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!text.trim() || busy}>{dialog.kind === "folder" ? "Create folder" : "Save"}</button></div>
          </form>
        </Modal>
      )}
      {dialog?.kind === "delete" && (
        <Modal title={`Delete ${total(dialog.ids.length, "asset")}?`} onClose={close}>
          <p style={{ margin: 0 }} className="muted">{dialog.ids.length === 1 ? "It" : "They"} will move to Recently Deleted, disappear for reviewers, and can be restored at any time.</p>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="modal-foot"><button onClick={close}>Cancel</button><button className="primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} disabled={busy} onClick={() => act(async () => { for (const id of dialog.ids) await call(`/api/assets/${id}`, "DELETE"); }, () => setSel(new Set()))}>Delete</button></div>
        </Modal>
      )}
      {dialog?.kind === "delete-folder" && (
        <Modal title={`Delete folder “${dialog.f.name}”?`} onClose={close}>
          <p style={{ margin: 0 }} className="muted">{dialog.f.items ? "Only empty folders can be deleted. Move or delete what's inside first." : "This folder is empty and will be removed."}</p>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="modal-foot"><button onClick={close}>Cancel</button><button className="primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} disabled={busy || dialog.f.items > 0} onClick={() => act(() => call(`/api/folders/${dialog.f.id}`, "DELETE"))}>Delete folder</button></div>
        </Modal>
      )}
      {dialog?.kind === "move" && <MoveDialog dialog={dialog} projects={projects} current={project.id} tree={tree} err={err} busy={busy} onClose={close}
        onMove={(pid, fid) => act(async () => { for (const id of dialog.ids) await (dialog.type === "asset" ? call(`/api/assets/${id}`, "PATCH", { projectId: pid, folderId: fid }) : call(`/api/folders/${id}`, "PATCH", { parentId: fid })); }, () => setSel(new Set()))} />}
      {dialog?.kind === "share" && (
        <ShareDialog title="Share" source={{ project: project.id }} defaultName={`${project.name} review`} onClose={close} onChanged={() => router.refresh()}
          scopes={[
            ...(sel.size ? [{ label: "Selected assets only", ids: [...sel] }] : []),
            ...(folderId ? [{ label: "This folder and its subfolders (new files included automatically)", ids: assets.map((a) => a.id), scope: { type: "folder" as const, id: folderId } }] : []),
            { label: "Entire project (new files included automatically)", ids: assets.map((a) => a.id), scope: { type: "project" as const, id: project.id } },
          ]} />
      )}
    </div>
  );
}

function MoveDialog({ dialog, projects, current, tree, err, busy, onClose, onMove }: {
  dialog: { type: "asset" | "folder"; ids: string[] }; projects: { id: string; name: string }[]; current: string; tree: Node[];
  err: string; busy: boolean; onClose: () => void; onMove: (projectId: string, folderId: string | null) => void;
}) {
  const [pid, setPid] = useState(current);
  const [fid, setFid] = useState<string>("");
  const [nodes, setNodes] = useState<Node[]>(tree);
  useEffect(() => { // folders of whichever project is chosen
    if (pid === current) { setNodes(tree); return; }
    fetch(`/api/projects/${pid}/tree`).then((r) => (r.ok ? r.json() : [])).then(setNodes);
    setFid("");
  }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps
  const exclude = dialog.type === "folder" ? new Set(dialog.ids) : new Set<string>();
  // a folder can't be moved into itself or its own descendants
  for (let i = 0; i < 20; i++) for (const n of nodes) if (n.parentId && exclude.has(n.parentId)) exclude.add(n.id);
  const options = nodes.filter((n) => !exclude.has(n.id));
  const label = (n: Node): string => { const p = nodes.find((x) => x.id === n.parentId); return p ? `${label(p)} / ${n.name}` : n.name; };
  return (
    <Modal title={dialog.type === "folder" ? "Move folder" : `Move ${dialog.ids.length} ${dialog.ids.length === 1 ? "asset" : "assets"}`} onClose={onClose}>
      <div className="modal-body">
        {dialog.type === "asset" && <label className="field"><span>Project</span><select value={pid} onChange={(e) => setPid(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <label className="field"><span>Folder</span><select value={fid} onChange={(e) => setFid(e.target.value)}><option value="">(Project root)</option>{options.map((n) => <option key={n.id} value={n.id}>{label(n)}</option>)}</select></label>
        {err && <span className="err" role="alert">{err}</span>}
      </div>
      <div className="modal-foot"><button onClick={onClose}>Cancel</button><button className="primary" disabled={busy} onClick={() => onMove(pid, fid || null)}>Move</button></div>
    </Modal>
  );
}
