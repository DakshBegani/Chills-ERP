import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireRole } from "@/lib/auth/guard";
import { assignOrderToVehicle } from "@/lib/erp-ops";

type RouteContext = { params: Promise<{ id: string }> };

/** Back Office assigns a pending order to a delivery vehicle. Body: { vehicleId, vehicleNumber } */
export async function POST(request: NextRequest, context: RouteContext) {
  try {
    // Routing work to a vehicle is a back-office decision, not a field one.
    await requireRole(request, "ADMIN", "BACK_OFFICE");
    const { id } = await context.params;
    const body = (await request.json()) as { vehicleId: string; vehicleNumber: string };
    return jsonData(await assignOrderToVehicle(id, { id: body.vehicleId, number: body.vehicleNumber }));
  } catch (error) {
    return jsonError(error);
  }
}
