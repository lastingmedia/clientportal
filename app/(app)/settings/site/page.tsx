import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { FREQUENCIES, FREQUENCY_LABEL } from "@/lib/notify";
import { MAX_SESSION_DAYS, MIN_SESSION_DAYS, siteSettings } from "@/lib/settings";
import SiteForm from "./form";

export const dynamic = "force-dynamic";

export default async function Site() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Fsite");
  if (!user.admin) notFound();
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ marginBottom: 8 }}>Site</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Settings for everyone who uses this site. Only admins can change them.</p>
      <SiteForm initial={siteSettings()} frequencies={FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABEL[value] }))} sessionRange={[MIN_SESSION_DAYS, MAX_SESSION_DAYS]} />
    </div>
  );
}
