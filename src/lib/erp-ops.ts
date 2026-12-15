import { InvoicePaymentStatus, OrderStatus, PaymentMode as PrismaPaymentMode, Prisma, ReferenceType, StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { calculateLineAmount, roundMoney } from "@/lib/finance";
import { createId } from "@/lib/id";
import { DeliveryStockItem, LocalOrder, PaymentMode } from "@/lib/local-erp";
import { flushFactorySync, queueFactorySync } from "@/lib/factory/factory-sync";
import { invalidateCache } from "@/lib/server-cache";
import {
  allocateOrderNumber,
  findOrCreateVehicle,
  getDefaultUserId,
  getInvoice,
  getOrder,
  orderMetadataFromNotes,
  orderMetadataToNotes,
  partyOutstanding,
  syncInvoicePaymentTotals,
  toDatabaseVehicleNumber,
  toLocalVehicleId
} from "@/lib/erp-db";
import { defaultVehicles } from "@/lib/operations";

/** Business day boundaries are always calculated in India time, whatever the server's timezone. */
export const APP_TIME_ZONE = "Asia/Kolkata";

const writeTransactionOptions = { maxWait: 10000, timeout: 30000 };

export class BusinessRuleError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

const stockSnapshotRef = (vehicleId: string) => `delivery-stock:${vehicleId}`;
const stockLoadRef = (vehicleId: string) => `delivery-load:${vehicleId}`;

type SaleLine = { sku: string; boxes: number };

export type CreateSaleInput = {
  /** Existing order being delivered. */
  orderId?: string;
  /** New counter sale (Ready Stock) — order and invoice are created together. */
  newOrder?: Pick<LocalOrder, "id" | "partyNumber" | "assignedVehicleId" | "assignedVehicleNumber" | "createdByUsername" | "createdByName">;
  /** Billable boxes per SKU (delivered minus returned). */
  items: SaleLine[];
  vehicleId: string;
  vehicleNumber?: string;
  /**
   * Money received when the invoice is handed over, one entry per tender —
   * a shop paying ₹1000 cash and ₹500 by UPI sends two. Omit (or send zero
   * amounts) for credit / pay later.
   */
  payments?: SalePayment[];
  /** Single-payment form kept so an older app build keeps working. */
  payment?: SalePayment;
};

export type SalePayment = { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string; paymentId?: string };

/** Payments from either request shape, with the empty ones dropped. */
function salePayments(input: CreateSaleInput): SalePayment[] {
  const list = input.payments?.length ? input.payments : input.payment ? [input.payment] : [];
  return list.filter((payment) => (Number(payment.amount) || 0) > 0);
}

/**
 * Bill series for a cart: "Cw" + the person's initial, so the number alone says
 * whose cart sold it — CowFiroz → CwF-001, CowUmesh → CwU-002, CoWDharmendra →
 * CwD-003. The serial runs continuously per cart (not per day).
 */
export function invoiceSeriesCode(vehicleNumber: string) {
  const name = (vehicleNumber ?? "").trim();
  // Carts are named CoW<Person> in the factory master; anything else falls back
  // to its own first letter rather than inventing a series.
  const person = name.replace(/^cow\s*/i, "") || name;
  const initial = person.charAt(0).toUpperCase();
  return initial ? `Cw${initial}` : "Cw";
}

async function allocateInvoiceNumber(tx: Prisma.TransactionClient, vehicleNumber: string) {
  const prefix = `${invoiceSeriesCode(vehicleNumber)}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const [row] = await tx.$queryRaw<{ last: number | null }[]>`
    SELECT MAX(NULLIF(regexp_replace(substr("invoiceNumber", ${prefix.length + 1}::int), '\\D', '', 'g'), '')::int) AS last
    FROM "invoices"
    WHERE "invoiceNumber" LIKE ${prefix + "%"}
  `;
  return `${prefix}${String((row?.last ?? 0) + 1).padStart(3, "0")}`;
}

/**
 * RCP-YYYY-NNNN for money taken against older dues. Bills identify themselves
 * by their bill number; a collection with no bill needs its own identifier so
 * the shop has something to hold and the office something to match against.
 * Allocated under an advisory lock, so two phones cannot issue the same one.
 */
async function allocateReceiptNumber(tx: Prisma.TransactionClient, date = new Date()) {
  const year = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" }).format(date);
  const prefix = `RCP-${year}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const [row] = await tx.$queryRaw<{ last: number | null }[]>`
    SELECT MAX(NULLIF(regexp_replace(substr("receiptNumber", ${prefix.length + 1}::int), '\\D', '', 'g'), '')::int) AS last
    FROM "payments"
    WHERE "receiptNumber" LIKE ${prefix + "%"}
  `;
  return `${prefix}${String((row?.last ?? 0) + 1).padStart(4, "0")}`;
}

type LockedStockRow = { id: string; productId: string; quantityBoxes: number };

async function lockVehicleStock(tx: Prisma.TransactionClient, vehicleId: string) {
  return tx.$queryRaw<LockedStockRow[]>`
    SELECT "id", "productId", "quantityBoxes"
    FROM "stock_transactions"
    WHERE "referenceType" = 'MANUAL' AND "referenceId" = ${stockSnapshotRef(vehicleId)}
    ORDER BY "transactionDate" DESC
    FOR UPDATE
  `;
}

export async function vehicleStock(vehicleId: string, client: Prisma.TransactionClient = prisma): Promise<DeliveryStockItem[]> {
  const rows = await client.$queryRaw<{ sku: string; boxes: number; updatedAt: Date }[]>`
    SELECT DISTINCT ON (st."productId") p."sku", st."quantityBoxes" AS boxes, st."transactionDate" AS "updatedAt"
    FROM "stock_transactions" st
    JOIN "products" p ON p."id" = st."productId"
    WHERE st."referenceType" = 'MANUAL' AND st."referenceId" = ${stockSnapshotRef(vehicleId)}
    ORDER BY st."productId", st."transactionDate" DESC
  `;
  return rows
    .filter((row) => row.boxes > 0)
    .map((row) => ({ vehicleId, sku: row.sku, boxes: row.boxes, updatedAt: row.updatedAt.toISOString() }));
}

/**
 * Delivers an order (or records a counter sale) in ONE transaction:
 * creates the invoice, deducts vehicle stock, freezes the party's old balance and marks the order billed.
 * Safe to retry: an order that is already billed returns its existing invoice.
 */
export async function createSale(input: CreateSaleInput, collectedByUsername?: string) {
  const lines = input.items.filter((item) => item.boxes > 0);
  if (!lines.length) throw new BusinessRuleError("Add at least one box before generating the invoice.", 400);

  const userId = await getDefaultUserId();
  let stockVehicleIdUsed = input.vehicleId;
  const result = await prisma.$transaction(async (tx) => {
    let order = input.orderId
      ? await tx.order.findFirst({
          where: { OR: [{ id: input.orderId }, { orderNumber: input.orderId }] },
          include: { party: true, assignedVehicle: true, items: { include: { product: true } }, invoices: { select: { id: true } } }
        })
      : null;

    if (input.orderId && !order) throw new BusinessRuleError("Order not found.", 404);
    if (order?.status === OrderStatus.BILLED && order.invoices[0]) {
      return { orderId: order.id, invoiceId: order.invoices[0].id, alreadyBilled: true };
    }

    const products = await tx.product.findMany({
      where: { sku: { in: lines.map((line) => line.sku) } },
      select: { id: true, sku: true, invoicePrintName: true, defaultPricePerBox: true, gstRate: true, unitsPerBox: true }
    });
    const productBySku = new Map(products.map((product) => [product.sku, product]));
    const missing = lines.find((line) => !productBySku.has(line.sku));
    if (missing) throw new BusinessRuleError(`Product ${missing.sku} is not in the product master.`, 400);

    if (!order) {
      const newOrder = input.newOrder;
      if (!newOrder) throw new BusinessRuleError("Choose an order or a party.", 400);
      const party = await tx.party.findUnique({ where: { partyNumber: newOrder.partyNumber } });
      if (!party) throw new BusinessRuleError("Party not found.", 404);
      const vehicle = await findOrCreateVehicle(tx, newOrder);
      const orderLines = lines.map((line) => {
        const product = productBySku.get(line.sku)!;
        const amount = calculateLineAmount({ quantityBoxes: line.boxes, unitsPerBox: product.unitsPerBox, pricePerBox: Number(product.defaultPricePerBox), gstRate: Number(product.gstRate) });
        return { line, product, amount };
      });
      const created = await tx.order.create({
        data: {
          id: newOrder.id || createId("order"),
          orderNumber: await allocateOrderNumber(tx),
          partyId: party.id,
          createdByUserId: userId,
          assignedRouteId: party.routeId,
          assignedVehicleId: vehicle?.id,
          status: OrderStatus.CONFIRMED,
          notes: orderMetadataToNotes({
            source: "READY_STOCK",
            createdByUsername: newOrder.createdByUsername,
            createdByName: newOrder.createdByName,
            submittedToBackOfficeAt: new Date().toISOString(),
            collectedVehicleId: input.vehicleId
          }),
          subtotalAmount: roundMoney(orderLines.reduce((total, entry) => total + entry.amount.taxableValue, 0)),
          gstAmount: roundMoney(orderLines.reduce((total, entry) => total + entry.amount.gstAmount, 0)),
          totalAmount: roundMoney(orderLines.reduce((total, entry) => total + entry.amount.lineTotal, 0)),
          items: {
            createMany: {
              data: orderLines.map(({ line, product, amount }) => ({
                productId: product.id,
                orderedQuantityBoxes: line.boxes,
                deliveredQuantityBoxes: line.boxes,
                rate: Number(product.defaultPricePerBox),
                gstRate: Number(product.gstRate),
                lineTotal: amount.lineTotal
              }))
            }
          }
        },
        include: { party: true, assignedVehicle: true, items: { include: { product: true } }, invoices: { select: { id: true } } }
      });
      order = created;
      await queueFactorySync(tx, "ORDER", created.id);
    }

    // Prices come from the order lines (what the customer agreed to); new lines fall back to the product price.
    const orderRateBySku = new Map(order.items.map((item) => [item.product.sku, { rate: Number(item.rate), gstRate: Number(item.gstRate) }]));
    const invoiceLines = lines.map((line) => {
      const product = productBySku.get(line.sku)!;
      const pricing = orderRateBySku.get(line.sku) ?? { rate: Number(product.defaultPricePerBox), gstRate: Number(product.gstRate) };
      const amount = calculateLineAmount({ quantityBoxes: line.boxes, unitsPerBox: product.unitsPerBox, pricePerBox: pricing.rate, gstRate: pricing.gstRate });
      return { product, boxes: line.boxes, rate: pricing.rate, gstRate: pricing.gstRate, amount };
    });

    // Stock always comes out of the vehicle the order is assigned to.
    const stockVehicleId = order.assignedVehicle ? toLocalVehicleId(order.assignedVehicle.vehicleNumber, order.assignedVehicleId) ?? input.vehicleId : input.vehicleId;
    if (defaultVehicles.some((vehicle) => vehicle.id === stockVehicleId && vehicle.kind === "MARKETING")) {
      throw new BusinessRuleError("Assign this order to a delivery vehicle before generating the invoice.");
    }
    stockVehicleIdUsed = stockVehicleId;

    // Lock this vehicle's stock rows so two invoices from the same van cannot oversell.
    const stockRows = await lockVehicleStock(tx, stockVehicleId);
    const stockByProduct = new Map<string, LockedStockRow>();
    for (const row of stockRows) if (!stockByProduct.has(row.productId)) stockByProduct.set(row.productId, row);
    for (const line of invoiceLines) {
      const available = stockByProduct.get(line.product.id)?.quantityBoxes ?? 0;
      if (line.boxes > available) {
        throw new BusinessRuleError(`Not enough stock for ${line.product.invoicePrintName}. In vehicle: ${available}, needed: ${line.boxes}.`);
      }
    }
    for (const line of invoiceLines) {
      const row = stockByProduct.get(line.product.id)!;
      await tx.stockTransaction.update({ where: { id: row.id }, data: { quantityBoxes: row.quantityBoxes - line.boxes, transactionDate: new Date() } });
    }

    const vehicleNumber = order.assignedVehicle?.vehicleNumber ?? input.vehicleNumber ?? toDatabaseVehicleNumber(input.vehicleId) ?? "DELIVERY";
    const subtotalAmount = roundMoney(invoiceLines.reduce((total, line) => total + line.amount.taxableValue, 0));
    const gstAmount = roundMoney(invoiceLines.reduce((total, line) => total + line.amount.gstAmount, 0));
    const totalAmount = roundMoney(invoiceLines.reduce((total, line) => total + line.amount.lineTotal, 0));
    const invoice = await tx.invoice.create({
      data: {
        id: createId("invoice"),
        invoiceNumber: await allocateInvoiceNumber(tx, vehicleNumber),
        partyId: order.partyId,
        orderId: order.id,
        customerName: order.party.name,
        billingAddress: order.party.billingAddress,
        gstNumber: order.party.gstNumber,
        subtotalAmount,
        gstAmount,
        totalAmount,
        paidAmount: 0,
        balanceAmount: totalAmount,
        previousBalance: await partyOutstanding(tx, order.partyId, order.party.openingBalance),
        paymentStatus: InvoicePaymentStatus.UNPAID,
        createdByUserId: userId,
        items: {
          createMany: {
            data: invoiceLines.map((line) => ({
              productId: line.product.id,
              quantityBoxes: line.boxes,
              rate: line.rate,
              gstRate: line.gstRate,
              taxableValue: line.amount.taxableValue,
              gstAmount: line.amount.gstAmount,
              lineTotal: line.amount.lineTotal
            }))
          }
        }
      },
      select: { id: true, invoiceNumber: true }
    });

    await tx.stockTransaction.createMany({
      data: invoiceLines.map((line) => ({
        productId: line.product.id,
        transactionType: StockTransactionType.SALE,
        quantityBoxes: line.boxes,
        referenceType: ReferenceType.INVOICE,
        referenceId: invoice.id,
        invoiceId: invoice.id,
        createdByUserId: userId,
        notes: `Billed through invoice ${invoice.invoiceNumber}`
      }))
    });

    // Money collected at the counter is saved in the same transaction as the
    // invoice — one row per tender, so a cash + UPI split stays two entries
    // with their own account and reference. Amounts are NOT capped at the
    // bill: paying extra settles old balance or pays ahead.
    let receivedNow = 0;
    for (const tender of salePayments(input)) {
      const amount = roundMoney(Math.max(0, Number(tender.amount) || 0));
      if (amount <= 0) continue;
      receivedNow = roundMoney(receivedNow + amount);
      const payment = await tx.payment.create({
        data: {
          id: tender.paymentId || createId("payment"),
          partyId: order.partyId,
          invoiceId: invoice.id,
          amount,
          paymentMode: paymentModeMap[tender.mode] ?? PrismaPaymentMode.CASH,
          account: tender.account || null,
          referenceNumber: tender.referenceNumber || null,
          collectedByUserId: userId,
          collectedByUsername: collectedByUsername ?? null
        },
        select: { id: true }
      });
      await queueFactorySync(tx, "PAYMENT", payment.id);
    }
    if (receivedNow > 0) await syncInvoicePaymentTotals(tx, invoice.id);
    await queueFactorySync(tx, "INVOICE", invoice.id);

    const billedBySku = new Map(invoiceLines.map((line) => [line.product.sku, line.boxes]));
    for (const item of order.items) {
      const billed = billedBySku.get(item.product.sku) ?? 0;
      if (item.deliveredQuantityBoxes !== billed || item.returnedQuantityBoxes !== 0) {
        await tx.orderItem.update({ where: { id: item.id }, data: { deliveredQuantityBoxes: billed, returnedQuantityBoxes: 0 } });
      }
    }
    await tx.order.update({ where: { id: order.id }, data: { status: OrderStatus.BILLED } });

    return { orderId: order.id, invoiceId: invoice.id, alreadyBilled: false };
  }, writeTransactionOptions);

  invalidateCache("erp:orders", "erp:invoices", "erp:stock", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  const [order, invoice, stock] = await Promise.all([getOrder(result.orderId), getInvoice(result.invoiceId), vehicleStock(stockVehicleIdUsed)]);
  return { order, invoice, stock, alreadyBilled: result.alreadyBilled };
}

const paymentModeMap: Record<PaymentMode, PrismaPaymentMode> = {
  Cash: PrismaPaymentMode.CASH,
  UPI: PrismaPaymentMode.UPI,
  "Bank transfer": PrismaPaymentMode.BANK_TRANSFER,
  Cheque: PrismaPaymentMode.CHEQUE,
  Other: PrismaPaymentMode.OTHER
};

/**
 * Money taken against a counter's older dues, with no bill today — the shop
 * clearing earlier balance. Recorded against the party rather than an invoice,
 * so it reduces what partyOutstanding() reports without pretending to settle
 * any particular bill.
 */
/** A collection repeating one made this recently needs the collector to confirm it. */
const REPEAT_WINDOW_MS = 15 * 60 * 1000;
/** HTTP status for "looks like a repeat, confirm": the phone asks, then resends with allowRepeat. */
export const REPEAT_STATUS = 428;

export type CounterTender = { mode: PaymentMode; amount: number; account?: string; referenceNumber?: string };

export async function recordPartyPayment(input: {
  partyNumber: string;
  /** One entry per tender: a shop can clear dues part in cash and part by UPI. */
  tenders: CounterTender[];
  notes?: string;
  /** Client-generated, so a retried request cannot collect twice. */
  paymentId?: string;
  /** Staff login taking the money. */
  collectedByUsername?: string;
  /** Skip the "already collected" check: the collector confirmed a second collection. */
  allowRepeat?: boolean;
}) {
  const userId = await getDefaultUserId();
  const tenders = input.tenders
    .map((tender) => ({ ...tender, amount: roundMoney(Math.max(0, Number(tender.amount) || 0)) }))
    .filter((tender) => tender.amount > 0);
  if (!tenders.length) throw new BusinessRuleError("Enter a valid amount.", 400);

  const result = await prisma.$transaction(async (tx) => {
    const party = await tx.party.findUnique({ where: { partyNumber: input.partyNumber }, select: { id: true } });
    if (!party) throw new BusinessRuleError("Counter not found.", 404);

    // A retry must hand back the receipt already issued, never a second one.
    if (input.paymentId) {
      const existing = await tx.payment.findUnique({ where: { id: input.paymentId }, select: { receiptNumber: true } });
      if (existing) {
        const siblings = await tx.payment.findMany({ where: { receiptNumber: existing.receiptNumber }, select: { amount: true } });
        return {
          receiptNumber: existing.receiptNumber ?? "",
          amount: roundMoney(siblings.reduce((total, row) => total + Number(row.amount), 0))
        };
      }
    }

    // The same amount from the same counter a few minutes ago is almost always
    // the form opened again and saved twice (RCP-2026-0006/0007, 14 Dec).
    // Ask first; the collector can still confirm a genuine second payment.
    if (!input.allowRepeat) {
      const total = roundMoney(tenders.reduce((sum, tender) => sum + tender.amount, 0));
      const recent = await tx.payment.findMany({
        where: { partyId: party.id, invoiceId: null, receiptNumber: { not: null }, createdAt: { gte: new Date(Date.now() - REPEAT_WINDOW_MS) } },
        select: { receiptNumber: true, amount: true, createdAt: true }
      });
      const byReceipt = new Map<string, { amount: number; at: Date }>();
      for (const row of recent) {
        const entry = byReceipt.get(row.receiptNumber!) ?? { amount: 0, at: row.createdAt };
        byReceipt.set(row.receiptNumber!, { amount: roundMoney(entry.amount + Number(row.amount)), at: entry.at });
      }
      const repeat = [...byReceipt.entries()].find(([, entry]) => entry.amount === total);
      if (repeat) {
        const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(repeat[1].at);
        throw new BusinessRuleError(`₹${total.toLocaleString("en-IN")} was already collected from this counter at ${time} (${repeat[0]}).`, REPEAT_STATUS);
      }
    }

    // One number for the whole collection; each tender is a line on it.
    const receiptNumber = await allocateReceiptNumber(tx);
    for (const [index, tender] of tenders.entries()) {
      const payment = await tx.payment.create({
        data: {
          // The caller's id anchors the first row, so the retry check above finds it.
          id: index === 0 ? input.paymentId || createId("payment") : createId("payment"),
          partyId: party.id,
          // No invoiceId on purpose: this is on account, not against one bill.
          receiptNumber,
          amount: tender.amount,
          paymentMode: paymentModeMap[tender.mode] ?? PrismaPaymentMode.CASH,
          account: tender.account || null,
          referenceNumber: tender.referenceNumber || null,
          notes: input.notes || "Old balance collected at the counter",
          collectedByUserId: userId,
          collectedByUsername: input.collectedByUsername ?? null
        },
        select: { id: true }
      });
      await queueFactorySync(tx, "PAYMENT", payment.id);
    }
    return { receiptNumber, amount: roundMoney(tenders.reduce((total, tender) => total + tender.amount, 0)) };
  }, writeTransactionOptions);

  invalidateCache("erp:invoices", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  return result;
}

/** Append-only payment: inserts one row and recomputes the invoice totals. Never rewrites the invoice. */
export async function recordPayment(input: { invoiceId: string; amount: number; mode: PaymentMode; account?: string; referenceNumber?: string; notes?: string; paymentId?: string; collectedByUsername?: string }) {
  const userId = await getDefaultUserId();
  const invoiceId = await prisma.$transaction(async (tx) => {
    const [invoice] = await tx.$queryRaw<{ id: string; partyId: string; totalAmount: Prisma.Decimal; paidAmount: Prisma.Decimal }[]>`
      SELECT "id", "partyId", "totalAmount", "paidAmount" FROM "invoices"
      WHERE "id" = ${input.invoiceId} OR "invoiceNumber" = ${input.invoiceId}
      FOR UPDATE
    `;
    if (!invoice) throw new BusinessRuleError("Invoice not found.", 404);
    if (input.paymentId && (await tx.payment.findUnique({ where: { id: input.paymentId }, select: { id: true } }))) {
      return invoice.id; // retry of a payment that was already saved
    }
    // Not capped at the bill's due: paying extra settles old balance / pays ahead.
    const amount = roundMoney(Math.max(0, Number(input.amount) || 0));
    if (amount <= 0) throw new BusinessRuleError("Enter a valid amount.", 400);
    const payment = await tx.payment.create({
      data: {
        id: input.paymentId || createId("payment"),
        partyId: invoice.partyId,
        invoiceId: invoice.id,
        amount,
        paymentMode: paymentModeMap[input.mode] ?? PrismaPaymentMode.CASH,
        account: input.account || null,
        referenceNumber: input.referenceNumber || null,
        notes: input.notes || null,
        collectedByUserId: userId,
        collectedByUsername: input.collectedByUsername ?? null
      },
      select: { id: true }
    });
    await syncInvoicePaymentTotals(tx, invoice.id);
    await queueFactorySync(tx, "PAYMENT", payment.id);
    return invoice.id;
  }, writeTransactionOptions);

  invalidateCache("erp:invoices", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  return getInvoice(invoiceId);
}

/**
 * Replaces ONE vehicle's stock (other vehicles are untouched) and records what was loaded/unloaded,
 * so the Daily Stock Report can show "loaded today" separately from "sold today".
 */
export async function saveVehicleStock(vehicleId: string, items: SaleLine[]) {
  if (!vehicleId) throw new BusinessRuleError("Vehicle is required.", 400);
  const userId = await getDefaultUserId();
  const wanted = new Map<string, number>();
  for (const item of items) if (item.boxes > 0) wanted.set(item.sku, Math.floor(item.boxes));

  await prisma.$transaction(async (tx) => {
    const current = await lockVehicleStock(tx, vehicleId);
    const currentByProduct = new Map<string, number>();
    for (const row of current) if (!currentByProduct.has(row.productId)) currentByProduct.set(row.productId, row.quantityBoxes);

    const products = wanted.size
      ? await tx.product.findMany({ where: { sku: { in: [...wanted.keys()] } }, select: { id: true, sku: true } })
      : [];
    if (products.length !== wanted.size) throw new BusinessRuleError("One or more products are not in the product master.", 400);
    const wantedByProduct = new Map(products.map((product) => [product.id, wanted.get(product.sku) ?? 0]));

    const now = new Date();
    const movements: Prisma.StockTransactionCreateManyInput[] = [];
    for (const productId of new Set([...currentByProduct.keys(), ...wantedByProduct.keys()])) {
      const delta = (wantedByProduct.get(productId) ?? 0) - (currentByProduct.get(productId) ?? 0);
      if (!delta) continue;
      movements.push({
        // Explicit id so each movement can be mirrored to the factory as a transfer order.
        id: createId("stocktx"),
        productId,
        transactionType: delta > 0 ? StockTransactionType.INWARD : StockTransactionType.ADJUSTMENT,
        quantityBoxes: delta,
        referenceType: ReferenceType.MANUAL,
        referenceId: stockLoadRef(vehicleId),
        transactionDate: now,
        createdByUserId: userId,
        notes: delta > 0 ? "Loaded into vehicle" : "Removed from vehicle"
      });
    }

    await tx.stockTransaction.deleteMany({ where: { referenceType: ReferenceType.MANUAL, referenceId: stockSnapshotRef(vehicleId) } });
    const snapshot: Prisma.StockTransactionCreateManyInput[] = [...wantedByProduct.entries()].map(([productId, boxes]) => ({
      productId,
      transactionType: StockTransactionType.ADJUSTMENT,
      quantityBoxes: boxes,
      referenceType: ReferenceType.MANUAL,
      referenceId: stockSnapshotRef(vehicleId),
      transactionDate: now,
      createdByUserId: userId,
      notes: "Delivery vehicle stock snapshot"
    }));
    if (snapshot.length || movements.length) await tx.stockTransaction.createMany({ data: [...snapshot, ...movements] });

    // Mirror each load/unload into the factory as a Factory↔cart transfer order.
    for (const movement of movements) await queueFactorySync(tx, "VEHICLE_LOAD", movement.id as string);
  }, writeTransactionOptions);

  invalidateCache("erp:stock", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  return vehicleStock(vehicleId);
}

/** Back Office hands a collected (marketing) order to a delivery / ready-stock vehicle. */
export async function assignOrderToVehicle(orderId: string, vehicle: { id: string; number: string }) {
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { OR: [{ id: orderId }, { orderNumber: orderId }] }, include: { assignedVehicle: true } });
    if (!order) throw new BusinessRuleError("Order not found.", 404);
    if (order.status === OrderStatus.BILLED || order.status === OrderStatus.DELIVERED) throw new BusinessRuleError("This order is already delivered.");
    const metadata = orderMetadataFromNotes(order.notes);
    const target = await findOrCreateVehicle(tx, { assignedVehicleId: vehicle.id, assignedVehicleNumber: vehicle.number });
    await tx.order.update({
      where: { id: order.id },
      data: {
        assignedVehicleId: target?.id ?? null,
        status: OrderStatus.DISPATCHED,
        notes: orderMetadataToNotes({
          ...metadata,
          // Remember who collected the order before it is handed over (for the marketing daily report).
          collectedVehicleId: metadata.collectedVehicleId ?? (metadata.source === "MARKETING" ? toLocalVehicleId(order.assignedVehicle?.vehicleNumber, order.assignedVehicleId) : undefined)
        })
      }
    });
  }, writeTransactionOptions);
  invalidateCache("erp:orders", "erp:bootstrap");
  return getOrder(orderId);
}

type DsrProductRow = { sku: string; productName: string; loaded: number; removed: number; sold: number; soldAmount: number; inVehicle: number };

/** One row per bill of the day: billed, received (split cash / UPI), and the UPI reference. */
export type DsrBillRow = {
  invoiceId: string;
  invoiceNumber: string;
  orderNumber: string | null;
  partyName: string;
  billAmount: number;
  receivedAmount: number;
  cashAmount: number;
  upiAmount: number;
  paymentModes: string | null;
  upiReference: string | null;
};

export type DailyStockReport = {
  date: string;
  vehicleId: string;
  orders: { id: string; orderNumber: string; partyName: string; partyNumber: string; totalAmount: number; status: string; createdAt: string }[];
  storesVisited: number;
  orderAmount: number;
  invoiceCount: number;
  soldAmount: number;
  collectedAmount: number;
  /** Day's collections split by tender, for counting cash against the phone. */
  cashCollected: number;
  upiCollected: number;
  bills: DsrBillRow[];
  products: DsrProductRow[];
  totals: { loaded: number; sold: number; inVehicle: number };
};

/** One round trip per section, all aggregated in SQL, for any vehicle and any date. */
export async function dailyStockReport(vehicleId: string, kind: "MARKETING" | "DELIVERY", date: string): Promise<DailyStockReport> {
  const vehicleNumber = toDatabaseVehicleNumber(vehicleId) ?? vehicleId;
  const day = Prisma.sql`${date}::date`;
  const localDate = (column: Prisma.Sql) => Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${APP_TIME_ZONE})::date`;

  const ordersQuery = prisma.$queryRaw<{ id: string; orderNumber: string; partyName: string; partyNumber: string; totalAmount: Prisma.Decimal; status: string; createdAt: Date }[]>`
    WITH o AS (
      SELECT o.*, CASE WHEN o."notes" LIKE '{%' THEN o."notes"::jsonb END AS meta, v."vehicleNumber"
      FROM "orders" o LEFT JOIN "vehicles" v ON v."id" = o."assignedVehicleId"
      WHERE ${localDate(Prisma.sql`o."createdAt"`)} = ${day}
    )
    SELECT o."id", o."orderNumber", p."name" AS "partyName", p."partyNumber", o."totalAmount", o."status"::text AS status, o."createdAt"
    FROM o JOIN "parties" p ON p."id" = o."partyId"
    WHERE ${kind === "MARKETING"
      ? Prisma.sql`o.meta->>'source' = 'MARKETING' AND (o.meta->>'collectedVehicleId' = ${vehicleId} OR (o.meta->>'collectedVehicleId' IS NULL AND o."vehicleNumber" = ${vehicleNumber}))`
      : Prisma.sql`COALESCE(o.meta->>'source', '') <> 'MARKETING' AND (o.meta->>'collectedVehicleId' = ${vehicleId} OR o."vehicleNumber" = ${vehicleNumber})`}
    ORDER BY o."createdAt"
  `;

  if (kind === "MARKETING") {
    const orders = await ordersQuery;
    return {
      date,
      vehicleId,
      orders: orders.map((order) => ({ ...order, totalAmount: Number(order.totalAmount), createdAt: order.createdAt.toISOString() })),
      storesVisited: new Set(orders.map((order) => order.partyNumber)).size,
      orderAmount: roundMoney(orders.reduce((total, order) => total + Number(order.totalAmount), 0)),
      invoiceCount: 0,
      soldAmount: 0,
      collectedAmount: 0,
      cashCollected: 0,
      upiCollected: 0,
      bills: [],
      products: [],
      totals: { loaded: 0, sold: 0, inVehicle: 0 }
    };
  }

  // Bill-by-bill cash sheet: each invoice of the day with what was received
  // against it (any date) and the UPI references, so the evening cash count can
  // be verified line by line and printed.
  const billsQuery = prisma.$queryRaw<{ invoiceId: string; invoiceNumber: string; orderNumber: string | null; partyName: string; billAmount: Prisma.Decimal; receivedAmount: Prisma.Decimal | null; cashAmount: Prisma.Decimal | null; upiAmount: Prisma.Decimal | null; paymentModes: string | null; upiReference: string | null }[]>`
    SELECT i."id" AS "invoiceId", i."invoiceNumber", o."orderNumber", p."name" AS "partyName",
           i."totalAmount" AS "billAmount",
           pay.received AS "receivedAmount", pay.cash AS "cashAmount", pay.upi AS "upiAmount",
           pay.modes AS "paymentModes", pay.upi_refs AS "upiReference"
    FROM "invoices" i
    JOIN "orders" o ON o."id" = i."orderId"
    JOIN "vehicles" v ON v."id" = o."assignedVehicleId"
    JOIN "parties" p ON p."id" = i."partyId"
    LEFT JOIN LATERAL (
      SELECT SUM(pm."amount") AS received,
             SUM(pm."amount") FILTER (WHERE pm."paymentMode" = 'CASH') AS cash,
             SUM(pm."amount") FILTER (WHERE pm."paymentMode" = 'UPI') AS upi,
             string_agg(DISTINCT pm."paymentMode"::text, ', ') AS modes,
             string_agg(pm."referenceNumber", ', ') FILTER (WHERE pm."paymentMode" = 'UPI' AND NULLIF(pm."referenceNumber", '') IS NOT NULL) AS upi_refs
      FROM "payments" pm WHERE pm."invoiceId" = i."id"
    ) pay ON TRUE
    WHERE v."vehicleNumber" = ${vehicleNumber} AND ${localDate(Prisma.sql`i."invoiceDate"`)} = ${day}
    ORDER BY i."invoiceDate"
  `;

  const [orders, bills, productRows, invoiceTotals] = await Promise.all([
    ordersQuery,
    billsQuery,
    prisma.$queryRaw<{ sku: string; productName: string; loaded: bigint; removed: bigint; sold: bigint; soldAmount: Prisma.Decimal; inVehicle: bigint }[]>`
      WITH loads AS (
        SELECT st."productId",
               SUM(GREATEST(st."quantityBoxes", 0)) AS loaded,
               SUM(GREATEST(-st."quantityBoxes", 0)) AS removed
        FROM "stock_transactions" st
        WHERE st."referenceType" = 'MANUAL' AND st."referenceId" = ${stockLoadRef(vehicleId)}
          AND ${localDate(Prisma.sql`st."transactionDate"`)} = ${day}
        GROUP BY st."productId"
      ), sales AS (
        SELECT ii."productId", SUM(ii."quantityBoxes") AS sold, SUM(ii."lineTotal") AS amount
        FROM "invoice_items" ii
        JOIN "invoices" i ON i."id" = ii."invoiceId"
        JOIN "orders" o ON o."id" = i."orderId"
        JOIN "vehicles" v ON v."id" = o."assignedVehicleId"
        WHERE v."vehicleNumber" = ${vehicleNumber} AND ${localDate(Prisma.sql`i."invoiceDate"`)} = ${day}
        GROUP BY ii."productId"
      ), stock AS (
        SELECT DISTINCT ON (st."productId") st."productId", st."quantityBoxes" AS boxes
        FROM "stock_transactions" st
        WHERE st."referenceType" = 'MANUAL' AND st."referenceId" = ${stockSnapshotRef(vehicleId)}
        ORDER BY st."productId", st."transactionDate" DESC
      ), ids AS (
        SELECT "productId" FROM loads UNION SELECT "productId" FROM sales UNION SELECT "productId" FROM stock WHERE boxes > 0
      )
      SELECT p."sku", p."invoicePrintName" AS "productName",
             COALESCE(l.loaded, 0)::bigint AS loaded, COALESCE(l.removed, 0)::bigint AS removed,
             COALESCE(s.sold, 0)::bigint AS sold, COALESCE(s.amount, 0) AS "soldAmount",
             COALESCE(k.boxes, 0)::bigint AS "inVehicle"
      FROM ids
      JOIN "products" p ON p."id" = ids."productId"
      LEFT JOIN loads l ON l."productId" = ids."productId"
      LEFT JOIN sales s ON s."productId" = ids."productId"
      LEFT JOIN stock k ON k."productId" = ids."productId"
      ORDER BY COALESCE(s.sold, 0) DESC, p."invoicePrintName"
    `,
    prisma.$queryRaw<{ invoiceCount: bigint; soldAmount: Prisma.Decimal | null; collectedAmount: Prisma.Decimal | null }[]>`
      SELECT COUNT(*) AS "invoiceCount", SUM(i."totalAmount") AS "soldAmount",
             (SELECT SUM(pay."amount") FROM "payments" pay
               JOIN "invoices" i2 ON i2."id" = pay."invoiceId"
               JOIN "orders" o2 ON o2."id" = i2."orderId"
               JOIN "vehicles" v2 ON v2."id" = o2."assignedVehicleId"
               WHERE v2."vehicleNumber" = ${vehicleNumber} AND ${localDate(Prisma.sql`pay."paymentDate"`)} = ${day}) AS "collectedAmount"
      FROM "invoices" i
      JOIN "orders" o ON o."id" = i."orderId"
      JOIN "vehicles" v ON v."id" = o."assignedVehicleId"
      WHERE v."vehicleNumber" = ${vehicleNumber} AND ${localDate(Prisma.sql`i."invoiceDate"`)} = ${day}
    `
  ]);

  const products = productRows.map((row) => ({
    sku: row.sku,
    productName: row.productName,
    loaded: Number(row.loaded),
    removed: Number(row.removed),
    sold: Number(row.sold),
    soldAmount: Number(row.soldAmount),
    inVehicle: Number(row.inVehicle)
  }));
  const totals = invoiceTotals[0];
  return {
    date,
    vehicleId,
    orders: orders.map((order) => ({ ...order, totalAmount: Number(order.totalAmount), createdAt: order.createdAt.toISOString() })),
    storesVisited: new Set(orders.map((order) => order.partyNumber)).size,
    orderAmount: roundMoney(orders.reduce((total, order) => total + Number(order.totalAmount), 0)),
    invoiceCount: Number(totals?.invoiceCount ?? 0),
    soldAmount: Number(totals?.soldAmount ?? 0),
    collectedAmount: Number(totals?.collectedAmount ?? 0),
    cashCollected: roundMoney(bills.reduce((total, bill) => total + Number(bill.cashAmount ?? 0), 0)),
    upiCollected: roundMoney(bills.reduce((total, bill) => total + Number(bill.upiAmount ?? 0), 0)),
    bills: bills.map((bill) => ({
      invoiceId: bill.invoiceId,
      invoiceNumber: bill.invoiceNumber,
      orderNumber: bill.orderNumber,
      partyName: bill.partyName,
      billAmount: Number(bill.billAmount),
      receivedAmount: Number(bill.receivedAmount ?? 0),
      cashAmount: Number(bill.cashAmount ?? 0),
      upiAmount: Number(bill.upiAmount ?? 0),
      paymentModes: bill.paymentModes,
      upiReference: bill.upiReference
    })),
    products,
    totals: {
      loaded: products.reduce((total, row) => total + row.loaded, 0),
      sold: products.reduce((total, row) => total + row.sold, 0),
      inVehicle: products.reduce((total, row) => total + row.inVehicle, 0)
    }
  };
}
