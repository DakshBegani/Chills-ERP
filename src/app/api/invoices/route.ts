import { NextRequest, NextResponse } from "next/server";
import { LocalInvoice } from "@/lib/local-erp";
import { listInvoices, replaceInvoices, upsertLocalInvoice } from "@/lib/erp-db";
import { jsonData } from "@/lib/api-response";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  return jsonData(
    await listInvoices({
      limit: Number(searchParams.get("limit") ?? 250),
      cursor: searchParams.get("cursor") ?? undefined,
      vehicleId: searchParams.get("vehicleId") ?? undefined
    }),
    { privateMaxAge: 3, staleWhileRevalidate: 15 }
  );
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { data?: LocalInvoice[] } | LocalInvoice;

  if ("data" in body && Array.isArray(body.data)) {
    return jsonData(await replaceInvoices(body.data));
  }

  return jsonData(await upsertLocalInvoice(body as LocalInvoice));
}
