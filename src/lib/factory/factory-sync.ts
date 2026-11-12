import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";
import { erpProducts } from "@/lib/products";

/**
 * Pushes the app's orders, bills and payments into the factory database so the
 * factory's PgAdmin / Access reports always show the same business as the app.
 *
 * How a write flows:
 *   1. The app transaction calls queueFactorySync(tx, kind, appId) — one outbox
 *      row, committed atomically with the order/invoice/payment itself.
 *   2. After commit the caller fires flushFactorySync() (fire-and-forget).
 *   3. The flusher runs each PENDING job against the factory database. A job
 *      that fails keeps its error and is retried on the next flush, so a
 *      factory outage delays the mirror but never loses or blocks a bill.
 *
 * Factory-side conventions (copied from how Back Office's own entries look):
 *   - tbl_order_header/details: one row per order, item = factory item name.
 *   - tbl_masteraccountstable: billing = debit party / credit Sales;
 *     payment = debit cash-or-bank account / credit party.
 *   - tbl_itemstockledger: one row per billed item with quantityout and a
 *     running closing stock for the Factory location.
 *   - every row the app writes carries entry_source = 'Application'; rows made
 *     in PgAdmin / Access default to 'Factory' (see scripts/setup-factory-db.ts).
 */

export type FactorySyncKind = "ORDER" | "INVOICE" | "PAYMENT";

const ENTRY_SOURCE_APP = "Application";
const SOURCE_MODULE_APP = "APP";
const FACTORY_LOCATION = process.env.FACTORY_LOCATION_ID?.trim() || "Factory";
const MAX_ATTEMPTS = 10;

/** Factory item name (tbl_itemmaster.item_name) by app SKU, e.g. PM-1250CVPP → 1250CVPP. */
const factoryItemNameBySku = new Map(erpProducts.map((product) => [product.sku, product.sourceCode || product.sourceName]));

