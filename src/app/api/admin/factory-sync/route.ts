import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireRole } from "@/lib/auth/guard";
import { factorySyncStatus, flushFactorySync, retryFailedFactorySync } from "@/lib/factory/factory-sync";

export const dynamic = "force-dynamic";

/** Factory mirror queue: status of what has / hasn't reached the factory database. */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN");
    return jsonData(await factorySyncStatus());
  } catch (error) {
    return jsonError(error);
  }
}

/** { action: "flush" } pushes pending jobs now; { action: "retry" } re-arms FAILED jobs first. */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN");
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    if (body.action === "retry") await retryFailedFactorySync();
    else await flushFactorySync();
    return jsonData(await factorySyncStatus());
  } catch (error) {
    return jsonError(error);
  }
}
