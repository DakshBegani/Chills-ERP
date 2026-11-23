import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { partyOutstanding } from "@/lib/erp-db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ receiptNumber: string }> };

/** One receipt for money collected against a counter's older dues. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    await requirePermission(request, "payments:collect");
    const { receiptNumber } = await params;
    const payment = await prisma.payment.findUnique({
      where: { receiptNumber: decodeURIComponent(receiptNumber) },
      include: { party: { select: { id: true, name: true, partyNumber: true, billingAddress: true, openingBalance: true } }, collectedBy: { select: { name: true } } }
    });
    if (!payment) return jsonData({ message: "Receipt not found." }, { status: 404 });

    // The balance as it stands now — the figure the shopkeeper wants to see.
    const balanceAfter = await partyOutstanding(prisma, payment.party.id, payment.party.openingBalance);

    return jsonData({
      receiptNumber: payment.receiptNumber,
      date: payment.paymentDate.toISOString(),
      partyName: payment.party.name,
      partyNumber: payment.party.partyNumber,
      amount: Number(payment.amount),
      mode: payment.paymentMode,
      account: payment.account,
      reference: payment.referenceNumber,
      collectedBy: payment.collectedBy?.name ?? "",
      balanceAfter
    });
  } catch (error) {
    return jsonError(error);
  }
}
