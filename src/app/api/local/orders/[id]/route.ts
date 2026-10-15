import { NextRequest, NextResponse } from "next/server";
import { LocalOrder } from "@/lib/local-erp";
import { getOrder, upsertLocalOrder } from "@/lib/erp-db";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const order = await getOrder(id);

  if (!order) {
    return NextResponse.json({ message: "Order not found" }, { status: 404 });
  }

  return NextResponse.json({ data: order });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const patch = (await request.json()) as Partial<LocalOrder>;
  const order = await getOrder(id);

  if (!order) {
    return NextResponse.json({ message: "Order not found" }, { status: 404 });
  }

  const nextOrder = await upsertLocalOrder({ ...order, ...patch });

  return NextResponse.json({ data: nextOrder });
}
