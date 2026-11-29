import { CustomerCategory, InvoicePaymentStatus, OrderStatus, PaymentMode as PrismaPaymentMode, Prisma, ReferenceType, StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { DeliveryStockItem, LocalInvoice, LocalOrder, LocalOrderItem, LocalPayment, normalizeInvoice, PaymentMode } from "@/lib/local-erp";
import { flushFactorySync, queueFactorySync } from "@/lib/factory/factory-sync";
import { defaultVehicles } from "@/lib/operations";
import { cached, invalidateCache } from "@/lib/server-cache";

const orderInclude = {
  party: { include: { route: true } },
  assignedRoute: true,
  assignedVehicle: true,
  assignedDeliveryPerson: true,
  items: { include: { product: true } }
} satisfies Prisma.OrderInclude;

const invoiceInclude = {
  party: { include: { route: true } },
  order: { include: { assignedVehicle: true, assignedDeliveryPerson: true } },
  items: { include: { product: true } },
  payments: true
} satisfies Prisma.InvoiceInclude;

type DbOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type DbInvoice = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

type ListOptions = {
  limit?: number;
  cursor?: string;
  status?: LocalOrder["status"];
  vehicleId?: string;
  /** Only return records created on/after this date. Pending orders are always returned. */
  since?: Date;
};

const pendingOrderStatuses = [OrderStatus.DRAFT, OrderStatus.CONFIRMED, OrderStatus.READY_FOR_DISPATCH, OrderStatus.DISPATCHED];

const writeTransactionOptions = {
  maxWait: 10000,
  timeout: 30000
};

function toNumber(value: Prisma.Decimal | number | string | null | undefined) {
  if (value == null) return 0;
  return Number(value);
}

function toOrderStatus(status: LocalOrder["status"]): OrderStatus {
  return status === "BILLED" ? OrderStatus.BILLED : status === "DELIVERED" ? OrderStatus.DELIVERED : status === "DISPATCHED" ? OrderStatus.DISPATCHED : status === "CONFIRMED" ? OrderStatus.CONFIRMED : OrderStatus.DRAFT;
}

function fromOrderStatus(status: OrderStatus): LocalOrder["status"] {
  if (status === OrderStatus.BILLED || status === OrderStatus.DELIVERED || status === OrderStatus.DISPATCHED || status === OrderStatus.CONFIRMED) return status;
  return "DRAFT";
}

function toPaymentMode(mode: PaymentMode): PrismaPaymentMode {
  if (mode === "UPI") return PrismaPaymentMode.UPI;
  if (mode === "Bank transfer") return PrismaPaymentMode.BANK_TRANSFER;
  if (mode === "Cheque") return PrismaPaymentMode.CHEQUE;
  if (mode === "Other") return PrismaPaymentMode.OTHER;
  return PrismaPaymentMode.CASH;
}

function fromPaymentMode(mode: PrismaPaymentMode): PaymentMode {
  if (mode === PrismaPaymentMode.UPI) return "UPI";
  if (mode === PrismaPaymentMode.BANK_TRANSFER) return "Bank transfer";
  if (mode === PrismaPaymentMode.CHEQUE) return "Cheque";
  if (mode === PrismaPaymentMode.OTHER) return "Other";
  return "Cash";
}

function fromInvoicePaymentStatus(status: InvoicePaymentStatus): LocalInvoice["paymentStatus"] {
  if (status === InvoicePaymentStatus.PAID) return "Paid";
  if (status === InvoicePaymentStatus.PARTIALLY_PAID) return "Partially Paid";
  return "Unpaid";
}

type OrderMetadata = Pick<LocalOrder, "source" | "createdByUsername" | "createdByName" | "submittedToBackOfficeAt" | "collectedVehicleId">;

export function orderMetadataFromNotes(notes?: string | null): OrderMetadata {
  if (!notes) return {};
  try {
    const parsed = JSON.parse(notes) as OrderMetadata;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function orderMetadataToNotes(order: OrderMetadata) {
  if (!order.source && !order.createdByUsername && !order.createdByName && !order.submittedToBackOfficeAt && !order.collectedVehicleId) return null;
  return JSON.stringify({
    source: order.source,
    createdByUsername: order.createdByUsername,
    createdByName: order.createdByName,
    submittedToBackOfficeAt: order.submittedToBackOfficeAt,
    collectedVehicleId: order.collectedVehicleId
  });
}

function toInvoicePaymentStatus(status: LocalInvoice["paymentStatus"]): InvoicePaymentStatus {
  if (status === "Paid") return InvoicePaymentStatus.PAID;
  if (status === "Partially Paid") return InvoicePaymentStatus.PARTIALLY_PAID;
  return InvoicePaymentStatus.UNPAID;
}

export function toLocalVehicleId(vehicleNumber?: string | null, databaseVehicleId?: string | null) {
  // Case-insensitive: the factory has respelled carts before (CowFiroz → CoWFiroz).
  const wanted = (vehicleNumber ?? "").toLowerCase();
  const savedVehicle = defaultVehicles.find((vehicle) => vehicle.number.toLowerCase() === wanted || vehicle.id === vehicleNumber);
  return savedVehicle?.id ?? databaseVehicleId ?? undefined;
}

export function toDatabaseVehicleNumber(vehicleId?: string) {
  if (!vehicleId) return undefined;
  return defaultVehicles.find((vehicle) => vehicle.id === vehicleId || vehicle.number === vehicleId)?.number ?? vehicleId;
}

export function dbOrderItemToLocal(item: DbOrder["items"][number] | DbInvoice["items"][number]): LocalOrderItem {
  const product = item.product;
  const quantityBoxes = "orderedQuantityBoxes" in item ? item.orderedQuantityBoxes : item.quantityBoxes;

  return {
    sku: product.sku,
    productName: product.invoicePrintName,
    packSize: product.packSize,
    unitsPerBox: product.unitsPerBox,
    boxes: quantityBoxes,
    deliveredBoxes: "deliveredQuantityBoxes" in item ? item.deliveredQuantityBoxes : quantityBoxes,
    returnedBoxes: "returnedQuantityBoxes" in item ? item.returnedQuantityBoxes : 0,
    rate: toNumber(item.rate),
    gstRate: toNumber(item.gstRate),
    taxableValue: "taxableValue" in item ? toNumber(item.taxableValue) : toNumber(item.lineTotal),
    gstAmount: "gstAmount" in item ? toNumber(item.gstAmount) : 0,
    lineTotal: toNumber(item.lineTotal)
  };
}

export function dbOrderToLocal(order: DbOrder): LocalOrder {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    partyNumber: order.party.partyNumber,
    partyName: order.party.name,
    phone: order.party.phone,
    routeCode: order.assignedRoute?.code ?? order.party.route?.code ?? order.party.beatCode ?? "",
    assignedVehicleId: toLocalVehicleId(order.assignedVehicle?.vehicleNumber, order.assignedVehicleId),
    assignedVehicleNumber: order.assignedVehicle?.vehicleNumber,
    assignedDeliveryPersonId: order.assignedDeliveryPersonId ?? undefined,
    assignedDeliveryPersonName: order.assignedDeliveryPerson?.name,
    ...orderMetadataFromNotes(order.notes),
    status: fromOrderStatus(order.status),
    createdAt: order.createdAt.toISOString(),
    items: order.items.map(dbOrderItemToLocal),
    totalAmount: toNumber(order.totalAmount)
  };
}

export function dbInvoiceToLocal(invoice: DbInvoice): LocalInvoice {
  return normalizeInvoice({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    orderId: invoice.orderId ?? undefined,
    orderNumber: invoice.order?.orderNumber ?? "",
    partyNumber: invoice.party.partyNumber,
    partyName: invoice.customerName || invoice.party.name,
    phone: invoice.party.phone,
    routeCode: invoice.party.route?.code ?? invoice.party.beatCode ?? "",
    billingAddress: invoice.billingAddress || undefined,
    gstNumber: invoice.gstNumber || undefined,
    assignedVehicleId: toLocalVehicleId(invoice.order?.assignedVehicle?.vehicleNumber, invoice.order?.assignedVehicleId),
    assignedVehicleNumber: invoice.order?.assignedVehicle?.vehicleNumber,
    assignedDeliveryPersonName: invoice.order?.assignedDeliveryPerson?.name,
    invoiceDate: invoice.invoiceDate.toISOString(),
    items: invoice.items.map(dbOrderItemToLocal),
    subtotalAmount: toNumber(invoice.subtotalAmount),
    gstAmount: toNumber(invoice.gstAmount),
    totalAmount: toNumber(invoice.totalAmount),
    oldBalance: toNumber(invoice.previousBalance),
    totalBalanceDue: toNumber(invoice.balanceAmount),
    paidAmount: toNumber(invoice.paidAmount),
    balanceDue: toNumber(invoice.balanceAmount),
    paymentStatus: fromInvoicePaymentStatus(invoice.paymentStatus),
    payments: invoice.payments.map((payment): LocalPayment => ({
      id: payment.id,
      date: payment.paymentDate.toISOString(),
      amount: toNumber(payment.amount),
      mode: fromPaymentMode(payment.paymentMode),
      referenceNumber: payment.referenceNumber ?? "",
      account: payment.account ?? undefined,
      notes: payment.notes ?? undefined
    }))
  });
}

// Until server-side login exists every write is attributed to the oldest user.
// The lookup is cached for the life of the process instead of running inside every write.
let defaultUserIdPromise: Promise<string> | null = null;

export function getDefaultUserId() {
  defaultUserIdPromise ??= prisma.user
    .findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } })
    .then((user) => {
      if (!user) throw new Error("No user found. Run npm run db:seed before writing orders or invoices.");
      return user.id;
    })
    .catch((error) => {
      defaultUserIdPromise = null;
      throw error;
    });
  return defaultUserIdPromise;
}

