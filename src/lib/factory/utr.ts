import { prisma } from "@/lib/db";
import { factoryDb } from "@/lib/factory/factory-client";

/**
 * UPI transaction refs (UTR) → the factory's utr_no column.
 *
 * The app keeps the UTR the collector typed as payments.referenceNumber. The
 * factory adds a utr_no column on tbl_masteraccountstable (the payment row)
 * and/or tbl_order_header (the bill). Whichever exist get filled:
 *
 *   tbl_masteraccountstable.utr_no — that one payment's ref
 *   tbl_order_header.utr_no        — every ref paid against the bill, comma-separated
 *
 * The columns are looked up at run time, so nothing breaks before they exist,
 * and backfillUtr() fills older rows once they appear.
 */

type UtrColumns = { accounts: number | null; orderHeader: number | null };
let columnsCache: { at: number; value: UtrColumns } | null = null;
const COLUMN_TTL_MS = 60_000;

/** Max length of each utr_no column, or null when that table has none (0 = unlimited). */
async function utrColumns(): Promise<UtrColumns> {
  if (columnsCache && Date.now() - columnsCache.at < COLUMN_TTL_MS) return columnsCache.value;
  const rows = await factoryDb().$queryRaw<{ table_name: string; len: number | null }[]>`
    SELECT table_name, character_maximum_length AS len FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'utr_no'
      AND table_name IN ('tbl_masteraccountstable', 'tbl_order_header')
  `;
  const find = (table: string) => {
    const row = rows.find((r) => r.table_name === table);
    return row ? row.len ?? 0 : null;
  };
  const value = { accounts: find("tbl_masteraccountstable"), orderHeader: find("tbl_order_header") };
  columnsCache = { at: Date.now(), value };
  return value;
}

const fit = (value: string, max: number) => (max > 0 ? value.slice(0, max) : value);

/** Every UTR paid against one bill, in payment order. */
async function billUtrs(invoiceNumber: string) {
  const payments = await prisma.payment.findMany({
    where: { invoice: { invoiceNumber }, paymentMode: { not: "CASH" }, referenceNumber: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { referenceNumber: true }
  });
  return [...new Set(payments.map((p) => p.referenceNumber!.trim()).filter(Boolean))].join(", ");
}

/** Called right after a payment is posted to the factory. */
export async function writeUtr(accountsId: number, utr: string | null, invoiceNumber: string | null) {
  const columns = await utrColumns();
  const ref = utr?.trim();
  if (columns.accounts != null && ref) {
    await factoryDb().$executeRaw`UPDATE tbl_masteraccountstable SET utr_no = ${fit(ref, columns.accounts)} WHERE id = ${accountsId}`;
  }
  if (invoiceNumber) await writeBillUtr(invoiceNumber);
}

/** The bill's order header gets every UTR paid against it. Also called after the bill syncs. */
export async function writeBillUtr(invoiceNumber: string) {
  const columns = await utrColumns();
  if (columns.orderHeader == null) return;
  const refs = await billUtrs(invoiceNumber);
  if (!refs) return;
  await factoryDb().$executeRaw`
    UPDATE tbl_order_header SET utr_no = ${fit(refs, columns.orderHeader)}
    WHERE bill_no = ${invoiceNumber} AND source_module = 'ERP_POS'
  `;
}

let lastBackfill = 0;
const BACKFILL_EVERY_MS = 10 * 60_000;

/** Fill utr_no on rows posted before the column existed. Cheap, throttled, idempotent. */
export async function backfillUtr() {
  if (Date.now() - lastBackfill < BACKFILL_EVERY_MS) return;
  lastBackfill = Date.now();
  const columns = await utrColumns();
  if (columns.accounts == null && columns.orderHeader == null) return;
  const factory = factoryDb();

  const payments = await prisma.payment.findMany({
    where: { paymentMode: { not: "CASH" }, referenceNumber: { not: null } },
    select: { id: true, referenceNumber: true, invoice: { select: { invoiceNumber: true } } }
  });
  if (!payments.length) return;

  if (columns.accounts != null) {
    const jobs = await prisma.factorySyncJob.findMany({
      where: { kind: "PAYMENT", status: "SYNCED", appId: { in: payments.map((p) => p.id) }, factoryRef: { not: null } },
      select: { appId: true, factoryRef: true }
    });
    const refById = new Map(payments.map((p) => [p.id, p.referenceNumber!.trim()]));
    for (const job of jobs) {
      const ref = refById.get(job.appId);
      const id = Number(job.factoryRef);
      if (!ref || !Number.isFinite(id)) continue;
      await factory.$executeRaw`
        UPDATE tbl_masteraccountstable SET utr_no = ${fit(ref, columns.accounts)}
        WHERE id = ${id} AND utr_no IS NULL
      `;
    }
  }

  if (columns.orderHeader != null) {
    const bills = [...new Set(payments.map((p) => p.invoice?.invoiceNumber).filter((n): n is string => Boolean(n)))];
    for (const bill of bills) {
      const refs = await billUtrs(bill);
      if (!refs) continue;
      await factory.$executeRaw`
        UPDATE tbl_order_header SET utr_no = ${fit(refs, columns.orderHeader)}
        WHERE bill_no = ${bill} AND source_module = 'ERP_POS' AND utr_no IS DISTINCT FROM ${fit(refs, columns.orderHeader)}
      `;
    }
  }
}
