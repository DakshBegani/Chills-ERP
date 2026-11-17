import { NextRequest } from "next/server";
import type { DailyVehicleReport as DbReport } from "@prisma/client";
import { jsonData, jsonError } from "@/lib/api-response";
import { prisma } from "@/lib/db";
import { localDateKey, OdometerStage, StageStatus } from "@/lib/daily-reports";
import { createId } from "@/lib/id";
import { requireRole, requireSession } from "@/lib/auth/guard";
import { mirrorVehicleRunning } from "@/lib/factory/vehicle-running";

function fail(status: number, message: string) {
  return jsonData({ message }, { status });
}

function reportDate(value?: string | null) {
  const key = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDateKey();
  return new Date(`${key}T00:00:00.000Z`);
}

/** Placeholder sent instead of the photo itself; photos are loaded only when someone opens them. */
const STORED = "stored";

function serialize(report: DbReport, includeImages = false) {
  return {
    id: report.id,
    reportDate: report.reportDate.toISOString().slice(0, 10),
    username: report.username,
    displayName: report.displayName,
    roleCode: report.roleCode,
    vehicleId: report.vehicleId,
    vehicleName: report.vehicleName,
    helperName: report.helperName,
    openingOdometer: report.openingOdometer.toNumber(),
    closingOdometer: report.closingOdometer?.toNumber() ?? null,
    openingImageData: report.openingImageData ? (includeImages ? report.openingImageData : STORED) : null,
    closingImageData: report.closingImageData ? (includeImages ? report.closingImageData : STORED) : null,
    status: report.status,
    openingStatus: report.openingStatus as StageStatus,
    openingNote: report.openingNote,
    openingVerifiedByUsername: report.openingVerifiedByUsername,
    openingVerifiedAt: report.openingVerifiedAt?.toISOString() ?? null,
    closingStatus: report.closingStatus as StageStatus,
    closingNote: report.closingNote,
    closingVerifiedByUsername: report.closingVerifiedByUsername,
    closingVerifiedAt: report.closingVerifiedAt?.toISOString() ?? null,
    autoClosedAt: report.autoClosedAt?.toISOString() ?? null,
    verificationNote: report.verificationNote,
    verifiedByUsername: report.verifiedByUsername,
    verifiedAt: report.verifiedAt?.toISOString() ?? null,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString()
  };
}

/** One overall status kept for older screens and filters. */
function overallStatus(opening: string, closing: string) {
  if (opening === "CORRECTION_REQUIRED" || closing === "CORRECTION_REQUIRED") return "CORRECTION_REQUIRED";
  if (opening === "VERIFIED" && closing === "VERIFIED") return "VERIFIED";
  if (opening === "PENDING" || closing === "PENDING") return "AWAITING_VERIFICATION";
  return "OPENING_SUBMITTED";
}

function validImage(value: unknown) {
  if (typeof value !== "string" || value.length > 1_500_000 || !/^data:image\/(?:jpeg|png|webp);base64,/i.test(value)) {
    throw Object.assign(new Error("Take a clear photo of the odometer (JPEG, under 1 MB)."), { status: 400 });
  }
  return value;
}

export async function GET(request: NextRequest) {
  try {
    return await handleGet(request);
  } catch (error) {
    return jsonError(error);
  }
}

async function handleGet(request: NextRequest) {
  const session = await requireSession(request);
  const params = request.nextUrl.searchParams;
  // Field staff only ever see their own readings; verifiers see the whole day.
  const isFieldStaff = session.role === "MARKETING" || session.role === "DELIVERY";

  const id = params.get("id");
  if (id) {
    const report = await prisma.dailyVehicleReport.findUnique({ where: { id } });
    if (!report) return fail(404, "Report not found.");
    if (isFieldStaff && report.username !== session.username) return fail(404, "Report not found.");
    return jsonData(serialize(report, true), { privateMaxAge: 30, staleWhileRevalidate: 300 });
  }

  const date = reportDate(params.get("date"));
  const reports = await prisma.dailyVehicleReport.findMany({
    where: { reportDate: date, ...(isFieldStaff ? { username: session.username } : {}) },
    orderBy: [{ roleCode: "asc" }, { vehicleName: "asc" }],
    // Only whether a photo exists is needed for the list.
    omit: { openingImageData: true, closingImageData: true }
  });
  const withPhotoFlags = await prisma.$queryRaw<{ id: string; hasOpening: boolean; hasClosing: boolean }[]>`
    SELECT "id", "openingImageData" IS NOT NULL AS "hasOpening", "closingImageData" IS NOT NULL AS "hasClosing"
    FROM "daily_vehicle_reports" WHERE "reportDate" = ${date}::date
  `;
  const flags = new Map(withPhotoFlags.map((row) => [row.id, row]));
  return jsonData(reports.map((report) => serialize({
    ...report,
    openingImageData: flags.get(report.id)?.hasOpening ? STORED : null,
    closingImageData: flags.get(report.id)?.hasClosing ? STORED : null
  })));
}

