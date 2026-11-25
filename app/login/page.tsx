import { redirect } from "next/navigation";
import { currentUser, safeNext } from "@/lib/auth";
import LoginForm from "./form";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await currentUser()) redirect(safeNext(next));
  return <LoginForm next={safeNext(next)} />;
}
