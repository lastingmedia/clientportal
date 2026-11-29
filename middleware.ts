import { NextResponse, type NextRequest } from "next/server";

// Per-request security headers. This lives in middleware (not next.config.mjs) because it depends on
// runtime environment (APP_URL) and needs a fresh nonce for every response; next.config headers are
// frozen at build time, which breaks container images that are built once and configured at deploy.
export function middleware(req: NextRequest) {
  const prod = process.env.NODE_ENV === "production";
  const https = (process.env.APP_URL ?? "").startsWith("https://");
  const nonce = btoa(crypto.randomUUID());
  // The public booking page (and only it) loads Stripe's card form, which needs Stripe's own origins. STRIPE_JS_URL lets a test point at a
  // local stand-in for Stripe.js; it is ignored in production.
  const pay = req.nextUrl.pathname === "/book";
  let testOrigin = "";
  if (pay && !prod && process.env.STRIPE_JS_URL) { try { testOrigin = ` ${new URL(process.env.STRIPE_JS_URL).origin}`; } catch {} }
  const stripeScript = pay ? ` https://js.stripe.com${testOrigin}` : "";

  const csp = [
    "default-src 'self'",
    // Scripts run only if they carry this response's nonce (or were loaded by one that does). An injected
    // <script> or inline handler is blocked, and eval is off. 'wasm-unsafe-eval' lets pdf.js compile WebAssembly.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${prod ? "" : " 'unsafe-eval'"}${stripeScript}`,
    "style-src 'self' 'unsafe-inline'", // React inline style={…}; styles cannot execute code
    `img-src 'self' data: blob:${pay ? " https://*.stripe.com" : ""}`,
    "media-src 'self' blob:", // video playback, and a poster frame read from the file just picked
    "font-src 'self'",
    `connect-src 'self'${prod ? "" : " ws: wss:"}${pay ? ` https://api.stripe.com${testOrigin}` : ""}`, // the app only talks to itself (the booking page also talks to Stripe)
    ...(pay ? ["frame-src https://js.stripe.com https://hooks.stripe.com"] : []),
    "worker-src 'self' blob:", // pdf.js worker
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  // Next reads the nonce from the *request* CSP header and stamps it on its own inline scripts.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // the page address, so server layouts can tell where they are (set here, so a visitor cannot fake it)
  requestHeaders.set("x-pathname", req.nextUrl.pathname);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  if (https) res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
  res.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|pdfjs/).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }],
    },
  ],
};
