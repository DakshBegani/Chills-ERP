import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";
import { dsrJobId, syncDsrDay } from "@/lib/factory/dsr";
import { pullOpeningStock } from "@/lib/factory/opening-stock";
import { importFactoryParties } from "@/lib/factory/party-import";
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
 *   - bill generated        → tbl_pos_staging_header/details ('BILL', with
 *                             the cash/online taken on it). The office screens
 *                             it and fn_post_pos_van writes the completed order
 *                             and the accounts entries.
 *   - payment received      → on the bill's staging row, or its own 'RECEIPT'
 *                             staging row (old balance, later payments)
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
 * longer has this column).
 */
const ENTRY_SOURCE_APP = "Mobile_PoS";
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
 * Billed orders are written by fn_post_pos_van from the staging tables, not here.
 * Staging location_id names who did it: the cart that billed or collected,
 * the salesperson (e.g. Niket Deshmukh), or 'Factory'. Never Mobile_PoS.
 */
/** Stock sitting at the works, i.e. not on a cart. Only ever a stock location. */
const FACTORY_LOCATION = process.env.FACTORY_LOCATION_ID?.trim() || "Factory";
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
      // New counters added at the factory (see party-import.ts).
      const partiesAdded = await importFactoryParties().catch((error) => {
        console.error("[factory-sync] party import failed:", error);
        return 0;
      });
      if (partiesAdded) invalidateCache("erp:parties", "erp:master-data", "erp:bootstrap");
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
  // Re-staged on every run: the row is rewritten while the office has not posted it.
  if (kind === "INVOICE") return syncInvoice(appId);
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
/* BILLS AND MONEY → tbl_pos_staging_header / tbl_pos_staging_details   */
/* ------------------------------------------------------------------ */

/*
 * Bills and payments do not touch the factory's books directly. They land in
 * the staging tables; the office screens them and runs fn_post_pos_van, which
 * writes tbl_order_header/details and tbl_masteraccountstable itself.
 *
 *   one bill    → header entry_type 'BILL' (pos_order_id = invoice id) with the
 *                 items, plus the cash and online money taken with it
 *   other money → header entry_type 'RECEIPT', post_status 'Pending':
 *                 old-balance collections (pos_order_id = bill_no = receipt
 *                 number, all its tenders on one row), payments after the bill
 *                 was posted, or a second online account on the same bill
 *                 (pos_order_id = payment id, bill_no = the bill)
 *
 * A row is ours to rewrite only while post_status = 'Pending'. Each PAYMENT
 * job's factoryRef records which staging row carries it: the bill's id when
 * it was folded into the bill, its own id when it became a receipt.
 */
const STAGING_PENDING = "Pending";
/* The check constraint is case-sensitive: 'Pending' | 'Posted' | 'Cancelled'. */
/*
 * tbl_pos_staging_header.entry_via (added 15 Dec 2026 at the factory's
 * request): how the row came in. 'Order' = a bill, or money taken against a
 * bill; 'Receipt' = money collected from the app's Receipt screen.
 */
const ENTRY_VIA_ORDER = "Order";
const ENTRY_VIA_RECEIPT = "Receipt";

/*
 * online_account must be a tbl_ledgermaster account_name (fn_post_pos_van
 * posts it as debit_account). The UI keeps the short names collectors know.
 */
const LEDGER_BANK_ACCOUNT = "CBI-Current";
const LEDGER_ACCOUNT_BY_UPI: Record<string, string> = {
  Vaishali: "Vaishali Begani CBI Account",
  // Not "Mahavir Chand Jain - HUF" (factory correction, 17 Dec 2026).
  Mahavir: "Mahavir Chand Jain SBI Account",
  CBI: "CBI-Current"
};

function onlineLedgerAccount(mode: string, account: string | null) {
  if (mode === "UPI") {
    const ledgerAccount = account ? LEDGER_ACCOUNT_BY_UPI[account] : undefined;
    if (!ledgerAccount) throw new Error(`UPI account "${account ?? "(none)"}" has no ledger account. Add it to LEDGER_ACCOUNT_BY_UPI.`);
    return ledgerAccount;
  }
  // Cheques and card settlements reach the current account.
  return LEDGER_BANK_ACCOUNT;
}

const money = (value: number) => Math.round(value * 100) / 100;
const utrList = (refs: (string | null)[]) => [...new Set(refs.map((ref) => ref?.trim()).filter(Boolean))].join(", ").slice(0, 50) || null;

type StagedPayment = { id: string; paymentMode: string; account: string | null; amount: Prisma.Decimal; referenceNumber: string | null };

