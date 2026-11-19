import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { partyOutstanding } from "@/lib/erp-db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ partyNumber: string }> };

/**
 * What a counter owes right now: factory opening balance + every bill − every
 * payment. Read at the counter so the employee can take earlier dues even when
 * there is no order today.
 */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    await requirePermission(request, "payments:collect");
    const { partyNumber } = await params;
    const party = await prisma.party.findUnique({
      where: { partyNumber: decodeURIComponent(partyNumber) },
      select: { id: true, name: true, openingBalance: true }
    });
    if (!party) return jsonData({ message: "Counter not found." }, { status: 404 });

    const balance = await partyOutstanding(prisma, party.id, party.openingBalance);
    return jsonData({ partyNumber, name: party.name, balance });
  } catch (error) {
    return jsonError(error);
  }
}
