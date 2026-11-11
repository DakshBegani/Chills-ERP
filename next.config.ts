import type { NextConfig } from "next";

// Identifies this build. The Android app loads the site in a WebView that can
// stay open for days, so after a deploy a phone can still be running the
// previous build's JavaScript. Server Action ids are regenerated every build,
// so those stale pages fail with "Failed to find Server Action" the moment
// someone submits a form — 27 such failures in the five days before this was
// added. VersionWatcher compares this value against /api/version and reloads.
const buildId = process.env.BUILD_ID ?? String(Date.now());

const nextConfig: NextConfig = {
  typedRoutes: true,

  generateBuildId: async () => buildId,

  // Inlined at build time, so the client knows which build it is running.
  env: { NEXT_PUBLIC_BUILD_ID: buildId },

  // Emits .next/standalone with a self-contained server and only the node_modules
  // actually reached at runtime. This is what the Docker image copies, and it is
  // why the production image does not need a full `npm install`.
  output: "standalone",

  // Odometer photos are posted as base64 data URLs inside the JSON body, so the
  // server action / route body limit has to clear the ~1.4 MB compressed cap
  // enforced in compressOdometerImage().
  experimental: {
    serverActions: { bodySizeLimit: "4mb" }
  },

  // The app is served behind an ALB that terminates TLS. Without this, Next.js
  // builds redirect URLs from the internal origin and bounces users to http://.
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The app is same-origin only; no third-party scripts or embeds.
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" }
        ]
      }
    ];
  }
};

export default nextConfig;
