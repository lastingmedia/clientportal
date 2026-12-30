import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import Form from "./form";
import SchedulerConnect from "@/components/scheduler-connect";
import MailchimpSettings from "@/components/mailchimp-settings";
import SlackAppForm from "@/components/slack-app-form";
import { schedulerConnected } from "@/lib/scheduler/google";

export const dynamic = "force-dynamic";

export default async function Integrations({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fintegrations");
  if (!user.admin) notFound();
  return (
    <div style={{ maxWidth: 620 }}>
      <h1 style={{ marginBottom: 8 }}>Integrations</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Send a short message to Slack, or a signed notification to another tool (Zapier, Make, your own system), when things happen. Team-only comments are never sent.</p>
      <SlackAppForm />
      <MailchimpSettings />
      <SchedulerConnect connected={schedulerConnected()} notice={typeof (await searchParams).scheduler === "string" ? (await searchParams).scheduler as string : null} />
      <Form />
    </div>
  );
}
