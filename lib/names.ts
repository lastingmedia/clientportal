import { db } from "./db";
import { ownerEmails } from "./auth";
import { personName } from "./format";
import { workspaceName } from "./settings";

// How a person is named in an email. Their own name if they've set one; a team member who hasn't is
// the company ("Lasting Media added you…"), because a bare mailbox like hello@ reads badly as a person.
export function displayName(email: string): string {
  const e = email.toLowerCase();
  const n = (db.prepare("SELECT name FROM users WHERE email = ?").get(e) as { name: string | null } | undefined)?.name?.trim();
  if (n) return n;
  if (ownerEmails().includes(e)) { const w = workspaceName(); return w === "Workspace" ? "Lasting Media" : w; }
  return personName(e);
}
