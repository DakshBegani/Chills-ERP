import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireSession, scopedVehicleId } from "@/lib/auth/guard";
import { cached } from "@/lib/server-cache";
import { listDeliveryStock, listInvoices, listOrders } from "@/lib/erp-db";
import { vehicleStock } from "@/lib/erp-ops";

const DAY = 24 * 60 * 60 * 1000;

/**
 * First load for the app. Scoped so a phone only downloads what its user works with:
 * - field staff → their own vehicle's orders, invoices and stock only (server-enforced)
 * - all roles → pending orders + the last few days of history (older history is fetched on demand)
 */
export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  const user = await requireSession(request);
  const params = request.nextUrl.searchParams;
  // Delivery and marketing accounts cannot widen this to another vehicle.
  const vehicleId = scopedVehicleId(user, params.get("vehicleId"));
  const days = Math.min(Math.max(Number(params.get("days") ?? 7), 1), 90);
  const since = new Date(Date.now() - days * DAY);
  since.setHours(0, 0, 0, 0);

  const data = await cached(`erp:bootstrap:${vehicleId ?? "ALL"}:${days}:${since.toISOString().slice(0, 10)}`, 3000, async () => {
    const [orders, invoices, stock] = await Promise.all([
      listOrders({ vehicleId, since }),
      listInvoices({ vehicleId, since }),
      vehicleId ? vehicleStock(vehicleId) : listDeliveryStock()
    ]);
    return { orders, invoices, stock };
  });

  return jsonData(data, { privateMaxAge: 3, staleWhileRevalidate: 15 });
}
