import { Prisma, ReferenceType, StockTransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";
import { dsrJobId, syncDsrDay } from "@/lib/factory/dsr";
import { createId } from "@/lib/id";
import { defaultVehicles } from "@/lib/operations";
import { erpProducts } from "@/lib/products";
import { invalidateCache } from "@/lib/server-cache";

/**
 * Keeps the app and the factory database (ChillsAmo_ERP2627) telling the same
 * story, in both directions.
 *
 * The factory's stock engine is its ORDERS table — there is no separate stock
 * ledger in use. Its reporting functions compute, for any location L:
 *
 *   stock in  L  += order_details.qty where order_header.party_name       = L
 *   stock out L  -= order_details.qty where order_header.dispatch_location = L
 *   (both only when status = 'DeliveryAccountsCompleted')
 *
 * The delivery carts are locations: CowFiroz, CoWDharmendra, CowUmesh (their
 * exact spellings in tbl_partymaster, category 'Transfer'). So:
 *
 *   App → factory
 *   - order placed          → tbl_order_header/details, status OrderReceived
 *   - bill generated        → header gets bill_no, dispatch_location = cart,
 *                             status DeliveryAccountsCompleted (this is what
 *                             reduces the cart's stock in factory reports);
 *                             accounts entry debit party / credit Sales
 *   - payment received      → accounts entry debit cash-or-UPI / credit party
 *   - stock loaded in app   → "transfer order": party_name = cart,
 *                             dispatch_location = Factory (and the reverse for
 *                             stock taken off the cart)
 *
 *   Factory → app
 *   - a completed factory-entered order whose party_name is a cart (stock
 *     loaded via Access/PgAdmin) adds those boxes to the cart in the app;
 *     one whose dispatch_location is a cart removes them.
 *
 * Everything flows through the factory_sync_jobs outbox: queued in the same
 * transaction as the app write, pushed after commit, retried until it lands.
 * Rows the app writes carry entry_source='Mobile_PoS' and
 * location_id='Mobile_PoS'; factory rows default to 'Factory' — which is also
 * how the pull avoids re-importing its own work.
 */

export type FactorySyncKind = "ORDER" | "INVOICE" | "PAYMENT" | "VEHICLE_LOAD" | "PROSPECT" | "DSR";

/*
 * Which system wrote the row — NOT where stock moved and NOT the accounting
 * branch; those are dispatch_location and location_id. The factory's Access
 * front end writes "Access_ERP" in the same column.
 *
 * Rows written before this was agreed say "Application"; both values mean the
 * app, which is why the Factory->app pull excludes each of them.
 */
const ENTRY_SOURCE_APP = "Mobile_PoS";
const ENTRY_SOURCE_APP_LEGACY = "Application";
/*
 * The factory's own code for this app in tbl_source_modules ("Chills ERP App").
 * tbl_masteraccountstable.source_module is a foreign key onto that table, so
 * this string must exist there or every accounts insert is rejected — which is
 * exactly what happened when the module was renamed from APP to ERP_POS.
 */
const SOURCE_MODULE_APP = "ERP_POS";
/*
 * The three columns, kept strictly apart:
 *   dispatch_location — where stock physically left (CowFiroz, Factory). The
 *                       factory's stock reports read this, so it must stay the
 *                       cart and nothing else.
 *   entry_source      — which system wrote the row (beside Access_ERP).
 *   location_id       — which channel the row belongs to. For everything this
 *                       app writes that is the mobile point of sale, in orders
 *                       and accounts alike, so one filter finds all of it.
 * The cart name therefore appears once, in dispatch_location.
 */
const APP_LOCATION = "Mobile_PoS";
/** Stock sitting at the works, i.e. not on a cart. Only ever a stock location. */
const FACTORY_LOCATION = process.env.FACTORY_LOCATION_ID?.trim() || "Factory";
const STATUS_COMPLETED = "DeliveryAccountsCompleted";
/** Stock loads are filed as received, not completed; the factory closes them in its own workflow. */
const STATUS_RECEIVED = "OrderReceived";
const MAX_ATTEMPTS = 10;
/** The kinds that push TO the factory; the rest are pull bookkeeping. */
const PUSH_KINDS = ["ORDER", "INVOICE", "PAYMENT", "VEHICLE_LOAD", "PROSPECT", "DSR"];
const PULL_WATERMARK_KIND = "PULL_WATERMARK";
const PULL_KIND = "STOCK_PULL";

/** Factory item name (tbl_itemmaster.item_name) by app SKU, e.g. PM-1250CVPP → 1250CVPP. */
const factoryItemNameBySku = new Map(erpProducts.map((product) => [product.sku, product.sourceCode || product.sourceName]));
/** …and the reverse, lower-cased, for pulling factory-entered orders into the app. */
const skuByFactoryItemName = new Map(erpProducts.map((product) => [(product.sourceCode || product.sourceName).toLowerCase(), product.sku]));

/** Delivery carts: app vehicle id ↔ the factory's exact cart name. */
const cartVehicles = defaultVehicles.filter((vehicle) => vehicle.kind === "DELIVERY");
const cartNameByVehicleId = new Map(cartVehicles.map((vehicle) => [vehicle.id, vehicle.number]));
const vehicleIdByCartName = new Map(cartVehicles.map((vehicle) => [vehicle.number.toLowerCase(), vehicle.id]));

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

/**
 * Re-build one field person's Daily Sales Report for that day. Call it
 * whenever a visit, prospect or odometer reading of that day changes; queued
 * repeatedly it is still one job, and the run rebuilds the whole day.
 */
export async function queueDsrSync(tx: Prisma.TransactionClient, date: Date | string, username: string) {
  await queueFactorySync(tx, "DSR", dsrJobId(date, username));
}

let flushPromise: Promise<void> | null = null;
let rerunRequested = false;

/**
 * Push every pending job to the factory database and pull new factory-entered
 * cart stock back. Single-flight per process, but a call that arrives
 * mid-flush requests one more pass — otherwise a job committed while a flush
 * was already reading the queue would sit PENDING until some later write.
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
      await pullFactoryCartOrders().catch(() => undefined);
    } while (rerunRequested);
  })().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

async function runFlush() {
  // Oldest first so an order lands before the invoice that references it.
  const jobs = await prisma.factorySyncJob.findMany({
    // Push kinds only; the pull's own rows live in this table too.
    where: { status: "PENDING", attempts: { lt: MAX_ATTEMPTS }, kind: { in: PUSH_KINDS } },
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
  await prisma.factorySyncJob.updateMany({ where: { status: "FAILED", kind: { in: PUSH_KINDS } }, data: { status: "PENDING", attempts: 0 } });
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
  if (kind === "VEHICLE_LOAD") return syncVehicleLoad(appId, existingRef);
  if (kind === "PROSPECT") return syncProspect(appId, existingRef);
  if (kind === "PAYMENT") return syncPayment(appId, existingRef);
  // Always rebuilt, never short-circuited by an existing ref: the day changes.
  if (kind === "DSR") return syncDsrDay(appId, ensureProspectSynced);
  // No silent fallback: STOCK_PULL and PULL_WATERMARK are bookkeeping rows for
  // the Factory->app direction, and treating one as a payment reported the
  // nonsense "Payment no longer exists in the app database".
  throw new Error(`No executor for sync job kind ${kind}.`);
}

/* ------------------------------------------------------------------ */
/* PROSPECT → tbl_prospect_master (the marketing funnel)                */
/* ------------------------------------------------------------------ */

async function syncProspect(prospectId: string, existingRef: string | null) {
  if (existingRef) return existingRef;
  // The DSR job may have pushed it earlier in this same pass (it needs the id).
  const job = await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "PROSPECT", appId: prospectId } }, select: { factoryRef: true } });
  if (job?.factoryRef) return job.factoryRef;

  const prospect = await prisma.prospect.findUnique({ where: { id: prospectId } });
  if (!prospect) throw new Error("Prospect no longer exists in the app database.");

  const factory = factoryDb();
  const [row] = await factory.$queryRaw<{ prospect_id: number }[]>`
    INSERT INTO tbl_prospect_master
      (party_name, contact_name, primary_contact, exec_name, beat_code, interest_notes, first_visit_date, lead_status)
    VALUES (${prospect.name}, ${prospect.ownerName}, ${prospect.phone}, ${prospect.capturedByName},
            ${prospect.beatCode}, ${prospect.notes}, ${prospect.visitDate.toISOString().slice(0, 10)}::date, ${prospect.leadStatus})
    RETURNING prospect_id
  `;
  return String(row.prospect_id);
}

