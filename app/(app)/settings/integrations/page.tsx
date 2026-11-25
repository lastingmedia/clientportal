import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import Form from "./form";

export const dynamic = "force-dynamic";

export default async function Integrations() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fintegrations");
  if (!user.admin) notFound();
  return (
    <div style={{ maxWidth: 620 }}>
      <h1 style={{ marginBottom: 8 }}>Integrations</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Send a short message to Slack, or a signed notification to another tool (Zapier, Make, your own system), when things happen. Team-only comments are never sent.</p>
      <Form />
    </div>
  );
}
