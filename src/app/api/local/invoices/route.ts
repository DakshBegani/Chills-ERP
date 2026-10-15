import { NextRequest, NextResponse } from "next/server";
import { LocalInvoice } from "@/lib/local-erp";
import { listInvoices, replaceInvoices } from "@/lib/erp-db";
import { jsonData } from "@/lib/api-response";

export async function GET() {
  return jsonData(await listInvoices(), { privateMaxAge: 3, staleWhileRevalidate: 15 });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { data: LocalInvoice[] };

  return jsonData(await replaceInvoices(body.data));
}
