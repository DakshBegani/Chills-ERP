import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission } from "@/lib/auth/guard";
import { saveVehicleStock, vehicleStock } from "@/lib/erp-ops";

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

/** Saves the stock of ONE vehicle. Body: { vehicleId, items: [{ sku, boxes }] } */
export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission(request, "stock:manage");
    const body = (await request.json()) as { vehicleId: string; items: { sku: string; boxes: number }[] };
    assertVehicleScope(user, body.vehicleId);
    return jsonData(await saveVehicleStock(body.vehicleId, body.items ?? []));
  } catch (error) {
    return jsonError(error);
  }
}
