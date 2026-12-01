"use client";
import { useEffect, useState } from "react";

function bytes(b64: string): ArrayBuffer {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

// Turns on Chrome alerts for this browser, so a new client message pops up as a notification.
export default function ChromeAlerts() {
  // shown straight away as "off"; it switches to "on" once this browser is known to be subscribed
  const [state, setState] = useState<"off" | "on" | "unsupported" | "blocked">("off");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setState("unsupported"); return; }
    if (Notification.permission === "denied") { setState("blocked"); return; }
    // if this browser is already subscribed, make sure the server has it too (it may have missed it the first time)
    navigator.serviceWorker.getRegistration("/").then((reg) => reg?.pushManager.getSubscription()).then((sub) => {
      if (!sub) return;
      setState("on");
      fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) }).catch(() => {});
    }).catch(() => {});
  }, []);

  async function turnOn() {
    setErr("");
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
    try {
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const reg = await navigator.serviceWorker.ready;
      const keyRes = await fetch("/api/push/key", { cache: "no-store" });
      const { publicKey } = keyRes.ok ? await keyRes.json() : { publicKey: "" };
      if (!publicKey) throw new Error("The server couldn't prepare alerts. Please try again.");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
      const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "The server didn't save it.");
      setState("on");
    } catch (e) { setErr((e as Error).message || "Couldn't turn on alerts."); setState("off"); }
  }
  async function turnOff() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await fetch("/api/push/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }); await sub.unsubscribe(); }
    setState("off");
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
      {state === "on" && <><span className="badge"><span style={{ color: "var(--ok)" }}>●</span> Chrome alerts are on for this browser.</span><button onClick={turnOff}>Turn off</button></>}
      {state === "off" && <><button className="primary" onClick={turnOn}>Turn on Chrome alerts</button><span className="badge">Get a notification when a client writes in.</span></>}
      {state === "blocked" && <span className="badge">Notifications are blocked for this site. Allow them in Chrome&apos;s site settings, then reload.</span>}
      {state === "unsupported" && <span className="badge">This browser can&apos;t show Chrome alerts.</span>}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
