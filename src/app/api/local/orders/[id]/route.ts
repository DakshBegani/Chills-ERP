import { NextRequest, NextResponse } from "next/server";
import { LocalOrder } from "@/lib/local-erp";
import { jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission } from "@/lib/auth/guard";
import { getOrder, upsertLocalOrder } from "@/lib/erp-db";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const { id } = await context.params;
    const order = await getOrder(id);

    if (!order) {
      return NextResponse.json({ message: "Order not found" }, { status: 404 });
    }

    // Field staff only see orders on their own vehicle.
    assertVehicleScope(user, order.assignedVehicleId ?? order.collectedVehicleId);

    return NextResponse.json({ data: order });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const { id } = await context.params;
    const patch = (await request.json()) as Partial<LocalOrder>;
    const order = await getOrder(id);

    if (!order) {
      return NextResponse.json({ message: "Order not found" }, { status: 404 });
    }

    assertVehicleScope(user, order.assignedVehicleId ?? order.collectedVehicleId);
    assertVehicleScope(user, patch.assignedVehicleId);

    const nextOrder = await upsertLocalOrder({ ...order, ...patch });

    return NextResponse.json({ data: nextOrder });
  } catch (error) {
    return jsonError(error);
  }
}
