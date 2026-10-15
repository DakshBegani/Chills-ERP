import { NextRequest, NextResponse } from "next/server";
import { jsonData } from "@/lib/api-response";
import { applyPaymentToInvoice, PaymentMode } from "@/lib/local-erp";
import { getInvoice, listInvoices, upsertLocalInvoice } from "@/lib/erp-db";

type PaymentBody = {
  invoiceId: string;
  amount: number;
  mode: PaymentMode;
  referenceNumber?: string;
  collectedBy?: string;
  notes?: string;
};

export async function GET() {
  const invoices = await listInvoices();
  return jsonData(invoices.flatMap((invoice) => invoice.payments.map((payment) => ({ ...payment, invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, partyName: invoice.partyName }))), { privateMaxAge: 3, staleWhileRevalidate: 15 });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as PaymentBody;
  const invoice = await getInvoice(body.invoiceId);

  if (!invoice) {
    return NextResponse.json({ message: "Invoice not found" }, { status: 404 });
  }

  const nextInvoice = await upsertLocalInvoice(applyPaymentToInvoice(invoice, {
    amount: body.amount,
    mode: body.mode,
    referenceNumber: body.referenceNumber ?? "",
    collectedBy: body.collectedBy,
    notes: body.notes
  }));

  return jsonData(nextInvoice);
}
