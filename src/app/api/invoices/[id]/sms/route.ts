import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { getInvoice } from "@/lib/erp-db";
import { buildInvoiceSms, normalizeSmsPhone, sendSms } from "@/lib/sms";

type Params = {
  params: Promise<{ id: string }>;
};

export async function POST(request: NextRequest, context: Params) {
  try {
    return await handlePost(request, context);
  } catch (error) {
    return jsonError(error);
  }
}

/** Guarded so the SMS gateway cannot be driven by an anonymous caller. */
async function handlePost(request: NextRequest, { params }: Params) {
  await requirePermission(request, "invoices:create");
  const { id } = await params;
  const invoice = await getInvoice(decodeURIComponent(id));

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  const phone = normalizeSmsPhone(invoice.phone);
  if (!phone) {
    return NextResponse.json({ error: "This party does not have a phone number." }, { status: 400 });
  }

  const message = buildInvoiceSms(invoice);
  void sendSms(phone, message).catch((error) => {
    console.error("Invoice SMS background send failed", { invoiceId: invoice.id, error });
  });

  return NextResponse.json({ data: { queued: true, to: phone } }, { status: 202 });
}
