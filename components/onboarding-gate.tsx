"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Sends the person to Getting started as soon as this renders. Used by the app template, which runs on every page change: a server
// redirect is not reliably followed when you move between pages inside the app, so the move happens here instead.
export default function OnboardingGate({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => { router.replace(to); }, [router, to]);
  return <p className="badge" style={{ padding: 24 }}>Taking you to Getting started…</p>;
}
