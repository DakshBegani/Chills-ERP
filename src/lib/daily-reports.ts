export type DailyVehicleReport = {
  id: string;
  reportDate: string;
  username: string;
  displayName: string;
  roleCode: string;
  vehicleId: string;
  vehicleName: string;
  openingOdometer: number;
  closingOdometer: number | null;
  openingImageData: string | null;
  closingImageData: string | null;
  status: "DRAFT" | "OPENING_SUBMITTED" | "AWAITING_VERIFICATION" | "CORRECTION_REQUIRED" | "VERIFIED";
  verificationNote: string | null;
  verifiedByUsername: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
