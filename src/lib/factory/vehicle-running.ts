import type { DailyVehicleReport } from "@prisma/client";
import { prisma } from "@/lib/db";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";
import { flushFactorySync, queueDsrSync } from "@/lib/factory/factory-sync";
import { effectiveClosingKms, previousUnclosedReport } from "@/lib/factory/closing-kms";
import { defaultVehicles } from "@/lib/operations";

/**
 * A day's odometer readings reach the factory in two places:
 *
 *  1. tbl_dsr_header.op_kms / cl_kms — every field person, through the DSR
 *     job (queued here, rebuilt with the day's visits).
 *  2. tbl_vehicle_running_details — the transporter km log, delivery carts
 *     only. Its vehicle_code is a foreign key onto tbl_vehicle_contract, whose
 *     codes are the tbl_vehiclemaster vehicleid ("1" = CoWFiroz …). Marketing
 *     staff are not transporters and have no row there.
 *
 * The opening reading creates the row (cl_kms = op_kms, zero distance so far,
 * since the column is NOT NULL); closing fills cl_kms; reopening resets it.
 * A day never closed gets the next day's opening as its closing.
 * Fire-and-forget: a factory outage must never stop someone starting their day.
 */
export async function mirrorVehicleRunning(report: DailyVehicleReport) {
  if (!factorySyncEnabled()) return;
  // A day that was never closed takes its closing km from this opening, so
  // re-send it too (see closing-kms.ts).
  const previous = await previousUnclosedReport(report.username, report.reportDate);
  const days = previous ? [report, previous] : [report];

  // The DSR header first, for every day: a failure in the km log below must
  // not stop the DSR picking up the right closing km.
  for (const day of days) await queueDsrSync(prisma, day.reportDate, day.username);
  void flushFactorySync().catch(() => undefined);

  for (const day of days) {
    await mirrorRunningDetails(day).catch((error) => {
      console.error(`[factory-sync] vehicle running ${day.username} ${day.reportDate.toISOString().slice(0, 10)} failed:`, error);
    });
  }
}

async function mirrorRunningDetails(report: DailyVehicleReport) {

  const profile = defaultVehicles.find((vehicle) => vehicle.id === report.vehicleId);
  if (profile?.kind !== "DELIVERY") return;

  const factory = factoryDb();
  const [cart] = await factory.$queryRaw<{ vehicleid: number }[]>`
    SELECT vehicleid FROM tbl_vehiclemaster WHERE LOWER(TRIM(cowaccountname)) = LOWER(${profile.number}) LIMIT 1
  `;
  if (!cart) return;
  // vehicle_code is an integer column (it was text until Dec 2026); compare
  // as text so either type works, and insert a number.
  const vehicleCode = Number(cart.vehicleid);
  const [contract] = await factory.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found FROM tbl_vehicle_contract WHERE vehicle_code::text = ${String(vehicleCode)} LIMIT 1
  `;
  if (!contract) return;

  const date = report.reportDate.toISOString().slice(0, 10);
  const openingKms = report.openingOdometer.toNumber();
  const closingKms = await effectiveClosingKms(report);
  const helperName = report.helperName?.slice(0, 100) ?? null;
  const routeName = report.displayName.slice(0, 100);

  // One row per vehicle per day. The (desp_date, vehicle_code) index is not
  // unique, so update-then-insert by hand. A billed row is the office's.
  const updated = await factory.$executeRaw`
    UPDATE tbl_vehicle_running_details
    SET op_kms = ${openingKms}, cl_kms = ${closingKms}, helper_name = ${helperName}, route_name = ${routeName}
    WHERE desp_date = ${date}::date AND vehicle_code::text = ${String(vehicleCode)} AND NOT is_billed
  `;
  if (!updated) {
    await factory.$executeRaw`
      INSERT INTO tbl_vehicle_running_details (desp_date, vehicle_code, route_name, helper_name, op_kms, cl_kms)
      SELECT ${date}::date, ${vehicleCode}::integer, ${routeName}, ${helperName}, ${openingKms}, ${closingKms}
      WHERE NOT EXISTS (SELECT 1 FROM tbl_vehicle_running_details WHERE desp_date = ${date}::date AND vehicle_code::text = ${String(vehicleCode)})
    `;
  }
}
