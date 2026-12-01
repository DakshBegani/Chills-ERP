export type OdometerStage = "OPENING" | "CLOSING";

/** Status of one reading (opening or closing). */
export type StageStatus = "NOT_SUBMITTED" | "PENDING" | "VERIFIED" | "CORRECTION_REQUIRED";

export type DailyVehicleReport = {
  id: string;
  reportDate: string;
  username: string;
  displayName: string;
  roleCode: string;
  vehicleId: string;
  vehicleName: string;
  /** Another field employee riding along today, picked when the day is started. */
  helperName: string | null;
  openingOdometer: number;
  closingOdometer: number | null;
  /** "stored" in lists (photo exists, not downloaded), the full data URL when one report is opened. */
  openingImageData: string | null;
  closingImageData: string | null;
  status: "DRAFT" | "OPENING_SUBMITTED" | "AWAITING_VERIFICATION" | "CORRECTION_REQUIRED" | "VERIFIED";
  openingStatus: StageStatus;
  openingNote: string | null;
  openingVerifiedByUsername: string | null;
  openingVerifiedAt: string | null;
  closingStatus: StageStatus;
  closingNote: string | null;
  closingVerifiedByUsername: string | null;
  closingVerifiedAt: string | null;
  /** Set when the 04:30 sweep closed a day the employee left open. */
  autoClosedAt: string | null;
  verificationNote: string | null;
  verifiedByUsername: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export const stageStatusLabels: Record<StageStatus, string> = {
  NOT_SUBMITTED: "Not submitted",
  PENDING: "Waiting for Back Office",
  VERIFIED: "Verified",
  CORRECTION_REQUIRED: "Correction requested"
};

/**
 * The business day (YYYY-MM-DD) in India time. Always IST, not the machine's
 * zone: the server runs in UTC, so a visit saved before 5:30 am used to land
 * on the previous day.
 */
export function localDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
