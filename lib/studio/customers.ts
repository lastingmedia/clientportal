import { db } from "../db";
import { accountFor, adminEmails } from "../auth";
import { addClientMembers, createClient } from "../clients";
import { baseUrl } from "../notify";
import { clientServices, setClientServices } from "../services";
import { createAccount, issueLink } from "../users";

// A studio customer who pays is a full portal account, like everyone else: their email becomes a client account, they belong to a client
// (named after them), and that client gets the Booking service. Done once the payment is confirmed, not when the slot is held, so people
// who abandon checkout never get an account or an email. Returns a set-your-password link when the account is brand new.
export async function ensureCustomer(email: string, name: string): Promise<{ clientId: string | null; inviteLink: string | null }> {
  const acct = accountFor(email);
  if (adminEmails().includes(email) || (acct && acct.role !== "client")) return { clientId: null, inviteLink: null }; // the team books as themselves
  const isNew = !acct;
  if (!acct) createAccount(email, "client", "booking", name);
  else if (!acct.name && name) db.prepare("UPDATE users SET name = ? WHERE email = ? AND name IS NULL").run(name.slice(0, 120), email);

  let clientId = (db.prepare("SELECT c.id FROM clients c JOIN client_members m ON m.client_id = c.id WHERE m.email = ? AND c.internal = 0 AND c.archived = 0 ORDER BY c.created_at LIMIT 1").get(email) as { id: string } | undefined)?.id;
  if (!clientId) {
    const base = (name || email).replace(/\s+/g, " ").trim().slice(0, 100) || email;
    for (let n = 1; !clientId && n < 50; n++) {
      const r = createClient(n === 1 ? base : `${base} (${n})`, "booking");
      if (typeof r === "string") clientId = r;
    }
    if (!clientId) return { clientId: null, inviteLink: null };
    setClientServices(clientId, ["booking"]); // a studio customer starts with just Booking (createClient defaults to Review)
    await addClientMembers(null, clientId, [email], "booking", "Lasting Media");
  } else if (!clientServices(clientId).includes("booking")) {
    setClientServices(clientId, [...clientServices(clientId), "booking"]);
  }
  const base = baseUrl();
  return { clientId, inviteLink: isNew && base ? issueLink(base, email, "invite") : null };
}
