import "./globals.css";

// Every page is rendered per request: nonce-based CSP cannot be applied to statically prerendered HTML.
export const dynamic = "force-dynamic";

import { getSetting } from "@/lib/settings";

export const generateMetadata = () => ({ title: getSetting("workspace_name") || "Review" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