/** Allocates ORD-YYYY-#### on the server so two phones can never create the same number. */
export async function allocateOrderNumber(tx: Prisma.TransactionClient, date = new Date()) {
  const prefix = `ORD-${date.getFullYear()}-`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
  const [row] = await tx.$queryRaw<{ last: number | null }[]>`
    SELECT MAX(NULLIF(regexp_replace(substr("orderNumber", ${prefix.length + 1}::int), '\D', '', 'g'), '')::int) AS last
    FROM "orders"
    WHERE "orderNumber" LIKE ${prefix + "%"}
  `;
  return `${prefix}${String((row?.last ?? 0) + 1).padStart(4, "0")}`;
}

async function findPartyByNumber(tx: Prisma.TransactionClient, partyNumber: string) {
  return tx.party.findUniqueOrThrow({ where: { partyNumber } });
}

export async function productIdBySku(tx: Prisma.TransactionClient, skus: string[]) {
  const uniqueSkus = [...new Set(skus)];
  const products = await tx.product.findMany({
    where: { sku: { in: uniqueSkus } },
    select: { id: true, sku: true }
  });
  const productMap = new Map(products.map((product) => [product.sku, product.id]));
  const missingSku = uniqueSkus.find((sku) => !productMap.has(sku));
  if (missingSku) throw new Error(`Product not found for SKU ${missingSku}.`);
  return productMap;
}