/** The factory prospect_id for an app prospect, pushing it now if its own job has not landed yet. */
async function ensureProspectSynced(prospectId: string) {
  const job = await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "PROSPECT", appId: prospectId } } });
  if (job?.factoryRef) return Number(job.factoryRef);
  const ref = await syncProspect(prospectId, null);
  await prisma.factorySyncJob.upsert({
    where: { kind_appId: { kind: "PROSPECT", appId: prospectId } },
    update: { status: "SYNCED", factoryRef: ref, lastError: null },
    create: { kind: "PROSPECT", appId: prospectId, status: "SYNCED", factoryRef: ref }
  });
  return Number(ref);
}

function itemNameFor(sku: string, printName: string) {
  const name = factoryItemNameBySku.get(sku);
  if (!name) throw new Error(`No factory item mapping for SKU ${sku} (${printName}). Add it to the factory item master.`);
  return name;
}

async function insertOrderDetails(ftx: Prisma.TransactionClient, orderNo: number, lines: { item: string; qty: number; rate: number }[]) {
  for (const line of lines) {
    await ftx.$executeRaw`
      INSERT INTO tbl_order_details (line_id, order_no, item, qty, rate, bbd, scheme, entry_source)
      VALUES (nextval('tbl_order_details_line_id_seq'), ${orderNo}, ${line.item}, ${line.qty}, ${line.rate}, 0, 0, ${ENTRY_SOURCE_APP})
    `;
  }
}

