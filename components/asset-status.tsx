"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./icons";
import Menu from "./menu";

export const ASSET_STATUSES = [
  { value: "needs_review", label: "Needs review" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Approved" },
] as const;

// The status pill on an asset card, as a dropdown. Anyone who can open the asset can change it; the team
// and reviewers are emailed through the normal notification digest.
export default function AssetStatus({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  const router = useRouter();
  const [cur, setCur] = useState(status);
  const [err, setErr] = useState("");
  const label = ASSET_STATUSES.find((s) => s.value === cur)?.label ?? cur;

  async function choose(next: string) {
    if (next === cur) return;
    const prev = cur;
    setCur(next); setErr("");
    const r = await fetch(`/api/assets/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) });
    if (r.ok) router.refresh();
    else { setCur(prev); setErr("Could not change the status"); }
  }

  if (disabled) return <span className={`pill ${cur}`}>{label}</span>;
  return (
    <>
      <Menu label="Change status" trigger={<span className={`pill ${cur} pill-menu`}>{label}<Icon name="chevron-down" size={13} /></span>}
        items={ASSET_STATUSES.map((s) => ({ label: s.label, checked: cur === s.value, onSelect: () => choose(s.value) }))} />
      {err && <span className="err" role="alert" style={{ marginLeft: 6, fontSize: 12 }}>{err}</span>}
    </>
  );
}
