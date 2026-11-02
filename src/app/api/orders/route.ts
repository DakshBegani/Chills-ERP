import { NextRequest } from "next/server";
import { LocalOrder } from "@/lib/local-erp";
import { listOrders, upsertLocalOrder } from "@/lib/erp-db";
import { jsonData, jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission, scopedVehicleId } from "@/lib/auth/guard";

export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const searchParams = request.nextUrl.searchParams;
    return jsonData(
      await listOrders({
        limit: Number(searchParams.get("limit") ?? 250),
        cursor: searchParams.get("cursor") ?? undefined,
        status: (searchParams.get("status") as LocalOrder["status"] | null) ?? undefined,
        vehicleId: scopedVehicleId(user, searchParams.get("vehicleId"))
      }),
      { privateMaxAge: 3, staleWhileRevalidate: 15 }
    );
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const body = (await request.json()) as LocalOrder;
    if ("data" in (body as object)) {
      return jsonData({ message: "Bulk replace is no longer supported. Save one record at a time." }, { status: 400 });
    }

    assertVehicleScope(user, body.assignedVehicleId);
    assertVehicleScope(user, body.collectedVehicleId);

    // Authorship is taken from the session, never from the request body.
    const isFieldStaff = user.role === "MARKETING" || user.role === "DELIVERY";
    return jsonData(
      await upsertLocalOrder({
        ...body,
        createdByUsername: isFieldStaff ? user.username : body.createdByUsername,
        createdByName: isFieldStaff ? user.displayName : body.createdByName
      })
    );
  } catch (error) {
    return jsonError(error);
  }
}
