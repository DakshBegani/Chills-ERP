import { jsonData } from "@/lib/api-response";
import { cached } from "@/lib/server-cache";
import { listDeliveryStock, listInvoices, listOrders } from "@/lib/erp-db";

export async function GET() {
  const data = await cached("erp:bootstrap", 3000, async () => {
    const [orders, invoices, stock] = await Promise.all([
      listOrders(),
      listInvoices(),
      listDeliveryStock()
    ]);

    return { orders, invoices, stock };
  });

  return jsonData(data, { privateMaxAge: 3, staleWhileRevalidate: 15 });
}
