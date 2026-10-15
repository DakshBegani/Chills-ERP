import { NextRequest, NextResponse } from "next/server";
import { LocalInvoice } from "@/lib/local-erp";
import { getInvoice, upsertLocalInvoice } from "@/lib/erp-db";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const invoice = await getInvoice(id);

  if (!invoice) {
    return NextResponse.json({ message: "Invoice not found" }, { status: 404 });
  }

  return NextResponse.json({ data: invoice });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const patch = (await request.json()) as Partial<LocalInvoice>;
  const invoice = await getInvoice(id);

  if (!invoice) {
    return NextResponse.json({ message: "Invoice not found" }, { status: 404 });
  }

  const nextInvoice = await upsertLocalInvoice({ ...invoice, ...patch });

  return NextResponse.json({ data: nextInvoice });
}
