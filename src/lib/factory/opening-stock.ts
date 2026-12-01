import { Prisma, ReferenceType, StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb } from "@/lib/factory/factory-client";
import { createId } from "@/lib/id";
import { defaultVehicles } from "@/lib/operations";
import { erpProducts } from "@/lib/products";

/**
 * Cart stock = the factory's opening stock − what the app has billed since.
 *
 * The factory enters each cart's opening in tbl_item_opening (location_id =
 * the cart, e.g. CoWFiroz; one row per item, with its op_date). Whenever those
 * rows change, the cart's stock on the phone is reset to
 *
 *     op_stock − boxes billed from that cart on or after op_date
 *
 * and from then on every bill keeps subtracting (createSale does that). Nothing
 * else moves cart stock: factory orders are not replayed into it.
 *
 * What was last applied is kept as a fingerprint in factory_sync_jobs
 * (kind OPENING_STOCK, appId = vehicle id), so an unchanged opening is a no-op.
 */

const KIND = "OPENING_STOCK";
const APP_TIME_ZONE = "Asia/Kolkata";

type OpeningRow = { location: string; item_code: string | null; item_name: string | null; op_date: string; qty: number };
type Applied = { items: Record<string, { date: string; qty: number }> };

const skuByFactoryName = new Map(erpProducts.map((product) => [(product.sourceCode || product.sourceName).trim().toLowerCase(), product.sku]));
const carts = defaultVehicles.filter((vehicle) => vehicle.kind === "DELIVERY");

const snapshotRef = (vehicleId: string) => `delivery-stock:${vehicleId}`;
const loadRef = (vehicleId: string) => `delivery-load:${vehicleId}`;

/** Returns true when any cart's stock was reset. */
export async function pullOpeningStock(): Promise<boolean> {
  if (!carts.length) return false;
  const factory = factoryDb();

  const rows = await factory.$queryRaw<OpeningRow[]>`
    SELECT TRIM(o.location_id) AS location, o.item_code, COALESCE(o.item_name, im.item_name) AS item_name,
           to_char(o.op_date, 'YYYY-MM-DD') AS op_date, COALESCE(o.op_stock, 0)::float8 AS qty
    FROM tbl_item_opening o
    LEFT JOIN tbl_itemmaster im ON im.item_code = o.item_code
    WHERE LOWER(TRIM(o.location_id)) = ANY(${carts.map((cart) => cart.number.toLowerCase())})
  `;

  let changed = false;
  for (const cart of carts) {
    const mine = rows.filter((row) => row.location.toLowerCase() === cart.number.toLowerCase());
    if (!mine.length) continue; // No opening entered for this cart: leave its stock alone.

    const items: Applied["items"] = {};
    const unknown: string[] = [];
    for (const row of mine) {
      const sku = skuByFactoryName.get((row.item_name ?? "").trim().toLowerCase()) ?? skuByFactoryName.get((row.item_code ?? "").trim().toLowerCase());
      const qty = Math.round(row.qty);
      if (!sku) {
        if (qty) unknown.push(row.item_name || row.item_code || "?");
        continue;
      }
      const previous = items[sku];
      items[sku] = { date: previous && previous.date > row.op_date ? previous.date : row.op_date, qty: (previous?.qty ?? 0) + qty };
    }

    const fingerprint = JSON.stringify(Object.keys(items).sort().map((sku) => [sku, items[sku].date, items[sku].qty]));
    const job = await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: KIND, appId: cart.id } } });
    let applied: Applied | null = null;
    try {
      applied = job?.factoryRef ? (JSON.parse(job.factoryRef) as Applied) : null;
    } catch {
      applied = null;
    }
    const appliedFingerprint = applied
      ? JSON.stringify(Object.keys(applied.items).sort().map((sku) => [sku, applied!.items[sku].date, applied!.items[sku].qty]))
      : null;
    const warning = unknown.length ? `Not in the app's product list, skipped: ${unknown.join(", ")}` : null;

    if (fingerprint === appliedFingerprint) {
      if (job && job.lastError !== warning) await prisma.factorySyncJob.update({ where: { id: job.id }, data: { lastError: warning } });
      continue;
    }

    await resetCartStock(cart.id, cart.number, items, applied);
    const factoryRef = JSON.stringify({ items } satisfies Applied);
    await prisma.factorySyncJob.upsert({
      where: { kind_appId: { kind: KIND, appId: cart.id } },
      update: { status: "SYNCED", factoryRef, lastError: warning },
      create: { kind: KIND, appId: cart.id, status: "SYNCED", factoryRef, lastError: warning }
    });
    changed = true;
  }
  return changed;
}