/* ------------------------------------------------------------------ */
/* ORDER → tbl_order_header + tbl_order_details (status OrderReceived) */
/* ------------------------------------------------------------------ */

async function syncOrder(orderId: string, existingRef: string | null) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { party: true, items: { include: { product: true } } }
  });
  if (!order) throw new Error("Order no longer exists in the app database.");

  // ledger_folio is left for the factory's accountants, so the job's own
  // factoryRef is the only link back — it is written in the same app
  // transaction as the order, so a retry can never post a second copy.
  if (existingRef) return existingRef;

  const factory = factoryDb();
  const lines = order.items
    .filter((item) => item.orderedQuantityBoxes > 0)
    .map((item) => ({
      item: itemNameFor(item.product.sku, item.product.invoicePrintName),
      qty: item.orderedQuantityBoxes,
      rate: Number(item.rate)
    }));

  return factory.$transaction(async (ftx) => {
    const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
      INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, status, created_at, desp_type, location_id, entry_source)
      VALUES (nextval('tbl_order_header_order_no_seq'), 'APP', ${factoryDate(order.orderDate)}::date, ${order.party.name}, ${STATUS_RECEIVED}, NOW(), 2, ${APP_LOCATION}, ${ENTRY_SOURCE_APP})
      RETURNING order_no
    `;
    await insertOrderDetails(ftx, header.order_no, lines);
    return String(header.order_no);
  });
}

/* ------------------------------------------------------------------ */
/* INVOICE → accounts entry + completed order (which IS the stock out)  */
/* ------------------------------------------------------------------ */

async function syncInvoice(invoiceId: string, existingRef: string | null) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      party: true,
      order: { include: { assignedVehicle: true } },
      items: { include: { product: true } }
    }
  });
  if (!invoice) throw new Error("Invoice no longer exists in the app database.");

  const factory = factoryDb();
  // The bill number alone — the accountants read this column, and the number
  // already says which cart sold it (CwF-001 = Firoz's first bill).
  const details = invoice.invoiceNumber;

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
      qty: item.quantityBoxes,
      rate: Number(item.rate)
    }));

  // Billing from a cart means the boxes leave that cart — the factory's stock
  // reports read this straight from dispatch_location.
  const vehicleNumber = invoice.order?.assignedVehicle?.vehicleNumber;
  const dispatchLocation = vehicleNumber && vehicleIdByCartName.has(vehicleNumber.toLowerCase()) ? vehicleNumber : vehicleNumber ?? FACTORY_LOCATION;

  // The matching factory order (written by the ORDER job), if there is one.
  const orderJob = invoice.orderId
    ? await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "ORDER", appId: invoice.orderId } }, select: { factoryRef: true } })
    : null;

  const transactionDate = factoryDate(invoice.invoiceDate);

  return factory.$transaction(async (ftx) => {
    // 1. Party owes the business: debit party, credit Sales.
    //    source_module = 'APP' is what marks this as ours, so no entry_source.
    const [entry] = await ftx.$queryRaw<{ id: number }[]>`
      INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module)
      VALUES (nextval('tbl_masteraccountstable_id_seq'), ${transactionDate}::date, ${invoice.party.name}, 'Sales', ${details}, ${Number(invoice.totalAmount)}, ${APP_LOCATION}, ${SOURCE_MODULE_APP})
      RETURNING id
    `;

    // 2. Complete the factory order so their stock engine counts the outflow.
    if (orderJob?.factoryRef) {
      const orderNo = Number(orderJob.factoryRef);
      await ftx.$executeRaw`
        UPDATE tbl_order_header
        SET bill_no = ${invoice.invoiceNumber}, status = ${STATUS_COMPLETED},
            dispatch_date = ${transactionDate}::date, dispatch_location = ${dispatchLocation}
        WHERE order_no = ${orderNo}
      `;
      // Billed quantities are the truth (partial delivery edits what was ordered).
      await ftx.$executeRaw`DELETE FROM tbl_order_details WHERE order_no = ${orderNo} AND entry_source IN (${ENTRY_SOURCE_APP}, ${ENTRY_SOURCE_APP_LEGACY})`;
      await insertOrderDetails(ftx, orderNo, lines);
    } else {
      // Bill without a mirrored order (e.g. pre-integration order): write the
      // completed order directly so the stock still moves.
      const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
        INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, bill_no, dispatch_location, dispatch_date, status, created_at, desp_type, location_id, entry_source)
        VALUES (nextval('tbl_order_header_order_no_seq'), 'APP', ${transactionDate}::date, ${invoice.party.name}, ${invoice.invoiceNumber}, ${dispatchLocation}, ${transactionDate}::date, ${STATUS_COMPLETED}, NOW(), 2, ${APP_LOCATION}, ${ENTRY_SOURCE_APP})
        RETURNING order_no
      `;
      await insertOrderDetails(ftx, header.order_no, lines);
    }

    return String(entry.id);
  });
}

