import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";
import { dsrJobId, syncDsrDay } from "@/lib/factory/dsr";
import { pullOpeningStock } from "@/lib/factory/opening-stock";
import { backfillUtr, writeBillUtr, writeUtr } from "@/lib/factory/utr";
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
 *   - cart stock on the phone = the cart's opening stock in tbl_item_opening
 *     minus what the app has billed since (src/lib/factory/opening-stock.ts).
 *     Factory orders are NOT replayed into cart stock.
 *
 * Everything flows through the factory_sync_jobs outbox: queued in the same
 * transaction as the app write, pushed after commit, retried until it lands.
 * Order rows the app writes carry source_module='ERP_POS'; their detail lines
 * carry entry_source='Mobile_PoS'.
 */

export type FactorySyncKind = "ORDER" | "INVOICE" | "PAYMENT" | "VEHICLE_LOAD" | "PROSPECT" | "DSR";

/*
 * tbl_order_details.entry_source for lines the app writes (the header no
 * longer has this column). Older lines say "Application"; both mean the app,
 * so re-billing an order replaces either.
 */
const ENTRY_SOURCE_APP = "Mobile_PoS";
const ENTRY_SOURCE_APP_LEGACY = "Application";
/*
 * The factory's own code for this app in tbl_source_modules ("Chills ERP App").
 * tbl_masteraccountstable.source_module is a foreign key onto that table, so
 * this string must exist there or every accounts insert is rejected — which is
 * exactly what happened when the module was renamed from APP to ERP_POS.
 * tbl_order_header.source_module gets the same value.
 */
const SOURCE_MODULE_APP = "ERP_POS";
/*
 * tbl_order_header, as the factory specified it (30 Nov 2026):
 *   dispatch_location — where stock physically left (a cart or Factory); the
 *                       factory's stock report reads this.
 *   location_id       — the stock point the order is served from, a row of
 *                       tbl_locations: the cart when billed/booked from van
 *                       stock, 'Factory' for a marketing order. Never Mobile_PoS.
 *   order_source      — who placed it: cart name, employee name, or 'Factory'.
 *   order_book_no     — NULL.
 *   delivered_by      — the cart (cowaccountname) that delivers it; NULL when
 *                       it goes straight from the factory.
 *   utr_no            — UPI transaction refs paid against the bill (filled
 *                       once the factory has added the column; see utr.ts).
 * tbl_masteraccountstable.location_id names who did it: the cart that billed
 * or collected, the salesperson (e.g. Niket Deshmukh), or 'Factory'.
 */
/** Stock sitting at the works, i.e. not on a cart. Only ever a stock location. */
const FACTORY_LOCATION = process.env.FACTORY_LOCATION_ID?.trim() || "Factory";
const STATUS_COMPLETED = "DeliveryAccountsCompleted";
/** Stock loads are filed as received, not completed; the factory closes them in its own workflow. */
const STATUS_RECEIVED = "OrderReceived";
const MAX_ATTEMPTS = 10;
/** The kinds that push TO the factory; the rest are pull bookkeeping. */
const PUSH_KINDS = ["ORDER", "INVOICE", "PAYMENT", "VEHICLE_LOAD", "PROSPECT", "DSR"];

/** Factory item name (tbl_itemmaster.item_name) by app SKU, e.g. PM-1250CVPP → 1250CVPP. */
const factoryItemNameBySku = new Map(erpProducts.map((product) => [product.sku, product.sourceCode || product.sourceName]));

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
    // Reset attempts too: a job parked as FAILED after 10 tries must run again
    // when something new happens (a new visit, the closing km), or that whole
    // day silently stops reaching the factory.
    update: { status: "PENDING", lastError: null, attempts: 0 },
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
 * Push every pending job to the factory database and pick up any change to
 * the carts' opening stock. Single-flight per process, but a call that arrives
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
      // Cart stock = factory opening stock − app bills (see opening-stock.ts).
      const openingChanged = await pullOpeningStock().catch((error) => {
        console.error("[factory-sync] opening stock pull failed:", error);
        return false;
      });
      if (openingChanged) invalidateCache("erp:stock", "erp:bootstrap");
      await backfillUtr().catch((error) => console.error("[factory-sync] utr_no backfill failed:", error));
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
  // No silent fallback: STOCK_PULL, PULL_WATERMARK and OPENING_STOCK are bookkeeping rows for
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

