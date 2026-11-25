"use client";
import { useEffect } from "react";

// Something broke while showing a page. Never show the technical message to the person; log it in the console for us.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="authbox" style={{ textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="authlogo" src="/brand/lasting-media-sm.png" alt="Lasting Media" />
      <h1>Something went wrong</h1>
      <p className="badge" style={{ fontSize: 14 }}>That didn&apos;t work, and it&apos;s not your fault. Try again, and if it keeps happening, let us know{error.digest ? ` (reference ${error.digest})` : ""}.</p>
      <div className="row" style={{ justifyContent: "center", gap: 10 }}>
        <button className="primary" onClick={reset}>Try again</button>
        <a href="/" className="button-link">Home</a>
      </div>
    </div>
  );
}
