import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ClientView from "@/components/client-view";
import PeopleView from "@/components/people-view";
import { currentUser } from "@/lib/auth";
import { clientMembers, getClient, listClients } from "@/lib/clients";
import { onboardingFor } from "@/lib/onboarding";
import { VISIBLE_SERVICES, clientServices } from "@/lib/services";
import { listPeople } from "@/lib/users";

export const dynamic = "force-dynamic";

// Team & clients. Every client is listed here; picking one opens its details, services and people in place.
export default async function People({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fpeople");
  if (!user.owner) notFound();
  const sp = await searchParams;
  const sel = typeof sp.client === "string" ? sp.client : "";
  const all = listClients(user).filter((c) => !c.internal && !c.archived);
  const selected = all.find((c) => c.id === sel) ? getClient(user, sel) : null;
  const everyone = listClients(user).map((c) => ({ id: c.id, name: c.name, internal: c.internal, people: c.people }));

  // Each client is a row. Clicking it opens its details right under the row; clicking it again closes them.
  const detail = selected ? (
    <ClientView
      mode="settings"
      client={selected}
      onboarding={onboardingFor(selected.id)}
      services={VISIBLE_SERVICES.map((s) => ({ ...s, on: clientServices(selected.id).includes(s.key) }))}
      members={clientMembers(selected.id)}
      projects={[]}
      others={everyone}
    />
  ) : null;

  const clientsSection = (
    <div style={{ display: "grid", gap: 6 }}>
      {all.map((c) => {
        const open = c.id === selected?.id;
        return (
          <div key={c.id}>
            <Link href={open ? "/settings/people" : `/settings/people?client=${c.id}`} aria-expanded={open} className="vrow" style={{ marginBottom: 0, textDecoration: "none", color: "inherit", display: "block", borderRadius: open ? "10px 10px 0 0" : undefined }}>
              <span style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ minWidth: 200 }}>{c.name}</strong>
                <span className="badge">{c.clientType || "Client type not set"}</span>
                <span style={{ flex: 1 }} />
                <span className="badge">{c.people} {c.people === 1 ? "person" : "people"}</span>
                <span className="badge" aria-hidden style={{ width: 14, textAlign: "center" }}>{open ? "▴" : "▾"}</span>
              </span>
            </Link>
            {open && <div style={{ padding: "14px 0 6px" }}>{detail}</div>}
          </div>
        );
      })}
      {all.length === 0 && <p className="badge">No clients yet. Add one with the button above.</p>}
    </div>
  );

  return (
    <PeopleView
      clients={all.map((c) => ({ id: c.id, name: c.name }))}
      people={listPeople()}
      me={user.email}
      admin={!!user.admin}
      clientsSection={clientsSection}
    />
  );
}