/**
 * Who placed the order, as the factory names them (tbl_order_header.order_source;
 * a trigger rejects anything that is not 'Factory', an employee_name or a cart's
 * cowaccountname). Delivery logins → their cart, marketing → the employee,
 * office logins → 'Factory'. Also returns the placer's cart, if any.
 */
async function orderPlacedBy(notes: string | null): Promise<{ source: string; cart: string | null }> {
  let username: string | undefined;
  try {
    username = notes ? (JSON.parse(notes) as { createdByUsername?: string }).createdByUsername : undefined;
  } catch {
    username = undefined;
  }
  return staffAsFactoryName(username);
}

/** A staff login as the factory names it: cart → cowaccountname, marketing → employee_name, else 'Factory'. */
async function staffAsFactoryName(username: string | null | undefined): Promise<{ source: string; cart: string | null }> {
  const account = username
    ? await prisma.staffAccount.findUnique({ where: { username }, select: { role: true, vehicleId: true } })
    : null;
  const profile = account ? defaultVehicles.find((vehicle) => vehicle.id === account.vehicleId) : undefined;
  if (account?.role === "DELIVERY" && profile?.kind === "DELIVERY") return { source: profile.number, cart: profile.number };
  if (account?.role === "MARKETING" && profile?.kind === "MARKETING") return { source: profile.number, cart: null };
  return { source: FACTORY_LOCATION, cart: null };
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

  // location_id = where the stock will leave from: the cart when a cart
  // driver books it from van stock, otherwise the factory.
  const placedBy = await orderPlacedBy(order.notes);
  const stockFrom = placedBy.cart ?? FACTORY_LOCATION;

  return factory.$transaction(async (ftx) => {
    const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
      INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, status, created_at, desp_type, location_id, source_module, order_source, delivered_by)
      VALUES (nextval('tbl_order_header_order_no_seq'), NULL, ${factoryDate(order.orderDate)}::date, ${order.party.name}, ${STATUS_RECEIVED}, NOW(), 2, ${stockFrom}, ${SOURCE_MODULE_APP}, ${placedBy.source}, ${placedBy.cart})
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
  const placedBy = await orderPlacedBy(invoice.order?.notes ?? null);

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
  const deliveredBy = vehicleNumber && vehicleIdByCartName.has(vehicleNumber.toLowerCase()) ? vehicleNumber : null;
  // Who the Sales entry belongs to: the cart that billed it, else whoever booked it.
  const accountsLocation = deliveredBy ?? placedBy.source;

  // The matching factory order (written by the ORDER job), if there is one.
  const orderJob = invoice.orderId
    ? await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "ORDER", appId: invoice.orderId } }, select: { factoryRef: true } })
    : null;

  const transactionDate = factoryDate(invoice.invoiceDate);

  const ref = await factory.$transaction(async (ftx) => {
    // 1. Party owes the business: debit party, credit Sales.
    //    source_module = 'APP' is what marks this as ours, so no entry_source.
    const [entry] = await ftx.$queryRaw<{ id: number }[]>`
      INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module)
      VALUES (nextval('tbl_masteraccountstable_id_seq'), ${transactionDate}::date, ${invoice.party.name}, 'Sales', ${details}, ${Number(invoice.totalAmount)}, ${accountsLocation}, ${SOURCE_MODULE_APP})
      RETURNING id
    `;

    // 2. Complete the factory order so their stock engine counts the outflow.
    // The factory may have cleared old orders, so only update one that is still there.
    const updated = orderJob?.factoryRef
      ? await ftx.$executeRaw`
          UPDATE tbl_order_header
          SET bill_no = ${invoice.invoiceNumber}, status = ${STATUS_COMPLETED},
              dispatch_date = ${transactionDate}::date, dispatch_location = ${dispatchLocation},
              location_id = ${dispatchLocation}, source_module = ${SOURCE_MODULE_APP}, order_book_no = NULL,
              delivered_by = ${deliveredBy}
          WHERE order_no = ${Number(orderJob.factoryRef)}
        `
      : 0;
    if (updated) {
      const orderNo = Number(orderJob!.factoryRef);
      // Billed quantities are the truth (partial delivery edits what was ordered).
      await ftx.$executeRaw`DELETE FROM tbl_order_details WHERE order_no = ${orderNo} AND entry_source IN (${ENTRY_SOURCE_APP}, ${ENTRY_SOURCE_APP_LEGACY})`;
      await insertOrderDetails(ftx, orderNo, lines);
    } else {
      // Bill without a mirrored order (e.g. pre-integration order): write the
      // completed order directly so the stock still moves.
      const [header] = await ftx.$queryRaw<{ order_no: number }[]>`
        INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, bill_no, dispatch_location, dispatch_date, status, created_at, desp_type, location_id, source_module, order_source, delivered_by)
        VALUES (nextval('tbl_order_header_order_no_seq'), NULL, ${transactionDate}::date, ${invoice.party.name}, ${invoice.invoiceNumber}, ${dispatchLocation}, ${transactionDate}::date, ${STATUS_COMPLETED}, NOW(), 2, ${dispatchLocation}, ${SOURCE_MODULE_APP}, ${placedBy.source}, ${deliveredBy})
        RETURNING order_no
      `;
      await insertOrderDetails(ftx, header.order_no, lines);
    }

    return String(entry.id);
  });
  await writeBillUtr(invoice.invoiceNumber).catch((error) => console.error("[factory-sync] utr_no write failed:", error));
  return ref;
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
    include: {
      party: true,
      invoice: { select: { invoiceNumber: true, order: { select: { notes: true, assignedVehicle: { select: { vehicleNumber: true } } } } } }
    }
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

  const location = await paymentLocation(payment);
  const [entry] = await factory.$queryRaw<{ id: number }[]>`
    INSERT INTO tbl_masteraccountstable (id, transaction_date, debit_account, credit_account, details, amount, location_id, source_module)
    VALUES (nextval('tbl_masteraccountstable_id_seq'), ${factoryDate(payment.paymentDate)}::date, ${debitAccount}, ${payment.party.name}, ${details}, ${Number(payment.amount)}, ${location}, ${SOURCE_MODULE_APP})
    RETURNING id
  `;
  await writeUtr(entry.id, payment.referenceNumber, payment.invoice?.invoiceNumber ?? null).catch((error) => {
    console.error("[factory-sync] utr_no write failed:", error);
  });
  return String(entry.id);
}

