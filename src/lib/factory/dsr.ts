import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb } from "@/lib/factory/factory-client";
import { noOrderReasonLabels } from "@/lib/counter-visits";
import { defaultVehicles } from "@/lib/operations";
import { effectiveClosingKms } from "@/lib/factory/closing-kms";

/**
 * The factory's Daily Sales Report: one tbl_dsr_header row per field person per
 * day, one tbl_dsr_visits row per counter they walked into.
 *
 *   header  rep_type    TRANSPORTER (delivery cart → vehicle_id from
 *                       tbl_vehiclemaster) or EMPLOYEE (marketing → employee_id
 *                       from tbl_employee_master). The table's CHECK allows
 *                       exactly one of the two ids.
 *           op/cl_kms   the day's odometer readings
 *           beat_code   the beat most of the day's counters belong to
 *   visits  OLD counter  → ORDER / NO_ORDER, reason in response_remarks,
 *                          bill (or order) number, order and payment amounts
 *           NEW counter  → a prospect: HOT_LEAD / WARM_LEAD / COLD, linked to
 *                          its tbl_prospect_master row
 *
 * The whole day is rebuilt on every run (header upserted, visits replaced), so
 * the job is safe to re-queue whenever anything about that day changes.
 */

/** Outbox appId for one person's day. */
export function dsrJobId(date: Date | string, username: string) {
  const key = typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return `${key}|${username}`;
}

const leadOutcome: Record<string, string> = { HOT: "HOT_LEAD", WARM: "WARM_LEAD", COLD: "COLD" };

