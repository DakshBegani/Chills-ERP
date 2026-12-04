import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { assertVehicleScope, requirePermission } from "@/lib/auth/guard";
import { createSale, CreateSaleInput } from "@/lib/erp-ops";

/** Deliver an order or record a counter sale: invoice + stock deduction + order status in one transaction. */
export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission(request, "invoices:create");
    const body = (await request.json()) as CreateSaleInput;
    assertVehicleScope(user, (body as { vehicleId?: string }).vehicleId);
    return jsonData(await createSale(body, user.username));
  } catch (error) {
    return jsonError(error);
  }
}
