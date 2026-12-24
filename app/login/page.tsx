import { redirect } from "next/navigation";
import { Josefin_Sans, Lato } from "next/font/google";
import { currentUser, safeNext } from "@/lib/auth";
import LoginForm from "./form";

export const dynamic = "force-dynamic";

// The sign-in screen's own fonts: Josefin Sans for the heading, Lato Regular for everything else.
const josefin = Josefin_Sans({ subsets: ["latin"], weight: ["600"], variable: "--f-josefin", display: "swap" });
const lato = Lato({ subsets: ["latin"], weight: ["400"], variable: "--f-lato", display: "swap" });

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await currentUser()) redirect(safeNext(next));
  return (
    <div className={`login-root ${josefin.variable} ${lato.variable}`}>
      <LoginForm next={safeNext(next)} />
    </div>
  );
}
