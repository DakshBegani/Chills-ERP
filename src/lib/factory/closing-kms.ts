import { prisma } from "@/lib/db";

/**
 * The closing km to report to the factory for one person's day.
 *
 * Drivers often start the next day without closing the previous one. The
 * odometer carries on overnight, so that next opening IS the missing closing.
 * Used only for what the factory sees (DSR header, vehicle km log); the app's
 * own report is left untouched for the office to verify.
 *
 *   closing entered            → that reading
 *   no closing, later day open → the next opening, if it is sensible
 *                                (not lower, and under MAX_GAP_KM more)
 *   no closing, nothing later  → the opening (zero distance so far)
 */
const MAX_GAP_KM = 1000;

type ReportKms = {
  reportDate: Date;
  username: string;
  openingOdometer: { toNumber(): number };
  closingOdometer: { toNumber(): number } | null;
};

export async function effectiveClosingKms(report: ReportKms) {
  const opening = report.openingOdometer.toNumber();
  if (report.closingOdometer != null) return report.closingOdometer.toNumber();

  const next = await prisma.dailyVehicleReport.findFirst({
    where: { username: report.username, reportDate: { gt: report.reportDate } },
    orderBy: { reportDate: "asc" },
    select: { openingOdometer: true }
  });
  const nextOpening = next?.openingOdometer.toNumber();
  if (nextOpening != null && nextOpening >= opening && nextOpening - opening <= MAX_GAP_KM) return nextOpening;
  return opening;
}

/** The person's previous day that was never closed, if any — its factory closing depends on today's opening. */
export async function previousUnclosedReport(username: string, before: Date) {
  const previous = await prisma.dailyVehicleReport.findFirst({
    where: { username, reportDate: { lt: before } },
    orderBy: { reportDate: "desc" }
  });
  return previous && previous.closingOdometer == null ? previous : null;
}
