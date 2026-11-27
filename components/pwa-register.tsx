"use client";
import { useEffect } from "react";

// Registers the (cache-free) service worker that lets the portal be installed as an app.
export default function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}
