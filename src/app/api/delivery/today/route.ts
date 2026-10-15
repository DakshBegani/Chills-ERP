import { jsonData } from "@/lib/api-response";
import { listOrders } from "@/lib/erp-db";

export async function GET() {
  const orders = await listOrders();
  return jsonData(orders.filter((order) => order.status === "CONFIRMED" || order.status === "DISPATCHED" || order.status === "DELIVERED"), { privateMaxAge: 3, staleWhileRevalidate: 15 });
}
