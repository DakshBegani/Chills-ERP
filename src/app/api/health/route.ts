import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { flushFactorySync } from "@/lib/factory/factory-sync";

export const dynamic = "force-dynamic";

/**
 * Load-balancer health check. Deliberately unauthenticated and deliberately
 * silent about internals: it reports up/down, never a reason a prober could use.
 *
 * A trivial query is issued so a container with an unreachable database is
 * reported unhealthy and replaced, rather than serving 500s to staff.
 */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    // Piggyback on the probe to drain any factory-mirror jobs a crash or
    // factory outage left pending. Fire-and-forget: never slows the probe.
    void flushFactorySync().catch(() => undefined);
    return NextResponse.json(
      { status: "ok" },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