export async function findOrCreateVehicle(tx: Prisma.TransactionClient, order: Pick<LocalOrder, "assignedVehicleId" | "assignedVehicleNumber">) {
  const vehicleNumber = order.assignedVehicleNumber ?? order.assignedVehicleId;
  if (!vehicleNumber) return null;

  return tx.vehicle.upsert({
    where: { vehicleNumber },
    update: {},
    create: { vehicleNumber }
  });
}

export async function listOrders(options: ListOptions = {}) {
  const limit = Math.min(Math.max(options.limit ?? 250, 1), 500);
  const databaseVehicleNumber = toDatabaseVehicleNumber(options.vehicleId);
  const sinceKey = options.since ? options.since.toISOString().slice(0, 10) : "ALL";
  const cacheKey = `erp:orders:${limit}:${options.cursor ?? "first"}:${options.status ?? "ALL"}:${databaseVehicleNumber ?? "ALL"}:${sinceKey}`;

  return cached(cacheKey, 3000, async () => {
    const vehicle = databaseVehicleNumber
      ? await prisma.vehicle.findUnique({ where: { vehicleNumber: databaseVehicleNumber }, select: { id: true } })
      : null;
    const orders = await prisma.order.findMany({
      where: {
        status: options.status ? toOrderStatus(options.status) : undefined,
        assignedVehicleId: databaseVehicleNumber ? vehicle?.id ?? "__missing_vehicle__" : undefined,
        ...(options.since ? { OR: [{ status: { in: pendingOrderStatuses } }, { createdAt: { gte: options.since } }] } : {})
      },
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      take: limit,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {})
    });
    return orders.map(dbOrderToLocal);
  });
}

