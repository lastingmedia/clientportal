import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import NewClientForm from "@/components/new-client-form";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Add a client, with its details, services and first contact. Owners only.
export default async function NewClientPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fpeople%2Fnew");
  if (!user.owner) notFound();
  return (
    <>
      <TopBar><Link href="/settings/people">Team &amp; clients</Link><span className="sep">/</span><span className="cur">Add client</span></TopBar>
      <div className="content"><div className="page">
        <h1 style={{ marginBottom: 14 }}>Add client</h1>
        <NewClientForm />
      </div></div>
    </>
  );
}