/* ------------------------------------------------------------------ */
/* PAYMENT → debit cash/bank, credit party                              */
/* ------------------------------------------------------------------ */

/*
 * Every debit_account and credit_account in tbl_masteraccountstable is a
 * foreign key onto tbl_ledgermaster(account_name), so these strings are not
 * ours to invent — the app used to post "UPI Mahavir" and "Cash Account
 * Factory", neither of which is a real ledger account.
 *
 * The UI keeps the short names the collectors know (Vaishali, Mahavir, CBI);
 * they are translated to the ledger's own wording here, at the boundary.
 */
const LEDGER_CASH_ACCOUNT = "Cash Accounts Factory";
/** Where non-cash money lands when no specific account is named. */
const LEDGER_BANK_ACCOUNT = "CBI-Current";
const LEDGER_ACCOUNT_BY_UPI: Record<string, string> = {
  Vaishali: "Vaishali Begani CBI Account",
  Mahavir: "Mahavir Chand Jain - HUF",
  CBI: "CBI-Current"
};

function paymentDebitAccount(mode: string, account: string | null) {
  if (mode === "CASH") return LEDGER_CASH_ACCOUNT;
  if (mode === "UPI") {
    const ledgerAccount = account ? LEDGER_ACCOUNT_BY_UPI[account] : undefined;
    // Better a clear message here than a foreign key violation from Postgres.
    if (!ledgerAccount) throw new Error(`UPI account "${account ?? "(none)"}" has no ledger account. Add it to LEDGER_ACCOUNT_BY_UPI.`);
    return ledgerAccount;
  }
  // Cheques and card settlements reach the current account; so does anything else.
  return LEDGER_BANK_ACCOUNT;
}

