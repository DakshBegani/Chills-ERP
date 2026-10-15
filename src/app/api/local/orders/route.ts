import { NextRequest, NextResponse } from "next/server";
import { LocalOrder } from "@/lib/local-erp";
import { listOrders, replaceOrders } from "@/lib/erp-db";
import { jsonData } from "@/lib/api-response";

export async function GET() {
  return jsonData(await listOrders(), { privateMaxAge: 3, staleWhileRevalidate: 15 });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { data: LocalOrder[] };

  return jsonData(await replaceOrders(body.data));
}
