import { redirect } from "next/navigation";

/** End-of-day numbers now live in the Daily Report (odometer + loaded / sold / left). */
export default function DeliveryDayReportPage() {
  redirect("/daily-report");
}