/**
 * Field staff submit ONE stage at a time: the opening reading in the morning, the closing reading in the evening.
 * Each stage goes straight to Back Office for verification.
 * Body: { date, stage: "OPENING" | "CLOSING", reading, imageData, vehicleName }
 *
 * Who the reading belongs to is taken from the session, so a reading can never
 * be filed under another employee or another vehicle.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireRole(request, "MARKETING", "DELIVERY");

    const body = (await request.json()) as {
      date?: string;
      stage: OdometerStage;
      reading: number;
      imageData: string;
      vehicleName?: string;
      helperName?: string;
    };
    const helperName = body.helperName?.trim() || null;

    const username = session.username;
    const vehicleId = session.vehicleId;
    if (!vehicleId) return fail(400, "Your account is not assigned to a vehicle. Ask the admin to set one.");

    const reading = Number(body.reading);
    if (!Number.isFinite(reading) || reading <= 0) return fail(400, "Enter the odometer reading.");
    const imageData = validImage(body.imageData);
    const date = reportDate(body.date);
    const existing = await prisma.dailyVehicleReport.findUnique({
      where: { reportDate_username: { reportDate: date, username } },
      omit: { openingImageData: true, closingImageData: true }
    });

    if (body.stage === "OPENING") {
      if (existing?.openingStatus === "VERIFIED") return fail(409, "Opening reading is already verified by Back Office.");
      if (existing?.closingOdometer != null && reading > existing.closingOdometer.toNumber()) {
        return fail(400, "Opening reading cannot be more than the closing reading.");
      }
      const closingStatus = existing?.closingStatus ?? "NOT_SUBMITTED";
      const saved = await prisma.dailyVehicleReport.upsert({
        where: { reportDate_username: { reportDate: date, username } },
        create: {
          id: createId("daily-report"),
          reportDate: date,
          username,
          displayName: session.displayName,
          roleCode: session.role,
          vehicleId,
          vehicleName: body.vehicleName ?? vehicleId,
          helperName,
          openingOdometer: reading,
          openingImageData: imageData,
          openingStatus: "PENDING",
          status: overallStatus("PENDING", "NOT_SUBMITTED")
        },
        update: {
          openingOdometer: reading,
          openingImageData: imageData,
          openingStatus: "PENDING",
          openingNote: null,
          openingVerifiedByUsername: null,
          openingVerifiedAt: null,
          // Re-sending the opening reading can also correct who is helping.
          helperName,
          status: overallStatus("PENDING", closingStatus)
        }
      });
      void mirrorVehicleRunning(saved).catch(() => undefined);
      return jsonData(serialize(saved));
    }

    if (!existing || existing.openingStatus === "NOT_SUBMITTED") return fail(400, "Submit the opening reading first.");
    if (existing.closingStatus === "VERIFIED") return fail(409, "Closing reading is already verified by Back Office.");
    if (reading < existing.openingOdometer.toNumber()) return fail(400, "Closing reading cannot be lower than the opening reading.");
    const saved = await prisma.dailyVehicleReport.update({
      where: { id: existing.id },
      data: {
        closingOdometer: reading,
        closingImageData: imageData,
        closingStatus: "PENDING",
        closingNote: null,
        closingVerifiedByUsername: null,
        closingVerifiedAt: null,
        status: overallStatus(existing.openingStatus, "PENDING")
      }
    });
    void mirrorVehicleRunning(saved).catch(() => undefined);
    return jsonData(serialize(saved));
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Field staff reopen a closed day (closed too early, or the 04:30 sweep shut
 * it). Clears the closing reading so the day is OPEN again and a fresh closing
 * can be submitted. Refused once Back Office has verified the closing — that
 * day is settled; corrections go through them.
 * Body: { date? }
 */
