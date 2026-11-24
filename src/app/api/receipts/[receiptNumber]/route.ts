import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { partyOutstanding } from "@/lib/erp-db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ receiptNumber: string }> };

/** One receipt for money collected against a counter's older dues, with every tender on it. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    await requirePermission(request, "payments:collect");
    const { receiptNumber } = await params;
    // A receipt can carry several tenders (part cash, part UPI); they share the number.
    const payments = await prisma.payment.findMany({
      where: { receiptNumber: decodeURIComponent(receiptNumber) },
      include: { party: { select: { id: true, name: true, partyNumber: true, openingBalance: true } }, collectedBy: { select: { name: true } } },
      orderBy: { createdAt: "asc" }
    });
    if (!payments.length) return jsonData({ message: "Receipt not found." }, { status: 404 });

    const first = payments[0];
    // The balance as it stands now — the figure the shopkeeper wants to see.
    const balanceAfter = await partyOutstanding(prisma, first.party.id, first.party.openingBalance);

    return jsonData({
      receiptNumber: first.receiptNumber,
      date: first.paymentDate.toISOString(),
      partyName: first.party.name,
      partyNumber: first.party.partyNumber,
      amount: Math.round(payments.reduce((total, row) => total + Number(row.amount), 0) * 100) / 100,
      tenders: payments.map((row) => ({
        mode: row.paymentMode,
        amount: Number(row.amount),
        account: row.account,
        reference: row.referenceNumber
      })),
      collectedBy: first.collectedBy?.name ?? "",
      balanceAfter
    });
  } catch (error) {
    return jsonError(error);
  }
}
