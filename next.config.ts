import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,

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
