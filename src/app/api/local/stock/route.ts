import { NextRequest, NextResponse } from "next/server";
import { DeliveryStockItem } from "@/lib/local-erp";
import { listDeliveryStock, replaceDeliveryStock } from "@/lib/erp-db";
import { jsonData } from "@/lib/api-response";

export async function GET() {
  return jsonData(await listDeliveryStock(), { privateMaxAge: 5, staleWhileRevalidate: 20 });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { data: DeliveryStockItem[] };

  return jsonData(await replaceDeliveryStock(body.data));
}