/** The factory works in IST; its date columns are plain dates. */
function factoryDate(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

/**
 * Queue a mirror write. MUST be called inside the same app transaction as the
 * row it mirrors, so the outbox can never miss a committed write.
 */
export async function queueFactorySync(tx: Prisma.TransactionClient, kind: FactorySyncKind, appId: string) {
  if (!factorySyncEnabled()) return;
  await tx.factorySyncJob.upsert({
    where: { kind_appId: { kind, appId } },
    // A re-queue of an already-synced row (e.g. an invoice edit) re-runs the
    // executor; executors are idempotent via factoryRef, so nothing double-posts.
    update: { status: "PENDING", lastError: null },
    create: { kind, appId }
  });
}

let flushPromise: Promise<void> | null = null;
let rerunRequested = false;

/**
 * Push every pending job to the factory database. Single-flight per process,
 * but a call that arrives mid-flush requests one more pass — otherwise a job
 * committed while a flush was already reading the queue would sit PENDING
 * until some later write happened to come along.
 */
export function flushFactorySync() {
  if (!factorySyncEnabled()) return Promise.resolve();
  if (flushPromise) {
    rerunRequested = true;
    return flushPromise;
  }
  flushPromise = (async () => {
    do {
      rerunRequested = false;
      await runFlush();
    } while (rerunRequested);
  })().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

async function runFlush() {
  // Oldest first so an order lands before the invoice that references it.
  const jobs = await prisma.factorySyncJob.findMany({
    where: { status: "PENDING", attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { createdAt: "asc" },
    take: 50
  });

  for (const job of jobs) {
    try {
      const factoryRef = await runJob(job.kind as FactorySyncKind, job.appId, job.factoryRef);
      await prisma.factorySyncJob.update({
        where: { id: job.id },
        data: { status: "SYNCED", factoryRef: factoryRef ?? job.factoryRef, lastError: null, attempts: { increment: 1 } }
      });
    } catch (error) {
      const attempts = job.attempts + 1;
      await prisma.factorySyncJob.update({
        where: { id: job.id },
        data: {
          attempts,
          status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
          lastError: error instanceof Error ? error.message : String(error)
        }
      });
    }
  }
}

/** Re-arm FAILED jobs (admin action) and flush. */
export async function retryFailedFactorySync() {
  await prisma.factorySyncJob.updateMany({ where: { status: "FAILED" }, data: { status: "PENDING", attempts: 0 } });
  await flushFactorySync();
}

export async function factorySyncStatus() {
  const [counts, recent] = await Promise.all([
    prisma.factorySyncJob.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.factorySyncJob.findMany({ orderBy: { updatedAt: "desc" }, take: 30 })
  ]);
  return {
    enabled: factorySyncEnabled(),
    counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
    recent
  };
}

async function runJob(kind: FactorySyncKind, appId: string, existingRef: string | null) {
  if (kind === "ORDER") return syncOrder(appId, existingRef);
  if (kind === "INVOICE") return syncInvoice(appId, existingRef);
  return syncPayment(appId, existingRef);
}

function itemNameFor(sku: string, printName: string) {
  const name = factoryItemNameBySku.get(sku);
  if (!name) throw new Error(`No factory item mapping for SKU ${sku} (${printName}). Add it to the product master.`);
  return name;
}

/* ------------------------------------------------------------------ */
/* ORDER → tbl_order_header + tbl_order_details                        */
/* ------------------------------------------------------------------ */

async function syncOrder(orderId: string, existingRef: string | null) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { party: true, items: { include: { product: true } } }
  });
  if (!order) throw new Error("Order no longer exists in the app database.");

  const factory = factoryDb();
  const appTag = `${order.orderNumber} (Chills ERP)`;

  // Idempotent: the app order number is stamped into ledger_folio.
  const existing = existingRef
    ? [{ order_no: Number(existingRef) }]
    : await factory.$queryRaw<{ order_no: number }[]>`SELECT order_no FROM tbl_order_header WHERE ledger_folio = ${appTag} LIMIT 1`;
  if (existing.length) return String(existing[0].order_no);

  const lines = order.items
    .filter((item) => item.orderedQuantityBoxes > 0)
    .map((item) => ({
      item: itemNameFor(item.product.sku, item.product.invoicePrintName),
      qty: item.orderedQuantityBoxes,
      rate: Number(item.rate)
    }));

  return factory.$transaction(async (ftx) => {
    const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
      INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, status, created_at, desp_type, ledger_folio, location_id, entry_source)
      VALUES (nextval('tbl_order_header_order_no_seq'), 'APP', ${factoryDate(order.orderDate)}::date, ${order.party.name}, 'OrderReceived', NOW(), 2, ${appTag}, ${FACTORY_LOCATION}, ${ENTRY_SOURCE_APP})
      RETURNING order_no
    `;
    for (const line of lines) {
      await ftx.$executeRaw`
        INSERT INTO tbl_order_details (line_id, order_no, item, qty, rate, bbd, scheme, entry_source)
        VALUES (nextval('tbl_order_details_line_id_seq'), ${header.order_no}, ${line.item}, ${line.qty}, ${line.rate}, 0, 0, ${ENTRY_SOURCE_APP})
      `;
    }
    return String(header.order_no);
  });
}

/* ------------------------------------------------------------------ */
/* INVOICE → accounts debit/credit + stock out + order status           */
/* ------------------------------------------------------------------ */

async function syncInvoice(invoiceId: string, existingRef: string | null) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { party: true, order: true, items: { include: { product: true } } }
  });
  if (!invoice) throw new Error("Invoice no longer exists in the app database.");

  const factory = factoryDb();
  const details = `Bill No: ${invoice.invoiceNumber} (Chills ERP)`;

  // Idempotent: one Sales entry per bill number.
  const posted = existingRef
    ? [{ id: Number(existingRef) }]
    : await factory.$queryRaw<{ id: number }[]>`
        SELECT id FROM tbl_masteraccountstable WHERE details = ${details} AND credit_account = 'Sales' LIMIT 1
      `;
  if (posted.length) return String(posted[0].id);

  const lines = invoice.items
    .filter((item) => item.quantityBoxes > 0)
    .map((item) => ({
      item: itemNameFor(item.product.sku, item.product.invoicePrintName),
      qty: item.quantityBoxes
    }));

  // The matching factory order (written by the ORDER job), if there is one.
  const orderJob = invoice.orderId
    ? await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "ORDER", appId: invoice.orderId } }, select: { factoryRef: true } })
    : null;

  const transactionDate = factoryDate(invoice.invoiceDate);

  return factory.$transaction(async (ftx) => {
    // 1. Party owes the business: debit party, credit Sales.
    const [entry] = await ftx.$queryRaw<{ id: number }[]>`
      INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module, entry_source)
      VALUES (nextval('tbl_masteraccountstable_id_seq'), ${transactionDate}::date, ${invoice.party.name}, 'Sales', ${details}, ${Number(invoice.totalAmount)}, ${FACTORY_LOCATION}, ${SOURCE_MODULE_APP}, ${ENTRY_SOURCE_APP})
      RETURNING id
    `;

    // 2. Billed boxes leave factory stock: one ledger row per item with a
    //    running closing balance, same shape the factory's own entries use.
    for (const line of lines) {
      const [item] = await ftx.$queryRaw<{ item_code: string }[]>`
        SELECT item_code FROM tbl_itemmaster WHERE item_name = ${line.item} LIMIT 1
      `;
      const itemCode = item?.item_code ?? line.item;
      const [last] = await ftx.$queryRaw<{ closingstock: number | null }[]>`
        SELECT closingstock FROM tbl_itemstockledger
        WHERE itemcode = ${itemCode} AND location = ${FACTORY_LOCATION}
        ORDER BY transactiondate DESC, transactionid DESC
        LIMIT 1
      `;
      const opening = Number(last?.closingstock ?? 0);
      await ftx.$executeRaw`
        INSERT INTO tbl_itemstockledger (transactionid, transactiondate, location, itemcode, openingstock, quantityin, quantityout, closingstock, batchno, entry_source)
        VALUES (nextval('tbl_itemstockledger_transactionid_seq'), NOW(), ${FACTORY_LOCATION}, ${itemCode}, ${opening}, 0, ${line.qty}, ${opening - line.qty}, ${invoice.invoiceNumber}, ${ENTRY_SOURCE_APP})
      `;
    }

    // 3. Close the loop on the factory order, when the bill came from one.
    if (orderJob?.factoryRef) {
      await ftx.$executeRaw`
        UPDATE tbl_order_header
        SET bill_no = ${invoice.invoiceNumber}, status = 'InvoiceGenerated', dispatch_date = ${transactionDate}::date, dispatch_location = ${FACTORY_LOCATION}
        WHERE order_no = ${Number(orderJob.factoryRef)}
      `;
    }

    return String(entry.id);
  });
}

/* ------------------------------------------------------------------ */
/* PAYMENT → debit cash/bank, credit party                              */
/* ------------------------------------------------------------------ */

function paymentDebitAccount(mode: string, account: string | null) {
  if (mode === "CASH") return "Cash Account Factory";
  if (mode === "UPI") return account ? `UPI ${account}` : "UPI";
  if (mode === "BANK_TRANSFER") return "Bank Transfer";
  if (mode === "CHEQUE") return "Cheque";
  return "Other Receipts";
}

async function syncPayment(paymentId: string, existingRef: string | null) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { party: true, invoice: { select: { invoiceNumber: true } } }
  });
  if (!payment) throw new Error("Payment no longer exists in the app database.");

  const factory = factoryDb();
  const reference = payment.referenceNumber ? `, Ref ${payment.referenceNumber}` : "";
  const bill = payment.invoice?.invoiceNumber ?? "account";
  const details = `Received against ${bill} (${payment.paymentMode}${reference}) [app:${payment.id}]`;

  // Idempotent: the app payment id is stamped into the details text.
  const posted = existingRef
    ? [{ id: Number(existingRef) }]
    : await factory.$queryRaw<{ id: number }[]>`
        SELECT id FROM tbl_masteraccountstable WHERE details LIKE ${`%[app:${payment.id}]%`} LIMIT 1
      `;
  if (posted.length) return String(posted[0].id);

  const [entry] = await factory.$queryRaw<{ id: number }[]>`
    INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module, entry_source)
    VALUES (nextval('tbl_masteraccountstable_id_seq'), ${factoryDate(payment.paymentDate)}::date, ${paymentDebitAccount(payment.paymentMode, payment.account)}, ${payment.party.name}, ${details}, ${Number(payment.amount)}, ${FACTORY_LOCATION}, ${SOURCE_MODULE_APP}, ${ENTRY_SOURCE_APP})
    RETURNING id
  `;
  return String(entry.id);
}
