import "./globals.css";

// Every page is rendered per request: nonce-based CSP cannot be applied to statically prerendered HTML.
export const dynamic = "force-dynamic";

import PwaRegister from "@/components/pwa-register";
import { getSetting } from "@/lib/settings";

// A single mid-grey tab icon: it reads on both light and dark browser tabs.
export const generateMetadata = () => ({
  title: getSetting("workspace_name") || "Lasting Media Client Portal",
  appleWebApp: { capable: true, title: "Client Portal", statusBarStyle: "default" as const },
  icons: { icon: [{ url: "/icons/favicon-grey-v3.png", type: "image/png" }] },
});
export const viewport = { themeColor: "#f6f7f9" };


export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}<PwaRegister /></body>
    </html>
  );
}
