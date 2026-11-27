"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import Avatar from "@/components/avatar";

export default function ProfileForm({ email, name: initialName, phone: initialPhone = "", avatarUrl }: { email: string; name: string; phone?: string; avatarUrl: string | null }) {
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(avatarUrl);
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    const fd = new FormData(); fd.set("file", f);
    const r = await fetch("/api/me/avatar", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { setUrl(d.url); setMsg({ ok: true, text: "Picture updated" }); router.refresh(); }
    else setMsg({ ok: false, text: d.error ?? "Could not upload that image" });
    if (pick.current) pick.current.value = "";
  }
  async function remove() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/me/avatar", { method: "DELETE" });
    setBusy(false);
    if (r.ok) { setUrl(null); setMsg({ ok: true, text: "Picture removed" }); router.refresh(); }
  }
  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch("/api/me/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: "Name saved" }); router.refresh(); } else setMsg({ ok: false, text: "Could not save your name" });
  }

  async function savePhone(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch("/api/me/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: "Phone number saved" }); router.refresh(); } else setMsg({ ok: false, text: d.error ?? "Could not save your phone number" });
  }

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 420 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <Avatar url={url} name={name || email} size={72} />
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="primary" disabled={busy} onClick={() => pick.current?.click()}>{url ? "Change picture" : "Upload a picture"}</button>
            {url && <button disabled={busy} onClick={remove}>Remove</button>}
          </div>
          <span className="badge">PNG, JPEG, WebP or GIF up to 5 MB. It is cropped to a square.</span>
        </div>
        <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      <form onSubmit={saveName} className="authform">
        <label className="field"><span>Your name</span>
          <input value={name} maxLength={60} placeholder={email} onChange={(e) => setName(e.target.value)} />
          <span className="badge">Shown on your comments and when someone tags you with @.</span></label>
        <div><button disabled={busy || name === initialName}>Save name</button></div>
      </form>
      <form onSubmit={savePhone} className="authform">
        <label className="field"><span>Phone number <span className="badge">(optional)</span></span>
          <input type="tel" value={phone} maxLength={30} autoComplete="tel" onChange={(e) => setPhone(e.target.value)} />
          <span className="badge">Filled in for you when you book a studio session.</span></label>
        <div><button disabled={busy || phone === initialPhone}>Save phone number</button></div>
      </form>
      {msg && <span className={msg.ok ? "badge" : "err"} role="status">{msg.text}</span>}
    </div>
  );
}
