import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * The build currently being served.
 *
 * NEXT_PUBLIC_BUILD_ID is inlined at build time (see next.config.ts), so the
 * value here always describes the running server, while a WebView that loaded
 * hours ago still carries whichever build it started with. VersionWatcher
 * compares the two.
 *
 * Deliberately unauthenticated and tiny: it is polled from the login screen as
 * well, and a stale app must be able to discover it is stale before anyone
 * signs in.
 */
export async function GET() {
  return NextResponse.json(
    { buildId: process.env.NEXT_PUBLIC_BUILD_ID ?? "unknown" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