export async function PUT(request: NextRequest) {
  try {
    const session = await requireRole(request, "MARKETING", "DELIVERY");
    const body = (await request.json().catch(() => ({}))) as { date?: string };
    const date = reportDate(body.date);

    const existing = await prisma.dailyVehicleReport.findUnique({
      where: { reportDate_username: { reportDate: date, username: session.username } },
      omit: { openingImageData: true, closingImageData: true }
    });
    if (!existing) return fail(404, "No day was started on this date.");
    if (existing.closingOdometer == null && !existing.autoClosedAt) return fail(400, "This day is already open.");
    if (existing.closingStatus === "VERIFIED") return fail(409, "Back Office has already verified this day's closing. Ask them to reopen it.");

    const saved = await prisma.dailyVehicleReport.update({
      where: { id: existing.id },
      data: {
        closingOdometer: null,
        closingImageData: null,
        closingStatus: "NOT_SUBMITTED",
        closingNote: null,
        closingVerifiedByUsername: null,
        closingVerifiedAt: null,
        autoClosedAt: null,
        status: overallStatus(existing.openingStatus, "NOT_SUBMITTED")
      }
    });
    // Puts the factory's cl_kms back to the opening reading, so a reopened day
    // does not keep yesterday's distance on the books.
    void mirrorVehicleRunning(saved).catch(() => undefined);
    return jsonData(serialize(saved));
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Back Office verifies (or sends back) the opening or the closing reading.
 * Body: { id, stage, action, note }. The verifier is the signed-in user.
 */
export async function PATCH(request: NextRequest) {
  try {
    const session = await requireRole(request, "ADMIN", "BACK_OFFICE");

    const body = (await request.json()) as { id?: string; stage?: OdometerStage; action?: "VERIFY" | "REQUEST_CORRECTION"; note?: string };
    if (!body.id || !body.stage || !body.action) return fail(400, "Report, stage and action are required.");
    if (body.action === "REQUEST_CORRECTION" && !body.note?.trim()) return fail(400, "Write what needs to be corrected.");

    const report = await prisma.dailyVehicleReport.findUnique({ where: { id: body.id }, omit: { openingImageData: true, closingImageData: true } });
    if (!report) return fail(404, "Report not found.");
    const current = body.stage === "OPENING" ? report.openingStatus : report.closingStatus;
    if (current !== "PENDING") return fail(409, "This reading is not waiting for verification.");

    const next = body.action === "VERIFY" ? "VERIFIED" : "CORRECTION_REQUIRED";
    const now = new Date();
    const stageData = body.stage === "OPENING"
      ? { openingStatus: next, openingNote: next === "VERIFIED" ? null : body.note!.trim(), openingVerifiedByUsername: next === "VERIFIED" ? session.username : null, openingVerifiedAt: next === "VERIFIED" ? now : null }
      : { closingStatus: next, closingNote: next === "VERIFIED" ? null : body.note!.trim(), closingVerifiedByUsername: next === "VERIFIED" ? session.username : null, closingVerifiedAt: next === "VERIFIED" ? now : null };
    const opening = body.stage === "OPENING" ? next : report.openingStatus;
    const closing = body.stage === "CLOSING" ? next : report.closingStatus;
    const status = overallStatus(opening, closing);

    const saved = await prisma.dailyVehicleReport.update({
      where: { id: report.id },
      data: {
        ...stageData,
        status,
        verificationNote: next === "VERIFIED" ? report.verificationNote : body.note!.trim(),
        verifiedByUsername: status === "VERIFIED" ? session.username : null,
        verifiedAt: status === "VERIFIED" ? now : null
      }
    });
    return jsonData(serialize(saved));
  } catch (error) {
    return jsonError(error);
  }
}
