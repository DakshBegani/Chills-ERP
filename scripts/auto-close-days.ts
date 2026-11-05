/**
 * Closes any working day that was left open.
 *
 * Field staff sometimes forget the closing odometer reading. Without this, the
 * day stays OPEN forever and the next morning they would be adding counters to
 * yesterday's round. This sweep shuts those days so each morning starts clean.
 *
 * It is deliberately NOT a clock check inside the app: nothing about the day
 * depends on the time while staff are working. The cutoff only exists to end a
 * day nobody closed.
 *
 * No closing odometer is invented — `autoClosedAt` is stamped instead, so the
 * daily report can show "not closed by the employee" and Back Office can see
 * who to chase. Distance for that day stays unknown rather than wrong.
 *
 * Run at 04:30 local time:
 *   npm run day:auto-close
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Days before this are swept. Called at 04:30, "today" has barely begun, so any
 * day still open — including one started yesterday evening — is stale.
 */
function cutoffDate(now = new Date()) {
  const cutoff = new Date(now);
  // A day is only swept once the 04:30 boundary for it has passed.
  if (now.getHours() < 4 || (now.getHours() === 4 && now.getMinutes() < 30)) {
    cutoff.setDate(cutoff.getDate() - 1);
  }

  // `reportDate` is a DATE column stored at UTC midnight, so the key must be
  // built from LOCAL calendar parts. Going via toISOString() would convert the
  // local midnight back a day in any timezone ahead of UTC (IST included) and
  // silently leave yesterday's open days untouched.
  const year = cutoff.getFullYear();
  const month = String(cutoff.getMonth() + 1).padStart(2, "0");
  const day = String(cutoff.getDate()).padStart(2, "0");
  return new Date(`${year}-${month}-${day}T00:00:00.000Z`);
}

async function main() {
  const now = new Date();
  const cutoff = cutoffDate(now);

  const stale = await prisma.dailyVehicleReport.findMany({
    where: {
      reportDate: { lt: cutoff },
      closingOdometer: null,
      autoClosedAt: null
    },
    select: { id: true, username: true, displayName: true, reportDate: true, vehicleName: true }
  });

  if (!stale.length) {
    console.log(`No days left open before ${cutoff.toISOString().slice(0, 10)}. Nothing to close.`);
    return;
  }

  const { count } = await prisma.dailyVehicleReport.updateMany({
    where: { id: { in: stale.map((report) => report.id) } },
    data: { autoClosedAt: now }
  });

  console.log(`Auto-closed ${count} day${count === 1 ? "" : "s"} left open:`);
  for (const report of stale) {
    console.log(`  ${report.reportDate.toISOString().slice(0, 10)}  ${report.displayName} (${report.username}) · ${report.vehicleName}`);
  }
  console.log("\nThese days have no closing reading. Back Office should follow up with each person.");
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
