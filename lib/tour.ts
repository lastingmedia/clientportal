import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { accountFor, adminEmails } from "@/lib/auth";

// The first-visit tour: a short run of overlay cards that explains the app. Whether someone has seen it is kept on
// their account, so it doesn't come back on another device. Replayable from the account menu.
export type TourStep = { title: string; body: string; target?: string };

export function tourSeen(email: string): boolean {
  const row = db.prepare("SELECT tour_done_at FROM users WHERE email = ?").get(email) as { tour_done_at: number | null } | undefined;
  return row?.tour_done_at != null;
}

export function markTourSeen(email: string) {
  const a = accountFor(email);
  if (a) db.prepare("UPDATE users SET tour_done_at = ? WHERE id = ?").run(Date.now(), a.id);
  else if (adminEmails().includes(email)) db.prepare("INSERT INTO users (id, email, role, tour_done_at) VALUES (?, ?, 'admin', ?)").run(randomUUID(), email, Date.now());
}

// The steps follow what this person can actually see, so nothing in the tour points at a menu item they don't have.
// `target` is the data-tour attribute of the rail item or menu the card points at.
export function tourSteps(o: { owner: boolean; studio: boolean; review: boolean; projects: boolean; pending: number }): TourStep[] {
  const steps: TourStep[] = [
    { title: "Welcome to your Lasting Media portal", body: "This is one place for the work we do together: your projects and their files, studio bookings, and your account. This short tour shows you where things are. Use Next and Back, or Exit at any time." },
    { title: "Home", target: "home", body: o.owner ? "Home lists the projects and clients you can see, with where each one stands and what is due next." : "Home shows your projects: where each one stands, when it is due, and what comes next." },
  ];
  if (o.review || o.projects) steps.push({ title: "Projects", target: "projects", body: o.review ? "Open a project to see its photos, videos and PDFs. Leave comments on the exact spot that needs a change, and approve each file once it is right." : "Open a project to see its stage, its deliverables and what is next." });
  if (o.review) steps.push({ title: "Search", target: "search", body: "Find any file, project or comment across everything you can see." });
  if (o.studio || !o.owner) steps.push({ title: "Studio bookings", target: "studio", body: "Book a session, then find your upcoming and past sessions here. You can change or cancel a booking from its page, and the links in your confirmation email go to the same place." });
  steps.push({ title: "Notifications", target: "notifications", body: "Anything that needs your attention lands here: new files to review, approvals, and replies to your comments." });
  steps.push({ title: "Help", target: "help", body: "Guidance about the portal lives here. More help is on the way." });
  steps.push({ title: "Your account", target: "account", body: "Open this menu for your account settings, your name and phone number, and to sign out. You can take this tour again from here." + (o.pending > 0 ? ` You also have a few setup steps waiting under Getting started.` : "") });
  return steps;
}
