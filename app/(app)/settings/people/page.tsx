import { notFound, redirect } from "next/navigation";
import PeopleView from "@/components/people-view";
import { currentUser } from "@/lib/auth";
import { listClients } from "@/lib/clients";
import { listPeople } from "@/lib/users";

export const dynamic = "force-dynamic";

export default async function People() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fpeople");
  if (!user.owner) notFound();
  return <PeopleView clients={listClients(user).filter((c) => !c.internal && !c.archived).map((c) => ({ id: c.id, name: c.name }))} people={listPeople()} me={user.email} admin={!!user.admin} />;
}
