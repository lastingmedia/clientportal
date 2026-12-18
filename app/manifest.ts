import type { MetadataRoute } from "next";

// Makes the portal installable on a phone or desktop ("Add to Home Screen" / "Install app"), opening full-screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lasting Media Client Portal",
    short_name: "Client Portal",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f6f7f9",
    theme_color: "#f6f7f9",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
