import Link from "next/link";

// Anything that doesn't exist, outside the signed-in area (the sign-in page, a mistyped address).
export default function NotFound() {
  return (
    <div className="authbox" style={{ textAlign: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="authlogo" src="/brand/lasting-media-sm.png" alt="Lasting Media" />
      <h1>Page not found</h1>
      <p className="badge" style={{ fontSize: 14 }}>This address doesn&apos;t lead anywhere. It may have been mistyped, or the link may be old.</p>
      <Link href="/" className="button-link primary">Go to the home page</Link>
    </div>
  );
}
