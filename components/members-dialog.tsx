"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./icons";
import Modal from "./modal";

type Member = { email: string; name: string | null; status: string; direct: boolean; via: string[] };
type Person = { id: string; email: string; name: string | null; role: string; status: string };

async function call(url: string, method: string, body?: object) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}
const parse = (s: string) => s.split(/[\s,;]+/).filter(Boolean);

// Who can see this project. Add existing clients with one click, or type new email addresses.
export default function MembersDialog({ projectId, projectName, onClose, onChanged }: { projectId: string; projectName: string; onClose: () => void; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, p] = await Promise.all([call(`/api/projects/${projectId}/members`, "GET"), call("/api/people", "GET")]);
      setMembers(m); setPeople(p);
    } catch (e) { setErr((e as Error).message); setMembers([]); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<void>) => { setErr(""); setBusy(true); try { await fn(); await load(); onChanged(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const add = (emails: string[]) => run(async () => { await call(`/api/projects/${projectId}/members`, "POST", { emails }); setText(""); });

  const have = new Set((members ?? []).map((m) => m.email));
  const needle = q.trim().toLowerCase();
  const candidates = people.filter((p) => p.role === "client" && p.status !== "disabled" && !have.has(p.email) && (!needle || p.email.includes(needle) || (p.name ?? "").toLowerCase().includes(needle)));
  const team = people.filter((p) => p.role !== "client" && p.status !== "disabled");

  return (
    <Modal title={`People on “${projectName}”`} onClose={onClose} width={560}>
      <div className="modal-body">
        {members === null && <span className="muted">Loading…</span>}
        {members && (
          <div style={{ display: "grid", gap: 6 }}>
            <strong style={{ fontSize: 13 }}>Clients with access ({members.length})</strong>
            {members.length === 0 && <span className="badge">No clients yet. Add someone below.</span>}
            {members.map((m) => (
              <div key={m.email} className="vrow" style={{ marginBottom: 0 }}>
                <span style={{ minWidth: 0 }}>
                  <strong>{m.name || m.email}</strong>{m.name && <span className="badge"> {m.email}</span>}
                  {m.status === "invited" && <span className="status-pill invited" style={{ marginLeft: 8 }}>Invited</span>}
                  {!m.direct && <span className="badge" style={{ display: "block" }}>Through share link{m.via.length > 1 ? "s" : ""}: {m.via.join(", ")}</span>}
                </span>
                {m.direct
                  ? <button className="icon-btn" aria-label={`Remove ${m.email}`} disabled={busy} onClick={() => run(async () => { await call(`/api/projects/${projectId}/members`, "DELETE", { email: m.email }); })}><Icon name="x" size={16} /></button>
                  : <span className="badge">Manage in Share Links</span>}
              </div>
            ))}
          </div>
        )}

        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12, display: "grid", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>Add people</strong>
          {people.some((p) => p.role === "client" && !have.has(p.email)) && (
            <>
              <input placeholder="Search your clients" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clients" />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 110, overflow: "auto" }}>
                {candidates.map((p) => <button key={p.id} className="achip" disabled={busy} onClick={() => add([p.email])} title={p.email}><Icon name="plus" size={13} />{p.name || p.email}</button>)}
                {candidates.length === 0 && <span className="badge">No matching clients. Type their email below to invite them.</span>}
              </div>
            </>
          )}
          <form className="linkbox" onSubmit={(e) => { e.preventDefault(); const em = parse(text); if (em.length) add(em); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="New emails, separated by commas" aria-label="Email addresses" />
            <button className="primary" disabled={busy || !parse(text).length}>Add &amp; invite</button>
          </form>
          <span className="badge">They see everything in this project, including files added later. People without an account get an email to set a password.</span>
        </div>
        <span className="badge">Team members ({team.length}) can already see every project.</span>
        {err && <span className="err" role="alert">{err}</span>}
      </div>
    </Modal>
  );
}
