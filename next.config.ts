import type { NextConfig } from "next";

/**
 * Static export: `npm run build` writes the whole admin site to out/, which
 * Firebase Hosting serves (no Node server, no database server). The data lives
 * in Firestore and is read straight from the browser / app / desktop program.
 * HTTP headers (service worker, manifest, caching) are set in firebase.json.
 */
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
};

export default nextConfig;