/** Stage (or re-stage, while still Pending) one bill. Returns its pos_order_id. */
async function stageInvoice(invoiceId: string): Promise<string> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      party: true,
      order: { include: { assignedVehicle: true } },
      items: { include: { product: true } },
      payments: { orderBy: { createdAt: "asc" } }
    }
  });
  if (!invoice) throw new Error("Invoice no longer exists in the app database.");
  const posId = invoice.id;

  // The cart it was billed from; a bill made at the office leaves the factory.
  const vehicleNumber = invoice.order?.assignedVehicle?.vehicleNumber;
  const location = vehicleNumber && vehicleIdByCartName.has(vehicleNumber.toLowerCase()) ? vehicleNumber : FACTORY_LOCATION;

  const lines = invoice.items
    .filter((item) => item.quantityBoxes > 0)
    .map((item) => ({
      item: itemNameFor(item.product.sku, item.product.invoicePrintName),
      qty: item.quantityBoxes,
      rate: Number(item.rate),
      bbd: Number(item.discountRate),
      amount: Number(item.lineTotal)
    }));
  if (!lines.length) throw new Error(`Bill ${invoice.invoiceNumber} has no items.`);

  // Money that travels on the bill row: payments not already carried by a receipt row.
  const jobs = await prisma.factorySyncJob.findMany({
    where: { kind: "PAYMENT", appId: { in: invoice.payments.map((p) => p.id) } },
    select: { appId: true, factoryRef: true }
  });
  const carriedElsewhere = new Set(jobs.filter((job) => job.factoryRef && job.factoryRef !== posId).map((job) => job.appId));
  const free = invoice.payments.filter((payment) => !carriedElsewhere.has(payment.id));
  const cash = free.filter((payment) => payment.paymentMode === "CASH");
  const online = free.filter((payment) => payment.paymentMode !== "CASH");
  const onlineAccount = online.length ? onlineLedgerAccount(online[0].paymentMode, online[0].account) : null;
  const onBill = online.filter((payment) => onlineLedgerAccount(payment.paymentMode, payment.account) === onlineAccount);
  const folded: StagedPayment[] = [...cash, ...onBill];

  const factory = factoryDb();
  const status = await factory.$transaction(async (ftx) => {
    const [existing] = await ftx.$queryRaw<{ post_status: string }[]>`
      SELECT post_status FROM tbl_pos_staging_header WHERE pos_order_id = ${posId} FOR UPDATE
    `;
    if (existing && existing.post_status !== STAGING_PENDING) return existing.post_status;

    const header = {
      location,
      partyName: invoice.party.name.slice(0, 150),
      billNo: invoice.invoiceNumber,
      billDate: factoryDate(invoice.invoiceDate),
      billAmt: money(Number(invoice.totalAmount)),
      cashAmt: money(cash.reduce((total, p) => total + Number(p.amount), 0)),
      onlineAmt: money(onBill.reduce((total, p) => total + Number(p.amount), 0)),
      utr: utrList(onBill.map((p) => p.referenceNumber))
    };
    if (existing) {
      await ftx.$executeRaw`
        UPDATE tbl_pos_staging_header
        SET location_id = ${header.location}, party_id = ${invoice.party.factoryPartyId}, party_name = ${header.partyName}, bill_no = ${header.billNo},
            bill_date = ${header.billDate}::date, bill_amt = ${header.billAmt}, cash_amt = ${header.cashAmt},
            online_amt = ${header.onlineAmt}, online_account = ${onlineAccount}, utr_no = ${header.utr}
        WHERE pos_order_id = ${posId}
      `;
      await ftx.$executeRaw`DELETE FROM tbl_pos_staging_details WHERE pos_order_id = ${posId}`;
    } else {
      await ftx.$executeRaw`
        INSERT INTO tbl_pos_staging_header
          (pos_order_id, location_id, party_id, party_name, bill_no, bill_date, entry_type, entry_via, bill_amt, cash_amt, online_amt, online_account, utr_no, source_module)
        VALUES (${posId}, ${header.location}, ${invoice.party.factoryPartyId}, ${header.partyName}, ${header.billNo}, ${header.billDate}::date, 'BILL', ${ENTRY_VIA_ORDER},
                ${header.billAmt}, ${header.cashAmt}, ${header.onlineAmt}, ${onlineAccount}, ${header.utr}, ${SOURCE_MODULE_APP})
      `;
    }
    for (const line of lines) {
      await ftx.$executeRaw`
        INSERT INTO tbl_pos_staging_details (pos_order_id, item_name, qty, rate, bbd, line_amt)
        VALUES (${posId}, ${line.item}, ${line.qty}, ${line.rate}, ${line.bbd}, ${line.amount})
      `;
    }

    // The booking mirrored as an open order is now this bill; fn_post_pos_van
    // creates the completed order, so drop the open one rather than leave a
    // duplicate waiting forever. Only if the factory has not touched it.
    const orderJob = invoice.orderId
      ? await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "ORDER", appId: invoice.orderId } }, select: { factoryRef: true } })
      : null;
    const orderNo = Number(orderJob?.factoryRef);
    if (Number.isFinite(orderNo) && orderNo > 0) {
      await ftx.$executeRaw`
        DELETE FROM tbl_order_header
        WHERE order_no = ${orderNo} AND status = ${STATUS_RECEIVED} AND source_module = ${SOURCE_MODULE_APP} AND bill_no IS NULL
      `;
    }
    return STAGING_PENDING;
  });

  if (status !== STAGING_PENDING) {
    // Posted (or cancelled) by the office: the books are theirs now. Money
    // arriving later goes in as receipts; an edited bill cannot follow.
    return posId;
  }
  if (folded.length) {
    await prisma.factorySyncJob.updateMany({
      where: { kind: "PAYMENT", appId: { in: folded.map((p) => p.id) } },
      data: { status: "SYNCED", factoryRef: posId, lastError: null }
    });
  }
  return posId;
}

