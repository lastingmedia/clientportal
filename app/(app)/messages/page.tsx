import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import ClientChat from "@/components/client-chat";
import { currentUser } from "@/lib/auth";
import { clientsOfPerson } from "@/lib/clients";
import { chatFor } from "@/lib/messages";
import { officeHoursText } from "@/lib/office-hours";

export const dynamic = "force-dynamic";

// A client's chat with the team, on its own page. Several clients: a choice at the top.
export default async function Messages({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/messages")}`);
  if (user.owner) redirect("/");
  const clients = clientsOfPerson(user.email);
  if (clients.length === 0) redirect("/");
  const { client } = await searchParams;
  const current = clients.find((c) => c.id === client) ?? clients[0];
  const chat = chatFor(current.id, user.email);
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content">
        <div className="page" style={{ maxWidth: 560 }}>
          <h1>Messages</h1>
          {clients.length > 1 && (
            <p className="badge" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {clients.map((c) => <Link key={c.id} href={`/messages?client=${encodeURIComponent(c.id)}`} className={c.id === current.id ? "" : "linkbtn"} aria-current={c.id === current.id ? "page" : undefined}>{c.name}</Link>)}
            </p>
          )}
          <ClientChat clientId={current.id} initialOpen={chat.open} initialMessages={chat.messages} hours={officeHoursText()} />
        </div>
      </div>
    </>
  );
}