async function resetCartStock(vehicleId: string, cartName: string, items: Applied["items"], previous: Applied | null) {
  const user = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!user) throw new Error("No app user exists to attribute the opening stock to.");

  const products = await prisma.product.findMany({ select: { id: true, sku: true } });
  const productIdBySku = new Map(products.map((product) => [product.sku, product.id]));
  const skuByProductId = new Map(products.map((product) => [product.id, product.sku]));

  await prisma.$transaction(async (tx) => {
    // Lock the cart's stock rows first, so a bill being saved right now either
    // finishes before we count sales or waits and subtracts from the new figure.
    const current = await tx.$queryRaw<{ id: string; productId: string }[]>`
      SELECT "id", "productId" FROM "stock_transactions"
      WHERE "referenceType" = 'MANUAL' AND "referenceId" = ${snapshotRef(vehicleId)}
      ORDER BY "transactionDate" DESC
      FOR UPDATE
    `;

    const dates = Object.values(items).map((item) => item.date);
    const earliest = dates.sort()[0];
    // Boxes billed from this cart, per product and day, since the earliest opening date.
    const sold = earliest
      ? await tx.$queryRaw<{ productId: string; day: string; boxes: bigint }[]>`
          SELECT ii."productId", to_char(((i."invoiceDate" AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE})::date, 'YYYY-MM-DD') AS day,
                 SUM(ii."quantityBoxes")::bigint AS boxes
          FROM "invoice_items" ii
          JOIN "invoices" i ON i."id" = ii."invoiceId"
          JOIN "orders" o ON o."id" = i."orderId"
          JOIN "vehicles" v ON v."id" = o."assignedVehicleId"
          WHERE LOWER(v."vehicleNumber") = ${cartName.toLowerCase()}
            AND ((i."invoiceDate" AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE})::date >= ${earliest}::date
          GROUP BY 1, 2
        `
      : [];

    const soldSince = (sku: string, from: string) =>
      sold.filter((row) => skuByProductId.get(row.productId) === sku && row.day >= from).reduce((total, row) => total + Number(row.boxes), 0);

    // Target count per product; anything the opening does not list goes to 0.
    const target = new Map<string, number>();
    for (const row of current) target.set(row.productId, 0);
    for (const [sku, item] of Object.entries(items)) {
      const productId = productIdBySku.get(sku);
      if (productId) target.set(productId, Math.max(0, item.qty - soldSince(sku, item.date)));
    }

    const now = new Date();
    const newestByProduct = new Map<string, string>();
    const duplicates: string[] = [];
    for (const row of current) {
      if (newestByProduct.has(row.productId)) duplicates.push(row.id);
      else newestByProduct.set(row.productId, row.id);
    }
    if (duplicates.length) await tx.stockTransaction.deleteMany({ where: { id: { in: duplicates } } });

    for (const [productId, boxes] of target) {
      const rowId = newestByProduct.get(productId);
      if (rowId) {
        await tx.stockTransaction.update({ where: { id: rowId }, data: { quantityBoxes: boxes, transactionDate: now } });
      } else if (boxes > 0) {
        await tx.stockTransaction.create({
          data: {
            productId,
            transactionType: StockTransactionType.ADJUSTMENT,
            quantityBoxes: boxes,
            referenceType: ReferenceType.MANUAL,
            referenceId: snapshotRef(vehicleId),
            transactionDate: now,
            createdByUserId: user.id,
            notes: "Delivery vehicle stock snapshot"
          }
        });
      }
    }

    // Log the opening as "loaded" so the day report shows it. A corrected
    // opening for the same date logs only the difference.
    const movements: Prisma.StockTransactionCreateManyInput[] = [];
    for (const [sku, item] of Object.entries(items)) {
      const productId = productIdBySku.get(sku);
      if (!productId) continue;
      const before = previous?.items[sku];
      const delta = before && before.date === item.date ? item.qty - before.qty : item.qty;
      if (!delta) continue;
      movements.push({
        id: createId("stocktx"),
        productId,
        transactionType: delta > 0 ? StockTransactionType.INWARD : StockTransactionType.ADJUSTMENT,
        quantityBoxes: delta,
        referenceType: ReferenceType.MANUAL,
        referenceId: loadRef(vehicleId),
        transactionDate: now,
        createdByUserId: user.id,
        notes: `Opening stock ${item.date} (factory)`
      });
    }
    if (movements.length) await tx.stockTransaction.createMany({ data: movements });
  });
}
