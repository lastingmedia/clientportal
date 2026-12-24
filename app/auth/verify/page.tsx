import { safeNext } from "@/lib/auth";
import LoginShell from "@/components/login-shell";
import SetPassword from "./button";

export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string; next?: string }> }) {
  const { token, next } = await searchParams;
  return (
    <LoginShell>
      <div className="authbox">
        <div>
          <h1>Choose your password</h1>
          {token && <p className="lsub">At least 10 characters. Setting it signs you in.</p>}
        </div>
        {token ? <SetPassword token={token} next={safeNext(next)} /> : <p className="lsub">This link is missing its token. Request a new one from the sign-in page.</p>}
      </div>
    </LoginShell>
  );
}
