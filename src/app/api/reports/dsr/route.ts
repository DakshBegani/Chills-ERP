import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission } from "@/lib/auth/guard";
import { localDateKey } from "@/lib/daily-reports";
import { dailyStockReport } from "@/lib/erp-ops";

/** Daily Stock Report for one vehicle and day: orders, loaded, sold, left in vehicle, collections. */
export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission(request, "reports:read");
    const params = request.nextUrl.searchParams;
    const vehicleId = params.get("vehicleId");
    if (!vehicleId) return jsonData({ message: "vehicleId is required" }, { status: 400 });
    assertVehicleScope(user, vehicleId);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : localDateKey();
    const kind = params.get("kind") === "MARKETING" ? "MARKETING" : "DELIVERY";
    return jsonData(await dailyStockReport(vehicleId, kind, date), { privateMaxAge: 5, staleWhileRevalidate: 30 });
  } catch (error) {
    return jsonError(error);
  }
}
