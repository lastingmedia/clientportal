"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./icons";
import Modal from "./modal";

type Share = { id: string; name: string; allowDownload?: boolean; watermark?: boolean; expires_at?: number | null; scope_type?: string | null; scopeName?: string | null; enabled: boolean; reviewers: string[]; assets: { id: string; name: string }[] };
export type ShareScope = { label: string; ids: string[]; scope?: { type: "folder" | "project"; id: string } };

async function call(url: string, method: string, body?: object) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Request failed");
  return d;
}
const endOfDay = (ymd: string) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999).getTime() + 1; };
const parse = (s: string) => s.split(/[\s,;]+/).filter(Boolean);

// Manage who can review: existing share links (turn off, add/remove reviewers, copy) and create new ones.
export default function ShareDialog({ title = "Share", source, scopes, defaultName, onClose, onChanged }: {
  title?: string;
  source: { asset: string } | { project: string };
  scopes: ShareScope[]; // what a NEW share can contain
  defaultName: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [scope, setScope] = useState(0);
  const [name, setName] = useState(defaultName);
  const [emails, setEmails] = useState("");
  const [add, setAdd] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowDl, setAllowDl] = useState(true);
  const [wm, setWm] = useState(false);
  const [expires, setExpires] = useState(""); // yyyy-mm-dd, empty = never

  const query = "asset" in source ? `asset=${source.asset}` : `project=${source.project}`;
  const load = useCallback(async () => {
    try { setShares(await call(`/api/shares?${query}`, "GET")); } catch (e) { setErr((e as Error).message); setShares([]); }
  }, [query]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => { setErr(""); setBusy(true); try { await fn(); await load(); onChanged?.(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const chosen = scopes[scope];

  return (
    <Modal title={title} onClose={onClose} width={560}>
      <div className="modal-body">
        {shares === null && <span className="muted">Loading…</span>}
        {shares && shares.length > 0 && (
          <div style={{ display: "grid", gap: 10 }}>
            {shares.map((s) => (
              <div key={s.id} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 11, display: "grid", gap: 7, opacity: s.enabled ? 1 : 0.6 }}>
                <div className="row"><strong style={{ flex: 1 }}>{s.name}</strong><span className="badge">{s.scope_type ? `Auto · ${s.scope_type === "project" ? "whole project" : "folder"}${s.scopeName ? ` “${s.scopeName}”` : ""} · ` : ""}{s.assets.length} {s.assets.length === 1 ? "asset" : "assets"}</span>
                  <button disabled={busy} onClick={() => run(() => call(`/api/shares/${s.id}`, "PATCH", { enabled: !s.enabled }))}>{s.enabled ? "Turn off" : "Turn on"}</button>
                  <button onClick={async () => { try { await navigator.clipboard.writeText(`${location.origin}/share/${s.id}`); setCopied(s.id); setTimeout(() => setCopied(""), 1500); } catch {} }}>{copied === s.id ? "Copied" : "Copy link"}</button></div>
                <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
                  <label className="badge row" style={{ gap: 6, cursor: "pointer" }}><input type="checkbox" style={{ width: "auto" }} checked={s.allowDownload !== false} disabled={busy} onChange={(e) => run(() => call(`/api/shares/${s.id}`, "PATCH", { allowDownload: e.target.checked }))} />Allow downloads</label>
                  <label className="badge row" style={{ gap: 6, cursor: "pointer" }}><input type="checkbox" style={{ width: "auto" }} checked={!!s.watermark} disabled={busy} onChange={(e) => run(() => call(`/api/shares/${s.id}`, "PATCH", { watermark: e.target.checked }))} />Watermark</label>
                  <label className="badge row" style={{ gap: 6 }}>Expires
                    <input type="date" style={{ width: "auto", padding: "2px 6px" }} min={new Date().toISOString().slice(0, 10)} disabled={busy}
                      value={s.expires_at ? new Date(s.expires_at - 1).toLocaleDateString("en-CA") : ""}
                      onChange={(e) => run(() => call(`/api/shares/${s.id}`, "PATCH", { expiresAt: e.target.value ? endOfDay(e.target.value) : null }))} /></label>
                </div>
                <div className="row">{s.reviewers.map((r) => (
                  <span key={r} className="pill" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{r}
                    <button aria-label={`Remove ${r}`} className="icon-btn" style={{ width: 18, height: 18 }} onClick={() => run(() => call(`/api/shares/${s.id}`, "PATCH", { removeEmails: [r] }))}><Icon name="x" size={12} /></button></span>
                ))}{s.reviewers.length === 0 && <span className="badge">No reviewers yet</span>}</div>
                <div className="row">
                  <input style={{ flex: 1, minWidth: 160 }} placeholder="Add reviewer emails" value={add[s.id] ?? ""} onChange={(e) => setAdd({ ...add, [s.id]: e.target.value })} />
                  <button disabled={busy || !parse(add[s.id] ?? "").length} onClick={() => run(async () => { await call(`/api/shares/${s.id}`, "PATCH", { addEmails: parse(add[s.id]) }); setAdd({ ...add, [s.id]: "" }); })}>Invite</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {chosen && (
          <form style={{ display: "grid", gap: 10, borderTop: shares && shares.length ? "1px solid var(--line)" : 0, paddingTop: shares && shares.length ? 12 : 0 }}
            onSubmit={(e) => { e.preventDefault(); run(async () => { await call("/api/shares", "POST", { name, assetIds: chosen.scope ? [] : chosen.ids.slice(0, 100), scope: chosen.scope, emails: parse(emails), allowDownload: allowDl, watermark: wm, expiresAt: expires ? endOfDay(expires) : undefined }); setEmails(""); }); }}>
            <strong>New share link</strong>
            {scopes.length > 1 && (
              <label className="field"><span>What to share</span>
                <select value={scope} onChange={(e) => setScope(Number(e.target.value))}>{scopes.map((s, i) => <option key={i} value={i}>{s.label}{s.scope ? "" : ` (${s.ids.length})`}</option>)}</select></label>
            )}
            {scopes.length === 1 && <span className="badge">{chosen.label}{chosen.scope ? "" : ` (${chosen.ids.length})`}</span>}
            {chosen.scope && <span className="badge">Files added or moved here later are shared automatically.</span>}
            {!chosen.scope && chosen.ids.length > 100 && <span className="badge err">Only the first 100 assets can go in one share link.</span>}
            <label className="field"><span>Name</span><input value={name} maxLength={175} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field"><span>Reviewer emails (comma or space separated)</span><input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="client@example.com, editor@example.com" /></label>
            <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
              <label className="badge row" style={{ gap: 6, cursor: "pointer" }}><input type="checkbox" style={{ width: "auto" }} checked={allowDl} onChange={(e) => setAllowDl(e.target.checked)} />Allow downloads</label>
              <label className="badge row" style={{ gap: 6, cursor: "pointer" }}><input type="checkbox" style={{ width: "auto" }} checked={wm} onChange={(e) => setWm(e.target.checked)} />Watermark with the viewer&apos;s email</label>
              <label className="badge row" style={{ gap: 6 }}>Expires <input type="date" style={{ width: "auto", padding: "2px 6px" }} min={new Date().toISOString().slice(0, 10)} value={expires} onChange={(e) => setExpires(e.target.value)} /></label>
            </div>
            <span className="badge">Turning downloads off removes the download buttons; people can still see the file on screen. The watermark is a visible overlay, a deterrent rather than a lock.</span>
            <span className="badge">Reviewers sign in with their email and password. New addresses get a client account and an invitation to set a password.</span>
            <div className="modal-foot" style={{ marginTop: 0 }}><button className="primary" disabled={busy || !name.trim() || !parse(emails).length || (!chosen.scope && !chosen.ids.length)}>Create &amp; invite</button></div>
          </form>
        )}
        {err && <span className="err" role="alert">{err}</span>}
      </div>
    </Modal>
  );
}
