import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireRole } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * The other field employees, for the "Helper (if any)" dropdown when a day is
 * started. Only marketing and delivery staff ride along, and nobody can be
 * their own helper, so the caller is excluded.
 *
 * Names only — no roles, vehicles or anything else a field phone has no use
 * for.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireRole(request, "MARKETING", "DELIVERY", "BACK_OFFICE", "ADMIN");
    const staff = await prisma.staffAccount.findMany({
      where: { isActive: true, role: { in: ["MARKETING", "DELIVERY"] }, username: { not: session.username } },
      select: { displayName: true },
      orderBy: { displayName: "asc" }
    });
    return jsonData(staff.map((person) => person.displayName));
  } catch (error) {
    return jsonError(error);
  }
}