async function syncInvoice(invoiceId: string) {
  return stageInvoice(invoiceId);
}

async function syncPayment(paymentId: string, existingRef: string | null) {
  if (existingRef) return existingRef;
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      party: true,
      invoice: { select: { id: true, invoiceNumber: true, order: { select: { notes: true, assignedVehicle: { select: { vehicleNumber: true } } } } } }
    }
  });
  if (!payment) throw new Error("Payment no longer exists in the app database.");

  // Money taken against a bill rides on the bill's row while it is Pending.
  if (payment.invoice) {
    await stageInvoice(payment.invoice.id);
    const job = await prisma.factorySyncJob.findUnique({ where: { kind_appId: { kind: "PAYMENT", appId: payment.id } }, select: { factoryRef: true } });
    if (job?.factoryRef) return job.factoryRef;
  }

  // Otherwise a RECEIPT row. One row per receipt number (a counter paying part
  // cash, part UPI is one receipt with both amounts), else one per payment.
  // Receipts are filed 'Pending' like bills (factory correction, 17 Dec 2026),
  // so the office screens them and fn_post_pos_van posts the money.
  const posId = payment.receiptNumber && !payment.invoice ? payment.receiptNumber : payment.id;
  const tenders: StagedPayment[] = payment.receiptNumber && !payment.invoice
    ? await prisma.payment.findMany({
        where: { receiptNumber: payment.receiptNumber },
        orderBy: { createdAt: "asc" },
        select: { id: true, paymentMode: true, account: true, amount: true, referenceNumber: true }
      })
    : [payment];
  const cash = tenders.filter((tender) => tender.paymentMode === "CASH");
  const online = tenders.filter((tender) => tender.paymentMode !== "CASH");
  const onlineAccount = online.length ? onlineLedgerAccount(online[0].paymentMode, online[0].account) : null;
  const location = await paymentLocation(payment);
  await factoryDb().$executeRaw`
    INSERT INTO tbl_pos_staging_header
      (pos_order_id, location_id, party_id, party_name, bill_no, bill_date, entry_type, entry_via, bill_amt, cash_amt, online_amt,
       online_account, utr_no, ledger_folio, remarks, source_module, post_status)
    VALUES (${posId}, ${location}, ${payment.party.factoryPartyId}, ${payment.party.name.trim().slice(0, 150)},
            ${payment.invoice?.invoiceNumber ?? payment.receiptNumber ?? null}, ${factoryDate(payment.paymentDate)}::date, 'RECEIPT',
            ${payment.receiptNumber ? ENTRY_VIA_RECEIPT : ENTRY_VIA_ORDER}, 0,
            ${money(cash.reduce((total, t) => total + Number(t.amount), 0))}, ${money(online.reduce((total, t) => total + Number(t.amount), 0))},
            ${onlineAccount}, ${utrList(online.map((t) => t.referenceNumber))}, NULL, ${payment.notes ?? null}, ${SOURCE_MODULE_APP}, ${STAGING_PENDING})
    ON CONFLICT (pos_order_id) DO NOTHING
  `;
  return posId;
}

/**
 * location_id of a receipt: who took the money, as the factory names them
 * (CoWFiroz, Niket Deshmukh, or 'Factory' for the office). For payments saved
 * before the app recorded the collector, the cart that delivered the bill or
 * whoever booked it.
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
