import type { LocalOrder } from "@/lib/local-erp";

/** Plain-language status names for staff (the database keeps the technical codes). */
export function orderStatusLabel(status: LocalOrder["status"]) {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "CONFIRMED":
      return "New";
    case "DISPATCHED":
      return "Assigned";
    case "DELIVERED":
    case "BILLED":
      return "Delivered";
    default:
      return status;
  }
}

/** Maps a status to one of the shared badge colours in globals.css. */
export function orderStatusTone(status: LocalOrder["status"]) {
  if (status === "DELIVERED" || status === "BILLED") return "done";
  if (status === "DISPATCHED") return "assigned";
  return "new";
}
