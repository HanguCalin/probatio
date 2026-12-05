import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Phones reach the dev server through a Cloudflare quick tunnel (HTTPS is needed for camera + motion).
  allowedDevOrigins: ["*.trycloudflare.com"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
