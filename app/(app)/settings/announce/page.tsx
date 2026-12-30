import { notFound, redirect } from "next/navigation";
import AnnounceForm from "@/components/announce-form";
import { currentUser } from "@/lib/auth";
import { listClients } from "@/lib/clients";

export const dynamic = "force-dynamic";

// Team sends an announcement to some or all clients. Only the owner (the team) can open it.
export default async function Announce() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fannounce");
  if (!user.owner) notFound();
  const clients = listClients(user).filter((c) => !c.internal && !c.archived).map((c) => ({ id: c.id, name: c.name, people: c.people })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ marginBottom: 8 }}>Announcements</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Email a message to the contacts of one or more clients. Each person gets it once. People who haven&apos;t set a password also get a link to set one up.</p>
      <AnnounceForm clients={clients} />
    </div>
  );
}
