import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { FREQUENCIES, FREQUENCY_LABEL, getFrequency } from "@/lib/notify";
import { accountFor } from "@/lib/auth";
import { db } from "@/lib/db";
import SettingsForm from "./form";
import PasswordForm from "./password-form";
import ProfileForm from "./profile-form";
import TwoFactor from "./two-factor";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings");
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ marginBottom: 14 }}>Profile</h1>
      <ProfileForm email={user.email} name={user.name ?? ""} phone={(db.prepare("SELECT phone FROM users WHERE email = ?").get(user.email) as { phone: string | null } | undefined)?.phone ?? ""} avatarUrl={user.avatarUrl ?? null} />
      <h1 style={{ margin: "34px 0 8px" }}>Notifications</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Emails go to {user.email} about new comments, replies, status changes and new versions on assets you can access. Your own actions never notify you.</p>
      <SettingsForm initial={getFrequency(user.email)} options={FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABEL[value] }))} />
      <h1 style={{ margin: "34px 0 8px" }}>Password</h1>
      <p className="badge" style={{ marginBottom: 14 }}>Signed in as {user.email}.</p>
      <PasswordForm hasPassword={!!accountFor(user.email)?.password_hash} />
      <h1 style={{ margin: "34px 0 8px" }}>Two-factor sign-in</h1>
      <TwoFactor enabled={!!user.twoFactor} />
    </div>
  );
}
