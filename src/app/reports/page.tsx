import { DataTable } from "@/components/DataTable";
import { StatCard } from "@/components/StatCard";
import { copy } from "@/lib/content";
import { prisma } from "@/lib/db";
import { listDeliveryStock } from "@/lib/erp-db";

export const dynamic = "force-dynamic";

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function toNumber(value: unknown) {
  return Number(value ?? 0);
}

function todayRange() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

export default async function ReportsPage() {
  const { start, end } = todayRange();
  const [orders, invoices, payments, currentStock] = await Promise.all([
    prisma.order.findMany({
      where: { orderDate: { gte: start, lt: end } },
      include: {
        party: true,
        assignedVehicle: true,
        items: { include: { product: true } }
      },
      orderBy: { orderDate: "desc" }
    }),
    prisma.invoice.findMany({
      where: { invoiceDate: { gte: start, lt: end } },
      include: {
        party: true,
        payments: true,
        order: { include: { assignedVehicle: true } }
      },
      orderBy: { invoiceDate: "desc" }
    }),
    prisma.payment.findMany({
      where: { paymentDate: { gte: start, lt: end } },
      include: { party: true, invoice: true },
      orderBy: { paymentDate: "desc" }
    }),
    listDeliveryStock()
  ]);

  const partyMap = new Map<string, { party: string; ordered: number; billed: number; received: number }>();
  const ensureParty = (partyNumber: string, partyName: string) => {
    if (!partyMap.has(partyNumber)) partyMap.set(partyNumber, { party: partyName, ordered: 0, billed: 0, received: 0 });
    return partyMap.get(partyNumber)!;
  };

  for (const order of orders) {
    ensureParty(order.party.partyNumber, order.party.name).ordered += toNumber(order.totalAmount);
  }

  for (const invoice of invoices) {
    ensureParty(invoice.party.partyNumber, invoice.party.name).billed += toNumber(invoice.totalAmount);
  }

  for (const payment of payments) {
    ensureParty(payment.party.partyNumber, payment.party.name).received += toNumber(payment.amount);
  }

  const returnedStockMap = new Map<string, { product: string; vehicle: string; boxes: number; amount: number }>();
  for (const order of orders) {
    const vehicle = order.assignedVehicle?.vehicleNumber ?? "-";
    for (const item of order.items) {
      const billableBoxes = Math.max(0, item.deliveredQuantityBoxes - item.returnedQuantityBoxes);
      const cameBackBoxes = Math.max(0, item.orderedQuantityBoxes - billableBoxes);
      if (!cameBackBoxes) continue;
      const key = `${item.product.sku}:${vehicle}`;
      const current = returnedStockMap.get(key) ?? { product: item.product.invoicePrintName, vehicle, boxes: 0, amount: 0 };
      current.boxes += cameBackBoxes;
      current.amount += cameBackBoxes * toNumber(item.rate);
      returnedStockMap.set(key, current);
    }
  }

  const totalOrdered = orders.reduce((total, order) => total + toNumber(order.totalAmount), 0);
  const totalBilled = invoices.reduce((total, invoice) => total + toNumber(invoice.totalAmount), 0);
  const totalReceived = payments.reduce((total, payment) => total + toNumber(payment.amount), 0);
  const totalBackBoxes = [...returnedStockMap.values()].reduce((total, item) => total + item.boxes, 0);
  const totalVehicleStock = currentStock.reduce((total, item) => total + item.boxes, 0);

  const partyRows = [...partyMap.values()]
    .sort((a, b) => b.billed + b.ordered - (a.billed + a.ordered))
    .map((row) => ({
      Party: row.party,
      Ordered: money(row.ordered),
      Billed: money(row.billed),
      Received: money(row.received),
      Balance: money(Math.max(0, row.billed - row.received))
    }));

  const returnedRows = [...returnedStockMap.values()].map((row) => ({
    Product: row.product,
    Vehicle: row.vehicle,
    "Back Boxes": String(row.boxes),
    "Est. Value": money(row.amount)
  }));

  const stockRows = currentStock.slice(0, 80).map((item) => ({
    Vehicle: item.vehicleId,
    SKU: item.sku,
    Boxes: String(item.boxes),
    Updated: new Date(item.updatedAt).toLocaleString("en-IN")
  }));

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.reports.eyebrow}</p>
          <h1>{copy.reports.title}</h1>
        </div>
      </header>

      <section className="grid stats-grid">
        <StatCard label="Total Ordered" value={money(totalOrdered)} detail={`${orders.length} orders today`} trend="Orders" />
        <StatCard label="Total Billed" value={money(totalBilled)} detail={`${invoices.length} invoices today`} trend="Billing" />
        <StatCard label="Total Received" value={money(totalReceived)} detail={`${payments.length} collections today`} trend="Accounts" />
        <StatCard label="Returned / Not Delivered" value={`${totalBackBoxes}`} detail="Boxes back from orders" trend="Stock" />
      </section>

      <section className="grid content-grid" style={{ marginTop: 18 }}>
        <div className="panel">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">Daily Party Summary</p>
              <h2>Orders, bills, and collections</h2>
            </div>
            <strong>{money(totalBilled - totalReceived)} pending</strong>
          </div>
          <DataTable
            columns={["Party", "Ordered", "Billed", "Received", "Balance"]}
            rows={partyRows}
            emptyText="No order, invoice, or payment activity today."
          />
        </div>

        <aside className="panel">
          <p className="eyebrow">Vehicle Stock</p>
          <h2>{totalVehicleStock} boxes loaded</h2>
          <p className="table-note">Current stock left with delivery vehicles after billed boxes are deducted.</p>
          <DataTable columns={["Vehicle", "SKU", "Boxes", "Updated"]} rows={stockRows} emptyText="No vehicle stock loaded." />
        </aside>
      </section>

      <section className="panel" style={{ marginTop: 18 }}>
        <div className="section-toolbar">
          <div>
            <p className="eyebrow">Stock Returned</p>
            <h2>Ice cream not delivered and brought back</h2>
          </div>
          <strong>{totalBackBoxes} boxes</strong>
        </div>
        <DataTable
          columns={["Product", "Vehicle", "Back Boxes", "Est. Value"]}
          rows={returnedRows}
          emptyText="No returned or undelivered stock recorded today."
        />
      </section>
    </>
  );
}