export async function getOrder(id: string) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id }, { orderNumber: id }] },
    include: orderInclude
  });
  return order ? dbOrderToLocal(order) : null;
}

export async function upsertLocalOrder(order: LocalOrder) {
  const userId = await getDefaultUserId();
  const savedOrder = await prisma.$transaction(async (tx) => {
    const party = await findPartyByNumber(tx, order.partyNumber);
    const existing = await tx.order.findFirst({ where: { OR: [{ id: order.id }, { orderNumber: order.orderNumber }] }, select: { id: true, orderNumber: true } });
    const orderNumber = existing?.id === order.id ? existing.orderNumber : await allocateOrderNumber(tx);
    const vehicle = await findOrCreateVehicle(tx, order);
    const route = order.routeCode ? await tx.route.findUnique({ where: { code: order.routeCode } }) : null;
    const subtotal = order.items.reduce((total, item) => total + item.taxableValue, 0);
    const gst = order.items.reduce((total, item) => total + item.gstAmount, 0);

    const savedOrder = await tx.order.upsert({
      where: { id: order.id },
      update: {
        partyId: party.id,
        assignedRouteId: route?.id ?? party.routeId,
        assignedVehicleId: vehicle?.id,
        notes: orderMetadataToNotes(order),
        status: toOrderStatus(order.status),
        subtotalAmount: subtotal,
        gstAmount: gst,
        totalAmount: order.totalAmount
      },
      create: {
        id: order.id,
        orderNumber,
        partyId: party.id,
        createdByUserId: userId,
        assignedRouteId: route?.id ?? party.routeId,
        assignedVehicleId: vehicle?.id,
        notes: orderMetadataToNotes(order),
        status: toOrderStatus(order.status),
        subtotalAmount: subtotal,
        gstAmount: gst,
        totalAmount: order.totalAmount
      }
    });

    await tx.orderItem.deleteMany({ where: { orderId: savedOrder.id } });

    const productMap = await productIdBySku(tx, order.items.map((item) => item.sku));
    await tx.orderItem.createMany({
      data: order.items.map((item) => ({
        orderId: savedOrder.id,
        productId: productMap.get(item.sku) ?? "",
        orderedQuantityBoxes: item.boxes,
        deliveredQuantityBoxes: item.deliveredBoxes,
        returnedQuantityBoxes: item.returnedBoxes,
        rate: item.rate,
        gstRate: item.gstRate,
        lineTotal: item.lineTotal
      }))
    });

    // Mirror new orders into the factory database (idempotent on retries/edits).
    await queueFactorySync(tx, "ORDER", savedOrder.id);

    return tx.order.findUniqueOrThrow({ where: { id: savedOrder.id }, include: orderInclude });
  }, writeTransactionOptions).then(dbOrderToLocal);

  invalidateCache("erp:orders", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  return savedOrder;
}

export async function replaceOrders(orders: LocalOrder[]) {
  for (const order of orders) {
    await upsertLocalOrder(order);
  }
  invalidateCache("erp:orders", "erp:bootstrap");
  return listOrders();
}

export async function listInvoices(options: Pick<ListOptions, "limit" | "cursor" | "vehicleId" | "since"> = {}) {
  const limit = Math.min(Math.max(options.limit ?? 250, 1), 500);
  const databaseVehicleNumber = toDatabaseVehicleNumber(options.vehicleId);
  const sinceKey = options.since ? options.since.toISOString().slice(0, 10) : "ALL";
  const cacheKey = `erp:invoices:${limit}:${options.cursor ?? "first"}:${databaseVehicleNumber ?? "ALL"}:${sinceKey}`;

  return cached(cacheKey, 3000, async () => {
    const vehicle = databaseVehicleNumber
      ? await prisma.vehicle.findUnique({ where: { vehicleNumber: databaseVehicleNumber }, select: { id: true } })
      : null;
    const invoices = await prisma.invoice.findMany({
      where: {
        order: databaseVehicleNumber ? { assignedVehicleId: vehicle?.id ?? "__missing_vehicle__" } : undefined,
        ...(options.since ? { OR: [{ invoiceDate: { gte: options.since } }, { paymentStatus: { not: InvoicePaymentStatus.PAID } }] } : {})
      },
      include: invoiceInclude,
      orderBy: { invoiceDate: "desc" },
      take: limit,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {})
    });
    return invoices.map(dbInvoiceToLocal);
  });
}

