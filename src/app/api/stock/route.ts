import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission } from "@/lib/auth/guard";
import { vehicleStock } from "@/lib/erp-ops";

export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission(request, "stock:manage");
    const vehicleId = request.nextUrl.searchParams.get("vehicleId");
    if (!vehicleId) return jsonData({ message: "vehicleId is required" }, { status: 400 });
    assertVehicleScope(user, vehicleId);
    return jsonData(await vehicleStock(vehicleId));
  } catch (error) {
    return jsonError(error);
  }
}

/*
 * There is deliberately no POST. Vehicle stock is loaded at the works in
 * PgAdmin and reaches the phone through the factory sync (a completed order
 * whose party_name is the cart), so the app only ever reads it. An endpoint
 * that could also write it would be a second, competing source of truth.
 */