/**
 * tbl_masteraccountstable.location_id for a payment: who took the money. The
 * collector's login when it was recorded; for older payments, the cart that
 * delivered the bill or whoever booked it; otherwise 'Factory'.
 */
async function paymentLocation(payment: {
  collectedByUsername: string | null;
  invoice: { order: { notes: string | null; assignedVehicle: { vehicleNumber: string } | null } | null } | null;
}) {
  if (payment.collectedByUsername) return (await staffAsFactoryName(payment.collectedByUsername)).source;
  const cart = payment.invoice?.order?.assignedVehicle?.vehicleNumber;
  if (cart && vehicleIdByCartName.has(cart.toLowerCase())) return cart;
  if (payment.invoice?.order) return (await orderPlacedBy(payment.invoice.order.notes)).source;
  return FACTORY_LOCATION;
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
      INSERT INTO tbl_order_header (order_no, order_book_no, order_date, party_name, dispatch_location, dispatch_date, status, created_at, desp_type, location_id, source_module, order_source, delivered_by)
      VALUES (nextval('tbl_order_header_order_no_seq'), NULL, ${transactionDate}::date,
              ${into ? cartName : FACTORY_LOCATION}, ${into ? FACTORY_LOCATION : cartName},
              ${transactionDate}::date, ${STATUS_RECEIVED}, NOW(), 2, ${into ? FACTORY_LOCATION : cartName}, ${SOURCE_MODULE_APP}, ${cartName}, ${cartName})
      RETURNING order_no
    `;
    await insertOrderDetails(ftx, header.order_no, [{ item, qty: boxes, rate: 0 }]);
    return String(header.order_no);
  });
}
