"use client";
import { useState } from "react";

export default function SettingsForm({ initial, options }: { initial: string; options: { value: string; label: string }[] }) {
  const [value, setValue] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [err, setErr] = useState("");

  async function save(next: string) {
    setValue(next); setState("saving"); setErr("");
    const r = await fetch("/api/me/notifications", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frequency: next }) });
    if (r.ok) setState("saved");
    else { setState("idle"); setErr((await r.json().catch(() => ({}))).error ?? "Could not save"); }
  }

  return (
    <fieldset style={{ border: 0, padding: 0, display: "grid", gap: 8 }}>
      <legend style={{ marginBottom: 8 }}>Email me…</legend>
      {options.map((o) => (
        <label key={o.value} className="row" style={{ cursor: "pointer" }}>
          <input type="radio" name="freq" style={{ width: "auto" }} checked={value === o.value} onChange={() => save(o.value)} /> {o.label}
        </label>
      ))}
      <span className="badge" aria-live="polite">{state === "saving" ? "Saving…" : state === "saved" ? "Saved" : ""}</span>
      {err && <span style={{ color: "var(--danger)" }}>{err}</span>}
    </fieldset>
  );
}
