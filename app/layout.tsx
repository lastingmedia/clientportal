import "./globals.css";

// Every page is rendered per request: nonce-based CSP cannot be applied to statically prerendered HTML.
export const dynamic = "force-dynamic";

import PwaRegister from "@/components/pwa-register";
import { getSetting } from "@/lib/settings";

export const generateMetadata = () => ({ title: getSetting("workspace_name") || "Review", appleWebApp: { capable: true, title: "Lasting Media", statusBarStyle: "black" as const } });
export const viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}<PwaRegister /></body>
    </html>
  );
}
