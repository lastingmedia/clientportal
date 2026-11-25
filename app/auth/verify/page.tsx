import { safeNext } from "@/lib/auth";
import SetPassword from "./button";

export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string; next?: string }> }) {
  const { token, next } = await searchParams;
  return (
    <div className="authbox">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="authlogo" src="/brand/lasting-media-sm.png" alt="Lasting Media" />
      <h1>Choose your password</h1>
      {token ? <SetPassword token={token} next={safeNext(next)} /> : <p>This link is missing its token. Request a new one from the sign-in page.</p>}
    </div>
  );
}
