import type { Metadata } from "next";
import localFont from "next/font/local";
import { AppProviders } from "@/components/AppProviders";
import { AppShell } from "@/components/AppShell";
import { VersionWatcher } from "@/components/VersionWatcher";
import "./globals.css";

// Fonts are vendored in ./fonts rather than fetched from Google at build time.
// next/font/google downloads during `next build`, which made every deploy
// depend on fonts.googleapis.com being reachable — a build on the server failed
// outright when that request did not come back. These are the same faces, latin
// subset only, ~95 KB total, and they also load from Mumbai rather than
// Google's CDN at runtime.
//
// To change a weight or family, download the replacement .woff2 into ./fonts
// rather than reaching for next/font/google again.

const sourceSans = localFont({
  src: "./fonts/source-sans-3.woff2",
  // Variable font: one file covers the whole 400–700 range.
  weight: "400 700",
  variable: "--font-body",
  display: "swap",
  fallback: ["system-ui", "sans-serif"]
});

const playfair = localFont({
  src: "./fonts/playfair-display.woff2",
  weight: "400 700",
  variable: "--font-display",
  display: "swap",
  fallback: ["Georgia", "serif"]
});

// Field staff read the app in Devanagari, and Source Sans carries no
// Devanagari glyphs — without this the Hindi labels fall back to whatever the
// phone happens to have. Listed after the body font in the CSS stack, so the
// browser picks per glyph: "QR स्कैन करें" renders QR in Source Sans and the
// Devanagari in Noto, in one line of text.
const notoDevanagari = localFont({
  src: "./fonts/noto-sans-devanagari.woff2",
  weight: "400 700",
  variable: "--font-devanagari",
  display: "swap",
  fallback: ["system-ui", "sans-serif"]
});

// IBM Plex Mono is not published as a variable font, so each weight is its own
// file.
const plexMono = localFont({
  src: [
    { path: "./fonts/ibm-plex-mono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-600.woff2", weight: "600", style: "normal" }
  ],
  variable: "--font-mono",
  display: "swap",
  fallback: ["ui-monospace", "monospace"]
});

export const metadata: Metadata = {
  title: "Chills ERP",
  description: "Ice cream distribution orders, delivery, billing, and accounts system"
};

// Every page reads live data behind a session, so nothing here may be rendered
// ahead of time. Route segment config is inherited, so declaring it on the root
// layout covers the whole app.
//
// Without this, `next build` tries to prerender pages like /products and runs
// their Prisma queries at build time. That fails in Docker (no database in the
// build container) and, worse, would bake stock and price data into the image
// if a database ever were reachable.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${sourceSans.variable} ${playfair.variable} ${plexMono.variable} ${notoDevanagari.variable}`} suppressHydrationWarning>
        <VersionWatcher />
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