async function syncPayment(paymentId: string, existingRef: string | null) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { party: true, invoice: { select: { invoiceNumber: true } } }
  });
  if (!payment) throw new Error("Payment no longer exists in the app database.");

  // The job's factoryRef is the record of having posted this payment. It has
  // to carry the weight here: with details holding only the bill number, a
  // cash+UPI split puts two rows on the same bill and the text alone can no
  // longer identify one of them.
  if (existingRef) return existingRef;

  const factory = factoryDb();
  // A bill identifies itself by its number; a collection against older dues
  // carries the receipt the shop was given.
  const details = payment.invoice?.invoiceNumber ?? payment.receiptNumber ?? "On account";
  const debitAccount = paymentDebitAccount(payment.paymentMode, payment.account);

  // Belt and braces for a job whose ref was lost: same bill, same account and
  // same amount is already-posted as far as this payment is concerned.
  const posted = await factory.$queryRaw<{ id: number }[]>`
    SELECT id FROM tbl_masteraccountstable
    WHERE details = ${details} AND debit_account = ${debitAccount}
      AND amount = ${Number(payment.amount)} AND source_module = ${SOURCE_MODULE_APP}
    LIMIT 1
  `;
  if (posted.length) return String(posted[0].id);

  const [entry] = await factory.$queryRaw<{ id: number }[]>`
    INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module)
    VALUES (nextval('tbl_masteraccountstable_id_seq'), ${factoryDate(payment.paymentDate)}::date, ${debitAccount}, ${payment.party.name}, ${details}, ${Number(payment.amount)}, ${APP_LOCATION}, ${SOURCE_MODULE_APP})
    RETURNING id
  `;
  return String(entry.id);
}

/* ------------------------------------------------------------------ */
/* VEHICLE_LOAD → transfer order (app-side cart loading)                */
/* ------------------------------------------------------------------ */

/**
 * One job per stock movement row written by "Load stock" in the app.
 * Positive boxes = Factory → cart (party_name = cart). Negative = cart →
 * Factory (dispatch_location = cart). Either way the factory's stock reports
 * see the same movement its own Access entry would have produced.
 */
