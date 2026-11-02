import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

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