/** The factory stores plain local timestamps; write IST wall-clock time. */
function istTimestamp(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  }).formatToParts(value);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}:${get("second")}`;
}

function clip(value: string | null | undefined, length: number) {
  return value ? value.slice(0, length) : null;
}

type VisitRow = {
  visitTime: string;
  counterName: string;
  counterType: "OLD" | "NEW";
  outcome: string;
  remarks: string | null;
  orderRef: string | null;
  prospectId: number | null;
  orderAmount: number;
  paymentAmount: number;
};

/**
 * @param ensureProspect returns the factory prospect_id for an app prospect,
 *   pushing it first if its own job has not landed yet (visits reference it).
 */
export async function syncDsrDay(appId: string, ensureProspect: (prospectId: string) => Promise<number | null>) {
  const [dateKey, username] = appId.split("|");
  if (!dateKey || !username) throw new Error(`Bad DSR job id ${appId}.`);
  const date = new Date(`${dateKey}T00:00:00.000Z`);

  const account = await prisma.staffAccount.findUnique({
    where: { username },
    select: { role: true, displayName: true, vehicleId: true }
  });
  if (!account || (account.role !== "DELIVERY" && account.role !== "MARKETING")) return null;

  const [report, visits, prospects] = await Promise.all([
    prisma.dailyVehicleReport.findUnique({
      where: { reportDate_username: { reportDate: date, username } },
      select: { openingOdometer: true, closingOdometer: true }
    }),
    prisma.counterVisit.findMany({ where: { visitDate: date, username }, orderBy: { visitedAt: "asc" } }),
    prisma.prospect.findMany({
      where: { visitDate: date, capturedByUsername: username },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, leadStatus: true, notes: true, createdAt: true }
    })
  ]);
  if (!report && !visits.length && !prospects.length) return null;

  const factory = factoryDb();
  const profile = defaultVehicles.find((vehicle) => vehicle.id === account.vehicleId);

  // Who the row belongs to, in the factory's own keys.
  let employeeId: number | null = null;
  let vehicleId: number | null = null;
  if (account.role === "DELIVERY") {
    const cart = profile?.number ?? "";
    const [row] = await factory.$queryRaw<{ vehicleid: number }[]>`
      SELECT vehicleid FROM tbl_vehiclemaster WHERE LOWER(TRIM(cowaccountname)) = LOWER(${cart}) LIMIT 1
    `;
    if (!row) throw new Error(`Cart "${cart}" is not in tbl_vehiclemaster (cowaccountname).`);
    vehicleId = row.vehicleid;
  } else {
    const names = [...new Set([account.displayName, profile?.driverName, profile?.number].filter(Boolean) as string[])].map((name) => name.trim().toLowerCase());
    const [row] = await factory.$queryRaw<{ employee_id: number }[]>`
      SELECT employee_id FROM tbl_employee_master WHERE LOWER(TRIM(employee_name)) = ANY(${names}) ORDER BY is_active DESC LIMIT 1
    `;
    if (!row) throw new Error(`"${account.displayName}" is not in tbl_employee_master (employee_name).`);
    employeeId = row.employee_id;
  }

  // Counters visited today, with their beat and what they paid today.
  const parties = visits.length
    ? await prisma.party.findMany({
        where: { partyNumber: { in: visits.map((visit) => visit.partyNumber) } },
        select: { id: true, partyNumber: true, beatCode: true, route: { select: { code: true } } }
      })
    : [];
  const partyByNumber = new Map(parties.map((party) => [party.partyNumber, party]));

  // The IST calendar day, as an instant range.
  const dayStart = new Date(`${dateKey}T00:00:00+05:30`);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const paid = parties.length
    ? await prisma.payment.groupBy({
        by: ["partyId"],
        where: { partyId: { in: parties.map((party) => party.id) }, paymentDate: { gte: dayStart, lt: dayEnd } },
        _sum: { amount: true }
      })
    : [];
  const paidByParty = new Map(paid.map((row) => [row.partyId, Number(row._sum.amount ?? 0)]));

  const beatCounts = new Map<string, number>();
  for (const party of parties) {
    const beat = party.route?.code || party.beatCode?.trim();
    if (beat) beatCounts.set(beat, (beatCounts.get(beat) ?? 0) + 1);
  }
  const beatCode = [...beatCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // Everything a counter paid today (every receipt, added up) sits on its
  // first visit row only, so two visits to one counter do not count it twice.
  const paymentShown = new Set<string>();
  const rows: VisitRow[] = visits.map((visit) => {
    const party = partyByNumber.get(visit.partyNumber);
    const showPayment = party != null && !paymentShown.has(party.id);
    if (party) paymentShown.add(party.id);
    const reason = visit.noOrderReason ? noOrderReasonLabels[visit.noOrderReason] : null;
    return {
      visitTime: istTimestamp(visit.visitedAt),
      counterName: visit.partyName.slice(0, 150),
      counterType: "OLD",
      outcome: visit.outcome,
      remarks: visit.outcome === "NO_ORDER" ? [reason, visit.noOrderNote].filter(Boolean).join(" — ") || null : null,
      orderRef: clip(visit.invoiceNumber ?? visit.orderNumber, 50),
      prospectId: null,
      orderAmount: visit.orderAmount == null ? 0 : Number(visit.orderAmount),
      paymentAmount: party && showPayment ? paidByParty.get(party.id) ?? 0 : 0
    };
  });
  for (const prospect of prospects) {
    rows.push({
      visitTime: istTimestamp(prospect.createdAt),
      counterName: prospect.name.slice(0, 150),
      counterType: "NEW",
      outcome: leadOutcome[prospect.leadStatus] ?? "WARM_LEAD",
      remarks: prospect.notes,
      orderRef: null,
      prospectId: await ensureProspect(prospect.id),
      orderAmount: 0,
      paymentAmount: 0
    });
  }
  rows.sort((a, b) => a.visitTime.localeCompare(b.visitTime));

  const openingKms = report ? report.openingOdometer.toNumber() : 0;
  // No closing entered → the next day's opening (the odometer carries on
  // overnight); still open today → equal to opening, i.e. zero distance so far.
  const closingKms = report ? await effectiveClosingKms({ ...report, reportDate: date, username }) : 0;

  // Generous limits: a PgAdmin session holding a lock used to push this past
  // Prisma's 5 s default, which rolled the whole day back with no error logged.
  return factory.$transaction(async (ftx: Prisma.TransactionClient) => {
    // Once the office has posted the km voucher, the readings it used stay put.
    const [header] = employeeId != null
      ? await ftx.$queryRaw<{ dsr_id: number }[]>`
          INSERT INTO tbl_dsr_header (dsr_date, rep_type, employee_id, beat_code, op_kms, cl_kms)
          VALUES (${dateKey}::date, 'EMPLOYEE', ${employeeId}, ${beatCode}, ${openingKms}, ${closingKms})
          ON CONFLICT (dsr_date, employee_id) WHERE employee_id IS NOT NULL DO UPDATE SET
            beat_code = EXCLUDED.beat_code,
            op_kms = CASE WHEN tbl_dsr_header.is_voucher_posted THEN tbl_dsr_header.op_kms ELSE EXCLUDED.op_kms END,
            cl_kms = CASE WHEN tbl_dsr_header.is_voucher_posted THEN tbl_dsr_header.cl_kms ELSE EXCLUDED.cl_kms END
          RETURNING dsr_id`
      : await ftx.$queryRaw<{ dsr_id: number }[]>`
          INSERT INTO tbl_dsr_header (dsr_date, rep_type, vehicle_id, beat_code, op_kms, cl_kms)
          VALUES (${dateKey}::date, 'TRANSPORTER', ${vehicleId}, ${beatCode}, ${openingKms}, ${closingKms})
          ON CONFLICT (dsr_date, vehicle_id) WHERE vehicle_id IS NOT NULL DO UPDATE SET
            beat_code = EXCLUDED.beat_code,
            op_kms = CASE WHEN tbl_dsr_header.is_voucher_posted THEN tbl_dsr_header.op_kms ELSE EXCLUDED.op_kms END,
            cl_kms = CASE WHEN tbl_dsr_header.is_voucher_posted THEN tbl_dsr_header.cl_kms ELSE EXCLUDED.cl_kms END
          RETURNING dsr_id`;

    await ftx.$executeRaw`DELETE FROM tbl_dsr_visits WHERE dsr_id = ${header.dsr_id}`;
    for (const row of rows) {
      await ftx.$executeRaw`
        INSERT INTO tbl_dsr_visits (dsr_id, visit_time, counter_name, counter_type, visit_outcome, response_remarks, order_ref, prospect_id, order_amt, payment_amt)
        VALUES (${header.dsr_id}, ${row.visitTime}::timestamp, ${row.counterName}, ${row.counterType}, ${row.outcome}, ${row.remarks},
                ${row.orderRef}, ${row.prospectId}, ${row.orderAmount}, ${row.paymentAmount})
      `;
    }
    return String(header.dsr_id);
  }, { maxWait: 15_000, timeout: 60_000 });
}
