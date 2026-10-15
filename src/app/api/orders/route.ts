import { NextRequest, NextResponse } from "next/server";
import { LocalOrder } from "@/lib/local-erp";
import { listOrders, replaceOrders, upsertLocalOrder } from "@/lib/erp-db";
import { jsonData } from "@/lib/api-response";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  return jsonData(
    await listOrders({
      limit: Number(searchParams.get("limit") ?? 250),
      cursor: searchParams.get("cursor") ?? undefined,
      status: (searchParams.get("status") as LocalOrder["status"] | null) ?? undefined,
      vehicleId: searchParams.get("vehicleId") ?? undefined
    }),
    { privateMaxAge: 3, staleWhileRevalidate: 15 }
  );
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { data?: LocalOrder[] } | LocalOrder;

  if ("data" in body && Array.isArray(body.data)) {
    return jsonData(await replaceOrders(body.data));
  }

  return jsonData(await upsertLocalOrder(body as LocalOrder));
}
