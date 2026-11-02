import { NextRequest, NextResponse } from "next/server";
import { LocalInvoice } from "@/lib/local-erp";
import { jsonError } from "@/lib/api-response";
import { requirePermission } from "@/lib/auth/guard";
import { getInvoice, upsertLocalInvoice } from "@/lib/erp-db";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    await requirePermission(request, "invoices:read");
    const { id } = await context.params;
    const invoice = await getInvoice(id);

    if (!invoice) {
      return NextResponse.json({ message: "Invoice not found" }, { status: 404 });
    }

    return NextResponse.json({ data: invoice });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    await requirePermission(request, "invoices:create");
    const { id } = await context.params;
    const patch = (await request.json()) as Partial<LocalInvoice>;
    const invoice = await getInvoice(id);

    if (!invoice) {
      return NextResponse.json({ message: "Invoice not found" }, { status: 404 });
    }

    const nextInvoice = await upsertLocalInvoice({ ...invoice, ...patch });

    return NextResponse.json({ data: nextInvoice });
  } catch (error) {
    return jsonError(error);
  }
}
