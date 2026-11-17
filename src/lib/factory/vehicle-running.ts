import type { DailyVehicleReport } from "@prisma/client";
import { factoryDb, factorySyncEnabled } from "@/lib/factory/factory-client";

/**
 * Mirrors a day's kilometres into the factory's own vehicle log,
 * tbl_vehicle_running_details — one row per vehicle per day:
 *
 *   desp_date · vehicle_code · route_name · helper_name · op_kms · cl_kms
 *
 * The opening reading creates the row (cl_kms starts equal to op_kms, i.e. zero
 * distance so far, because the column is NOT NULL); the closing reading fills
 * in the real cl_kms. Reopening a day resets cl_kms back to op_kms, so the
 * factory never sees a distance for a day that is open again.
 *
 * vehicle_code is a foreign key into tbl_vehicle_master, which the factory had
 * left empty — so the cart/person is registered there on first use rather than
 * failing the insert. Called fire-and-forget: a factory outage must never stop
 * someone starting their day.
 */
export async function mirrorVehicleRunning(report: DailyVehicleReport) {
  if (!factorySyncEnabled()) return;

  const factory = factoryDb();
  // The app's vehicle label is the factory's code: the carts are CowFiroz /
  // CoWDharmendra / CowUmesh in both systems, and marketing staff are their
  // own "vehicle" by name.
  const vehicleCode = (report.vehicleName || report.vehicleId).slice(0, 50);
  const date = report.reportDate.toISOString().slice(0, 10);
  const openingKms = report.openingOdometer.toNumber();
  const closingKms = report.closingOdometer?.toNumber() ?? openingKms;
  const helperName = report.helperName?.slice(0, 100) ?? null;
  const routeName = report.displayName.slice(0, 100);

  await factory.$transaction(async (ftx) => {
    await ftx.$executeRaw`
      INSERT INTO tbl_vehicle_master (vehicle_code, vehicle_no, is_active)
      VALUES (${vehicleCode}, ${vehicleCode}, true)
      ON CONFLICT (vehicle_code) DO NOTHING
    `;

    // One row per vehicle per day. There is an index on (desp_date,
    // vehicle_code) but no unique constraint, so the update-then-insert is
    // done by hand rather than with ON CONFLICT.
    const updated = await ftx.$executeRaw`
      UPDATE tbl_vehicle_running_details
      SET op_kms = ${openingKms}, cl_kms = ${closingKms}, helper_name = ${helperName}, route_name = ${routeName}
      WHERE desp_date = ${date}::date AND vehicle_code = ${vehicleCode}
    `;
    if (!updated) {
      await ftx.$executeRaw`
        INSERT INTO tbl_vehicle_running_details (desp_date, vehicle_code, route_name, helper_name, op_kms, cl_kms)
        VALUES (${date}::date, ${vehicleCode}, ${routeName}, ${helperName}, ${openingKms}, ${closingKms})
      `;
    }
  });
}
