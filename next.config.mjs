const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // the sign-in token is in the URL, so never leak it via Referer
  { key: "Referrer-Policy", value: "no-referrer" },
];
export default {
  distDir: process.env.NEXT_DIST_DIR || ".next", // tests run a second server beside the dev one; it needs its own build folder
  devIndicators: false, // the floating dev badge sits on top of the app's own account button
  output: "standalone", // a self-contained server.js + the minimal node_modules it needs: small container images
  serverExternalPackages: ["better-sqlite3", "nodemailer", "web-push"],
  async headers() { return [{ source: "/:path*", headers }]; },
  webpack(config) {
    // pdf.js optionally requires node-canvas for server rendering; we only render in the browser
    config.resolve.alias.canvas = false;
    return config;
  },
};