export async function getInvoice(id: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { OR: [{ id }, { invoiceNumber: id }] },
    include: invoiceInclude
  });
  return invoice ? dbInvoiceToLocal(invoice) : null;
}

export async function upsertLocalInvoice(input: LocalInvoice) {
  const invoice = normalizeInvoice(input);

  const userId = await getDefaultUserId();
  const savedInvoice = await prisma.$transaction(async (tx) => {
    const party = await findPartyByNumber(tx, invoice.partyNumber ?? "");
    const order = invoice.orderId
      ? await tx.order.findFirst({ where: { OR: [{ id: invoice.orderId }, { orderNumber: invoice.orderNumber }] }, include: { assignedVehicle: true } })
      : null;
    const previousItems = await tx.invoiceItem.findMany({
      where: { invoice: { invoiceNumber: invoice.invoiceNumber } },
      select: { productId: true, quantityBoxes: true }
    });

    const savedInvoice = await tx.invoice.upsert({
      where: { invoiceNumber: invoice.invoiceNumber },
      update: {
        partyId: party.id,
        orderId: order?.id,
        customerName: invoice.partyName,
        billingAddress: party.billingAddress,
        gstNumber: party.gstNumber,
        subtotalAmount: invoice.subtotalAmount,
        gstAmount: invoice.gstAmount,
        totalAmount: invoice.totalAmount
      },
      create: {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceDate: new Date(invoice.invoiceDate),
        partyId: party.id,
        orderId: order?.id,
        customerName: invoice.partyName,
        billingAddress: party.billingAddress,
        gstNumber: party.gstNumber,
        subtotalAmount: invoice.subtotalAmount,
        gstAmount: invoice.gstAmount,
        totalAmount: invoice.totalAmount,
        paidAmount: 0,
        balanceAmount: invoice.totalAmount,
        previousBalance: await partyOutstanding(tx, party.id, party.openingBalance),
        createdByUserId: userId
      }
    });

    await tx.invoiceItem.deleteMany({ where: { invoiceId: savedInvoice.id } });
    await tx.stockTransaction.deleteMany({
      where: {
        invoiceId: savedInvoice.id,
        transactionType: StockTransactionType.SALE
      }
    });

    const productMap = await productIdBySku(tx, invoice.items.map((item) => item.sku));
    await tx.invoiceItem.createMany({
      data: invoice.items.map((item) => ({
        invoiceId: savedInvoice.id,
        productId: productMap.get(item.sku) ?? "",
        quantityBoxes: item.boxes,
        rate: item.rate,
        gstRate: item.gstRate,
        taxableValue: item.taxableValue,
        gstAmount: item.gstAmount,
        lineTotal: item.lineTotal
      }))
    });

    // Editing an invoice moves the difference back into / out of the vehicle's stock.
    const stockVehicleId = order?.assignedVehicle ? toLocalVehicleId(order.assignedVehicle.vehicleNumber, order.assignedVehicleId) : undefined;
    if (stockVehicleId) {
      const delta = new Map<string, number>();
      for (const item of previousItems) delta.set(item.productId, (delta.get(item.productId) ?? 0) + item.quantityBoxes);
      for (const item of invoice.items) {
        const productId = productMap.get(item.sku) ?? "";
        delta.set(productId, (delta.get(productId) ?? 0) - item.boxes);
      }
      await adjustVehicleStock(tx, stockVehicleId, delta, userId);
    }

    const saleTransactions = invoice.items.filter((item) => item.boxes > 0);
    if (saleTransactions.length) {
      await tx.stockTransaction.createMany({
        data: saleTransactions.map((item) => ({
          productId: productMap.get(item.sku) ?? "",
          transactionType: StockTransactionType.SALE,
          quantityBoxes: item.boxes,
          referenceType: ReferenceType.INVOICE,
          referenceId: savedInvoice.id,
          invoiceId: savedInvoice.id,
          transactionDate: new Date(invoice.invoiceDate),
          createdByUserId: userId,
          notes: `Billed through invoice ${savedInvoice.invoiceNumber}`
        }))
      });
    }

    // Payments are append-only: existing rows are never deleted or rewritten by an invoice edit.
    const knownPaymentIds = new Set(
      (await tx.payment.findMany({ where: { invoiceId: savedInvoice.id }, select: { id: true } })).map((payment) => payment.id)
    );
    const newPayments = invoice.payments.filter((payment) => !knownPaymentIds.has(payment.id));
    if (newPayments.length) {
      await tx.payment.createMany({
        data: newPayments.map((payment) => ({
          id: payment.id,
          partyId: party.id,
          invoiceId: savedInvoice.id,
          paymentDate: new Date(payment.date),
          amount: payment.amount,
          paymentMode: toPaymentMode(payment.mode),
          referenceNumber: payment.referenceNumber,
          account: payment.account ?? null,
          collectedByUserId: userId,
          notes: payment.notes
        }))
      });
    }
    await syncInvoicePaymentTotals(tx, savedInvoice.id);

    // Mirror the bill and any new payments into the factory database.
    await queueFactorySync(tx, "INVOICE", savedInvoice.id);
    for (const payment of newPayments) await queueFactorySync(tx, "PAYMENT", payment.id);

    return tx.invoice.findUniqueOrThrow({ where: { id: savedInvoice.id }, include: invoiceInclude });
  }, writeTransactionOptions).then(dbInvoiceToLocal);

  invalidateCache("erp:invoices", "erp:orders", "erp:stock", "erp:bootstrap");
  void flushFactorySync().catch(() => undefined);
  return savedInvoice;
}

