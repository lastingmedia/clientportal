"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./icons";
import Menu from "./menu";
import ClientDialog from "./client-dialog";
import ClientCard from "./client-card";
import ProjectCard, { type P } from "./project-card";
import ProjectDetailsDialog, { type ClientOption } from "./project-details-dialog";

export type ClientSummary = { id: string; name: string; internal: boolean; archived: boolean; projects: number; people: number; logoUrl: string | null; clientType: string; services: string[]; updatedAt: number; updated: string };
const FILTERS = { active: "Active", archived: "Archived", all: "All" } as const;
const SORTS = { name: "Name", updated: "Recently updated", created: "Recently created" } as const;

export default function ProjectsView({ projects, clients, filter, sort, view, owner, workspace }: { projects: P[]; clients: ClientSummary[]; filter: keyof typeof FILTERS; sort: keyof typeof SORTS; view: "grid" | "list"; owner: boolean; workspace: string }) {
  const router = useRouter();
  const noun = owner && view === "grid" ? "Clients" : "Projects";
  const [dialog, setDialog] = useState<null | { kind: "project"; clientId?: string } | { kind: "edit"; p: P } | { kind: "client" }>(null);

  // the URL is the state, so a view can be bookmarked or shared
  function go(patch: Record<string, string | null>) {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    const qs = p.toString();
    router.replace(qs ? `/?${qs}` : "/");
  }
  async function call(url: string, method: string, body: object) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error ?? "Something went wrong");
    return d;
  }
  const menuFor = (p: P) => [
    { label: "Open", icon: "arrow" as const, onSelect: () => router.push(`/project/${p.id}`) },
    ...(owner ? [{ label: "Edit details", icon: "edit" as const, onSelect: () => setDialog({ kind: "edit", p }) }] : []),
    ...(owner ? [
      { divider: true as const },
      { label: p.archived ? "Unarchive" : "Archive", icon: p.archived ? ("restore" as const) : ("archive" as const), onSelect: async () => { await call(`/api/projects/${p.id}`, "PATCH", { archived: !p.archived }); router.refresh(); } },
    ] : []),
  ];

  // the team's grid is one card per client; a client's person sees their projects, headed by their own client's name
  const clientCards = clients
    .filter((c) => (filter === "active" ? !c.archived : filter === "archived" ? c.archived : true))
    .sort((a, b) => Number(a.internal) - Number(b.internal) || (sort === "updated" ? b.updatedAt - a.updatedAt : a.name.localeCompare(b.name, undefined, { sensitivity: "base" })));
  const sections = [...new Set(projects.map((p) => p.client ?? ""))].map((name) => ({ key: name || "shared", title: name || (projects.some((p) => p.client) ? "Shared with you" : ""), list: projects.filter((p) => (p.client ?? "") === name) }));
  const options: ClientOption[] = clients.map((c) => ({ id: c.id, name: c.name, internal: c.internal, people: c.people }));

  return (
    <>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Layout">
          <button aria-pressed={view === "grid"} aria-label="Grid view" onClick={() => go({ view: null })}><Icon name="grid" size={18} /></button>
          <button aria-pressed={view === "list"} aria-label="List view" onClick={() => go({ view: "list" })}><Icon name="list" size={18} /></button>
        </div>
        <Menu label="Filter" trigger={<span className="chip-btn"><Icon name="filter" size={18} />Filtered by <b>{FILTERS[filter]} {noun}</b></span>}
          items={(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => ({ label: FILTERS[k], checked: filter === k, onSelect: () => go({ filter: k === "active" ? null : k }) }))} />
        <Menu label="Sort" trigger={<span className="chip-btn"><Icon name="sort" size={18} />Sorted by <b>{SORTS[sort]}</b></span>}
          items={(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => ({ label: SORTS[k], checked: sort === k, onSelect: () => go({ sort: k === "name" ? null : k }) }))} />
        <span className="spacer" />
        {owner && <button className="btn-ico" onClick={() => setDialog({ kind: "client" })}><Icon name="users" size={17} />New Client</button>}
        {owner && <button className="primary btn-ico" onClick={() => setDialog({ kind: "project" })}><Icon name="plus" size={17} />New Project</button>}
      </div>

      {projects.length === 0 && !owner && (
        <div className="empty"><h2>Nothing shared with you yet</h2><p>When someone invites you to review something, it will show up here.</p></div>
      )}

      {view === "grid" && owner && (
        <div className="cgrid">
          {clientCards.map((c) => <ClientCard key={c.id} c={c} items={[
            { label: "Open client", icon: "arrow", onSelect: () => router.push(`/client/${c.id}`) },
            { label: "Settings", icon: "settings" as const, onSelect: () => router.push(`/client/${c.id}/settings`) },
            { label: "New project", icon: "plus", onSelect: () => setDialog({ kind: "project", clientId: c.id }) },
            ...(!c.internal ? [{ label: "Manage people", icon: "users" as const, onSelect: () => router.push(`/client/${c.id}/settings#people`) }] : []),
            ...(!c.internal ? [{ divider: true as const }, { label: c.archived ? "Unarchive client" : "Archive client", icon: c.archived ? ("restore" as const) : ("archive" as const), onSelect: async () => { await call(`/api/clients/${c.id}`, "PATCH", { archived: !c.archived }); router.refresh(); } }] : []),
            ...(!c.internal && c.archived ? [{ label: "Delete client…", icon: "trash" as const, danger: true, onSelect: async () => {
              if (!confirm(`Delete ${c.name} permanently?\n\nThe client is removed and its people lose access to it. Their accounts stay. This can't be undone.`)) return;
              try { await call(`/api/clients/${c.id}`, "DELETE", {}); router.refresh(); } catch (e) { alert((e as Error).message); }
            } }] : []),
          ]} />)}
          <button className="new-card" onClick={() => setDialog({ kind: "client" })}><span className="plus"><Icon name="plus" size={22} /></span>New Client</button>
        </div>
      )}

      {view === "grid" && !owner && sections.map((s) => (
        <section key={s.key} className="csec">
          {s.title && <div className="csec-head"><h2 className="csec-name">{s.title}</h2></div>}
          <div className="pgrid">{s.list.map((p) => <ProjectCard key={p.id} p={p} label={p.client || workspace} items={menuFor(p)} />)}</div>
        </section>
      ))}

      {view === "list" && projects.length > 0 && (
        <table className="ptable">
          <thead><tr><th>Name</th><th>Client</th><th>Assets</th>{owner && <th>Reviewers</th>}<th>Open comments</th><th>Updated</th><th /></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/project/${p.id}`} className="cell-name">
                  <span className="mini-cover" style={p.cover ? undefined : { background: "var(--panel-3)" }}>{/* eslint-disable-next-line @next/next/no-img-element */}{p.cover && <img src={`/api/files/${p.cover}`} alt="" loading="lazy" />}</span>
                  <span>{p.name}{p.archived && <span className="pill" style={{ marginLeft: 8 }}>Archived</span>}</span></Link></td>
                <td className="muted">{p.client || "—"}</td>
                <td>{p.assets}</td>{owner && <td>{p.reviewers ?? 0}</td>}<td>{p.open || "—"}</td><td className="muted">{p.updated}</td>
                <td style={{ textAlign: "right" }}><Menu align="right" label={`Actions for ${p.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={menuFor(p)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {dialog?.kind === "client" && <ClientDialog onClose={() => setDialog(null)} />}
      {dialog && dialog.kind !== "client" && <ProjectDetailsDialog project={dialog.kind === "edit" ? { id: dialog.p.id, name: dialog.p.name, clientId: dialog.p.clientId, description: dialog.p.description } : undefined} defaultClientId={dialog.kind === "project" ? dialog.clientId : undefined} clients={options} onClose={() => setDialog(null)} />}
    </>
  );
}
