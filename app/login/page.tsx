import { redirect } from "next/navigation";
import { currentUser, safeNext } from "@/lib/auth";
import LoginShell from "@/components/login-shell";
import LoginForm from "./form";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await currentUser()) redirect(safeNext(next));
  return (
    <LoginShell>
      <LoginForm next={safeNext(next)} />
    </LoginShell>
  );
}