export async function replaceInvoices(invoices: LocalInvoice[]) {
  for (const invoice of invoices) {
    await upsertLocalInvoice(invoice);
  }
  invalidateCache("erp:invoices", "erp:orders", "erp:stock", "erp:bootstrap");
  return listInvoices();
}

/**
 * Adds (positive) or removes (negative) boxes from a vehicle's current stock.
 * Throws if the vehicle would go below zero, so an edit can never sell stock that is not in the van.
 */
export async function adjustVehicleStock(tx: Prisma.TransactionClient, vehicleId: string, deltaByProductId: Map<string, number>, userId: string) {
  const changes = [...deltaByProductId.entries()].filter(([, delta]) => delta !== 0);
  if (!changes.length) return;
  const rows = await tx.$queryRaw<{ id: string; productId: string; quantityBoxes: number }[]>`
    SELECT "id", "productId", "quantityBoxes" FROM "stock_transactions"
    WHERE "referenceType" = 'MANUAL' AND "referenceId" = ${`delivery-stock:${vehicleId}`}
    ORDER BY "transactionDate" DESC
    FOR UPDATE
  `;
  const byProduct = new Map<string, { id: string; quantityBoxes: number }>();
  for (const row of rows) if (!byProduct.has(row.productId)) byProduct.set(row.productId, row);
  for (const [productId, delta] of changes) {
    const row = byProduct.get(productId);
    const next = (row?.quantityBoxes ?? 0) + delta;
    if (next < 0) {
      const product = await tx.product.findUnique({ where: { id: productId }, select: { invoicePrintName: true } });
      throw Object.assign(new Error(`Not enough stock for ${product?.invoicePrintName ?? "this product"}. In vehicle: ${row?.quantityBoxes ?? 0}.`), { status: 409 });
    }
    if (row) {
      await tx.stockTransaction.update({ where: { id: row.id }, data: { quantityBoxes: next, transactionDate: new Date() } });
    } else {
      await tx.stockTransaction.create({
        data: {
          productId,
          transactionType: StockTransactionType.ADJUSTMENT,
          quantityBoxes: next,
          referenceType: ReferenceType.MANUAL,
          referenceId: `delivery-stock:${vehicleId}`,
          createdByUserId: userId,
          notes: "Delivery vehicle stock snapshot"
        }
      });
    }
  }
}

