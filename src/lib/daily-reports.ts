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

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
