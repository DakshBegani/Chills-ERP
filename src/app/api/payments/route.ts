import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { recordPartyPayment, recordPayment } from "@/lib/erp-ops";
import { PaymentMode } from "@/lib/local-erp";

type PaymentBody = {
  /** Omitted for an on-account payment; `partyNumber` is then required. */
  invoiceId?: string;
  /** Collecting older dues at the counter, with no bill today. */
  partyNumber?: string;
  /** One entry per tender on that collection (cash and UPI can both appear). */
  tenders?: { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string }[];
  amount: number;
  mode: PaymentMode;
  referenceNumber?: string;
  account?: string;
  notes?: string;
  /** Client-generated id so a retried request does not record the payment twice. */
  paymentId?: string;
};

const modeLabels = { CASH: "Cash", UPI: "UPI", BANK_TRANSFER: "Bank transfer", CHEQUE: "Cheque", OTHER: "Other" } as const;

/** Latest payments, read straight from the payments table (not by loading every invoice). */
export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  await requirePermission(request, "payments:manage");

  const limit = Math.min(Math.max(Number(request.nextUrl.searchParams.get("limit") ?? 100), 1), 500);
  const payments = await prisma.payment.findMany({
    orderBy: { paymentDate: "desc" },
    take: limit,
    select: {
      id: true,
      paymentDate: true,
      amount: true,
      paymentMode: true,
      referenceNumber: true,
      account: true,
      notes: true,
      invoice: { select: { id: true, invoiceNumber: true, customerName: true } }
    }
  });
  return jsonData(
    payments.map((payment) => ({
      id: payment.id,
      date: payment.paymentDate.toISOString(),
      amount: Number(payment.amount),
      mode: modeLabels[payment.paymentMode],
      referenceNumber: payment.referenceNumber ?? "",
      account: payment.account ?? undefined,
      notes: payment.notes ?? undefined,
      invoiceId: payment.invoice?.id,
      invoiceNumber: payment.invoice?.invoiceNumber,
      partyName: payment.invoice?.customerName
    })),
    { privateMaxAge: 3, staleWhileRevalidate: 15 }
  );
}

/**
 * Records one payment (append-only), either against a bill or on account.
 *
 * Field staff collect at the counter, so this is gated on invoices:create
 * rather than payments:manage — the latter is the owner's Payments screen.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as PaymentBody;
    if (!body.invoiceId) {
      // Collecting older dues: marketing does this too, so it needs only
      // payments:collect, not the billing permission.
      const user = await requirePermission(request, "payments:collect");
      if (!body.partyNumber) return jsonData({ message: "Choose a bill or a counter." }, { status: 400 });
      // Older app builds send a single mode/amount instead of tenders.
      const tenders = body.tenders?.length
        ? body.tenders
        : [{ mode: body.mode, amount: body.amount, account: body.account, referenceNumber: body.referenceNumber }];
      return jsonData(await recordPartyPayment({ partyNumber: body.partyNumber, tenders, notes: body.notes, paymentId: body.paymentId, collectedByUsername: user.username }));
    }
    const user = await requirePermission(request, "invoices:create");
    return jsonData(await recordPayment({ ...body, invoiceId: body.invoiceId, collectedByUsername: user.username }));
  } catch (error) {
    return jsonError(error);
  }
}