/**
 * What the party owes before the invoice being created:
 * factory opening balance + every bill ever made − every rupee ever received.
 * Payments count whether or not they are tied to a bill, and an overpayment
 * (paying off old balance, paying ahead) simply pushes this negative.
 */
export async function partyOutstanding(tx: Prisma.TransactionClient, partyId: string, openingBalance: Prisma.Decimal | number) {
  const [row] = await tx.$queryRaw<{ billed: Prisma.Decimal | null; received: Prisma.Decimal | null }[]>`
    SELECT (SELECT COALESCE(SUM("totalAmount"), 0) FROM "invoices" WHERE "partyId" = ${partyId}) AS billed,
           (SELECT COALESCE(SUM("amount"), 0) FROM "payments" WHERE "partyId" = ${partyId}) AS received
  `;
  return Math.round((toNumber(openingBalance) + toNumber(row?.billed) - toNumber(row?.received)) * 100) / 100;
}

/**
 * Recomputes paid/balance/status from the payments table so they can never
 * drift. Deliberately unclamped: paid can exceed the bill (old balance or
 * advance), in which case the bill's balance goes negative and the extra
 * reduces the party's running balance.
 */
export async function syncInvoicePaymentTotals(tx: Prisma.TransactionClient, invoiceId: string) {
  await tx.$executeRaw`
    UPDATE "invoices" AS i
    SET "paidAmount" = p.paid,
        "balanceAmount" = i."totalAmount" - p.paid,
        "paymentStatus" = (CASE WHEN p.paid <= 0 THEN 'UNPAID' WHEN p.paid >= i."totalAmount" THEN 'PAID' ELSE 'PARTIALLY_PAID' END)::"InvoicePaymentStatus",
        "updatedAt" = NOW()
    FROM (SELECT COALESCE(SUM("amount"), 0) AS paid FROM "payments" WHERE "invoiceId" = ${invoiceId}) AS p
    WHERE i."id" = ${invoiceId}
  `;
}

export async function listDeliveryStock() {
  return cached("erp:stock", 5000, async () => {
    const transactions = await prisma.stockTransaction.findMany({
      where: { referenceType: ReferenceType.MANUAL, referenceId: { startsWith: "delivery-stock:" } },
      include: { product: true },
      orderBy: { transactionDate: "desc" }
    });

    const seen = new Set<string>();
    const stock: DeliveryStockItem[] = [];

    for (const transaction of transactions) {
      const vehicleId = transaction.referenceId?.replace("delivery-stock:", "") ?? "";
      const key = `${vehicleId}:${transaction.product.sku}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (transaction.quantityBoxes <= 0) continue;
      stock.push({
        vehicleId,
        sku: transaction.product.sku,
        boxes: transaction.quantityBoxes,
        updatedAt: transaction.transactionDate.toISOString()
      });
    }

    return stock;
  });
}

export async function replaceDeliveryStock(stock: DeliveryStockItem[]) {
  const userId = await getDefaultUserId();

  await prisma.$transaction(async (tx) => {
    await tx.stockTransaction.deleteMany({
      where: { referenceType: ReferenceType.MANUAL, referenceId: { startsWith: "delivery-stock:" } }
    });

    if (stock.length) {
      const productMap = await productIdBySku(tx, stock.map((item) => item.sku));
      await tx.stockTransaction.createMany({
        data: stock.map((item) => ({
          productId: productMap.get(item.sku) ?? "",
          transactionType: StockTransactionType.ADJUSTMENT,
          quantityBoxes: item.boxes,
          referenceType: ReferenceType.MANUAL,
          referenceId: `delivery-stock:${item.vehicleId}`,
          transactionDate: new Date(item.updatedAt),
          createdByUserId: userId,
          notes: "Delivery vehicle stock snapshot"
        }))
      });
    }
  }, writeTransactionOptions);

  invalidateCache("erp:stock", "erp:bootstrap");
  return listDeliveryStock();
}