async function syncVehicleLoad(stockTransactionId: string, existingRef: string | null) {
  const movement = await prisma.stockTransaction.findUnique({
    where: { id: stockTransactionId },
    include: { product: true }
  });
  if (!movement) throw new Error("Stock movement no longer exists in the app database.");

  const vehicleId = movement.referenceId?.replace("delivery-load:", "") ?? "";
  const cartName = cartNameByVehicleId.get(vehicleId);
  if (!cartName) return null; // not a delivery cart (nothing to mirror)
  if (!movement.quantityBoxes) return null;

  if (existingRef) return existingRef;

  const factory = factoryDb();
  const item = itemNameFor(movement.product.sku, movement.product.invoicePrintName);
  const boxes = Math.abs(movement.quantityBoxes);
  const into = movement.quantityBoxes > 0;
  const transactionDate = factoryDate(movement.transactionDate);

  return factory.$transaction(async (ftx) => {
    const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
      INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, dispatch_location, dispatch_date, status, created_at, desp_type, location_id, entry_source)
      VALUES (nextval('tbl_order_header_order_no_seq'), 'APP', ${transactionDate}::date,
              ${into ? cartName : FACTORY_LOCATION}, ${into ? FACTORY_LOCATION : cartName},
              ${transactionDate}::date, ${STATUS_RECEIVED}, NOW(), 2, ${APP_LOCATION}, ${ENTRY_SOURCE_APP})
      RETURNING order_no
    `;
    await insertOrderDetails(ftx, header.order_no, [{ item, qty: boxes, rate: 0 }]);
    return String(header.order_no);
  });
}

/* ------------------------------------------------------------------ */
/* Factory → app: cart stock entered in Access / PgAdmin                */
/* ------------------------------------------------------------------ */

type FactoryCartOrderRow = {
  order_no: number;
  party_name: string;
  dispatch_location: string | null;
  item: string;
  qty: number;
};

/**
 * Imports factory-entered cart movements into the app's vehicle stock, so a
 * load done in Access shows up on the delivery phone. Watermarked at setup
 * (history before the integration is not replayed) and deduplicated per
 * factory order via the jobs table, so each order applies exactly once.
 */
async function pullFactoryCartOrders() {
  if (!cartVehicles.length) return;
  const factory = factoryDb();

  const cartNames = cartVehicles.map((vehicle) => vehicle.number.toLowerCase());

  // First run: start from the present — never replay history.
  let watermark = await prisma.factorySyncJob.findUnique({
    where: { kind_appId: { kind: PULL_WATERMARK_KIND, appId: "cart-orders" } }
  });
  if (!watermark) {
    const [row] = await factory.$queryRaw<{ max: number | null }[]>`SELECT MAX(order_no) AS max FROM tbl_order_header`;
    watermark = await prisma.factorySyncJob.create({
      data: { kind: PULL_WATERMARK_KIND, appId: "cart-orders", status: "SYNCED", factoryRef: String(row?.max ?? 0) }
    });
    return;
  }
  const floor = Number(watermark.factoryRef ?? 0);

  // Both statuses count: a cart load is filed as OrderReceived (the factory
  // completes it later in its own workflow), and waiting for Completed meant
  // stock loaded in Access never reached the phone.
  const rows = await factory.$queryRaw<FactoryCartOrderRow[]>`
    SELECT h.order_no, h.party_name, h.dispatch_location, d.item, d.qty::float8 AS qty
    FROM tbl_order_header h
    JOIN tbl_order_details d ON d.order_no = h.order_no
    WHERE h.order_no > ${floor}
      AND h.status IN (${STATUS_RECEIVED}, ${STATUS_COMPLETED})
      AND COALESCE(h.entry_source, 'Factory') NOT IN (${ENTRY_SOURCE_APP}, ${ENTRY_SOURCE_APP_LEGACY})
      AND (LOWER(TRIM(h.party_name)) = ANY(${cartNames}) OR LOWER(TRIM(COALESCE(h.dispatch_location, ''))) = ANY(${cartNames}))
    ORDER BY h.order_no
  `;
  if (!rows.length) return;

  const byOrder = new Map<number, FactoryCartOrderRow[]>();
  for (const row of rows) {
    const list = byOrder.get(row.order_no) ?? [];
    list.push(row);
    byOrder.set(row.order_no, list);
  }

  let applied = false;
  for (const [orderNo, lines] of byOrder) {
    // Dedup: one STOCK_PULL job per factory order, claimed through the unique
    // index so a re-run (or a second worker) skips an order already imported.
    // createMany+skipDuplicates rather than create+catch, so losing the race
    // is silent instead of logging a constraint violation as an error.
    const appId = `factory-order-${orderNo}`;
    const claimed = await prisma.factorySyncJob.createMany({
      data: [{ kind: PULL_KIND, appId, status: "PENDING" }],
      skipDuplicates: true
    });
    if (!claimed.count) continue;
    const job = await prisma.factorySyncJob.findUniqueOrThrow({ where: { kind_appId: { kind: PULL_KIND, appId } } });

    try {
      // + boxes into the cart named as party, − boxes out of the cart dispatching.
      const deltaByVehicleSku = new Map<string, number>();
      for (const line of lines) {
        const sku = await resolveFactoryItemToSku(line.item);
        const boxes = Math.round(line.qty);
        if (!boxes) continue;
        const intoVehicle = vehicleIdByCartName.get(line.party_name.trim().toLowerCase());
        const outOfVehicle = vehicleIdByCartName.get((line.dispatch_location ?? "").trim().toLowerCase());
        if (intoVehicle) {
          const key = `${intoVehicle}:${sku}`;
          deltaByVehicleSku.set(key, (deltaByVehicleSku.get(key) ?? 0) + boxes);
        }
        if (outOfVehicle) {
          const key = `${outOfVehicle}:${sku}`;
          deltaByVehicleSku.set(key, (deltaByVehicleSku.get(key) ?? 0) - boxes);
        }
      }
      await applyCartDeltas(deltaByVehicleSku, orderNo);
      await prisma.factorySyncJob.update({ where: { id: job.id }, data: { status: "SYNCED", factoryRef: String(orderNo) } });
      applied = true;
    } catch (error) {
      await prisma.factorySyncJob.update({
        where: { id: job.id },
        data: { status: "FAILED", attempts: { increment: 1 }, lastError: error instanceof Error ? error.message : String(error) }
      });
    }
  }

  if (applied) invalidateCache("erp:stock", "erp:bootstrap");
}

async function resolveFactoryItemToSku(item: string) {
  const direct = skuByFactoryItemName.get(item.trim().toLowerCase());
  if (direct) return direct;
  // Access sometimes stores the item CODE (FG015) instead of the name.
  const factory = factoryDb();
  const [row] = await factory.$queryRaw<{ item_name: string }[]>`SELECT item_name FROM tbl_itemmaster WHERE item_code = ${item.trim()} LIMIT 1`;
  const viaCode = row ? skuByFactoryItemName.get(row.item_name.trim().toLowerCase()) : undefined;
  if (!viaCode) throw new Error(`Factory item "${item}" is not in the app's product master.`);
  return viaCode;
}

/** Applies pulled movements to the app's per-vehicle stock snapshot (and the load log the daily report reads). */
async function applyCartDeltas(deltaByVehicleSku: Map<string, number>, factoryOrderNo: number) {
  const changes = [...deltaByVehicleSku.entries()].filter(([, boxes]) => boxes !== 0);
  if (!changes.length) return;

  const user = await prisma.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!user) throw new Error("No app user exists to attribute the stock movement to.");

  const skus = [...new Set(changes.map(([key]) => key.split(":").slice(1).join(":")))];
  const products = await prisma.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } });
  const productBySku = new Map(products.map((product) => [product.sku, product.id]));

  await prisma.$transaction(async (tx) => {
    for (const [key, delta] of changes) {
      const [vehicleId, ...skuParts] = key.split(":");
      const sku = skuParts.join(":");
      const productId = productBySku.get(sku);
      if (!productId) throw new Error(`Product ${sku} missing from the app database.`);

      const [snapshot] = await tx.$queryRaw<{ id: string; quantityBoxes: number }[]>`
        SELECT "id", "quantityBoxes" FROM "stock_transactions"
        WHERE "referenceType" = 'MANUAL' AND "referenceId" = ${`delivery-stock:${vehicleId}`} AND "productId" = ${productId}
        ORDER BY "transactionDate" DESC
        LIMIT 1
        FOR UPDATE
      `;
      const next = Math.max(0, (snapshot?.quantityBoxes ?? 0) + delta);
      if (snapshot) {
        await tx.stockTransaction.update({ where: { id: snapshot.id }, data: { quantityBoxes: next, transactionDate: new Date() } });
      } else {
        await tx.stockTransaction.create({
          data: {
            productId,
            transactionType: StockTransactionType.ADJUSTMENT,
            quantityBoxes: next,
            referenceType: ReferenceType.MANUAL,
            referenceId: `delivery-stock:${vehicleId}`,
            createdByUserId: user.id,
            notes: "Delivery vehicle stock snapshot"
          }
        });
      }

      // The movement itself, so "loaded today" on the daily report includes it.
      await tx.stockTransaction.create({
        data: {
          id: createId("stocktx"),
          productId,
          transactionType: delta > 0 ? StockTransactionType.INWARD : StockTransactionType.ADJUSTMENT,
          quantityBoxes: delta,
          referenceType: ReferenceType.MANUAL,
          referenceId: `delivery-load:${vehicleId}`,
          createdByUserId: user.id,
          notes: `Loaded at the factory (order ${factoryOrderNo})`
        }
      });
    }
  });
}
