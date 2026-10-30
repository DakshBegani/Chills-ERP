import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { jsonData } from "@/lib/api-response";
import { prisma } from "@/lib/db";
import { localDateKey } from "@/lib/daily-reports";
import { createId } from "@/lib/id";
import { storageKeys } from "@/lib/local-erp";

type ReportSession = {
  username: string;
  role: "ADMIN" | "BACK_OFFICE" | "DELIVERY" | "MARKETING";
  deliveryVehicleId?: string;
};

function reportSession(request: NextRequest) {
  const rawSession = request.cookies.get(storageKeys.authSession)?.value;
  if (!rawSession) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(rawSession)) as ReportSession;
    return parsed?.username && parsed?.role ? parsed : null;
  } catch {
    return null;
  }
}

function accessError(status: 401 | 403, message: string) {
  return jsonData({ message }, { status });
}

function reportDate(value?: string | null) {
  const key = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDateKey();
  return new Date(`${key}T00:00:00.000Z`);
}

type DbDailyVehicleReport = {
  id: string;
  reportDate: Date;
  username: string;
  displayName: string;
  roleCode: string;
  vehicleId: string;
  vehicleName: string;
  openingOdometer: Prisma.Decimal;
  closingOdometer: Prisma.Decimal | null;
  openingImageData: string | null;
  closingImageData: string | null;
  status: string;
  verificationNote: string | null;
  verifiedByUsername: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function serialize(report: DbDailyVehicleReport) {
  return {
    ...report,
    reportDate: report.reportDate.toISOString().slice(0, 10),
    openingOdometer: report.openingOdometer.toNumber(),
    closingOdometer: report.closingOdometer?.toNumber() ?? null,
    verifiedAt: report.verifiedAt?.toISOString() ?? null,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString()
  };
}

export async function GET(request: NextRequest) {
  if (!reportSession(request)) return accessError(401, "Sign in to view daily reports.");
  const date = reportDate(request.nextUrl.searchParams.get("date"));
  const reports = await prisma.$queryRaw<DbDailyVehicleReport[]>(Prisma.sql`
    SELECT
      "id", "reportDate", "username", "displayName", "roleCode", "vehicleId", "vehicleName",
      "openingOdometer", "closingOdometer", "openingImageData", "closingImageData", "status",
      "verificationNote", "verifiedByUsername", "verifiedAt", "createdAt", "updatedAt"
    FROM "daily_vehicle_reports"
    WHERE "reportDate" = ${date}::date
    ORDER BY "roleCode" ASC, "vehicleName" ASC
  `);
  return jsonData(reports.map(serialize));
}

function validImageData(value: unknown) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 1_500_000 || !/^data:image\/(?:jpeg|png|webp);base64,/i.test(value)) {
    throw new Error("Odometer evidence must be a JPEG, PNG, or WebP image under 1 MB.");
  }
  return value;
}

export async function POST(request: NextRequest) {
  const session = reportSession(request);
  if (!session) return accessError(401, "Sign in to submit daily readings.");
  if (!(["MARKETING", "DELIVERY"] as const).includes(session.role as "MARKETING" | "DELIVERY")) {
    return accessError(403, "Only field profiles can submit odometer readings.");
  }
  const body = (await request.json()) as {
    date?: string;
    username: string;
    displayName: string;
    roleCode: string;
    vehicleId: string;
    vehicleName: string;
    openingOdometer: number;
    closingOdometer?: number | null;
    openingImageData?: string | null;
    closingImageData?: string | null;
  };
  const date = reportDate(body.date);
  if (body.username !== session.username || (session.deliveryVehicleId && body.vehicleId !== session.deliveryVehicleId)) {
    return accessError(403, "Readings must match the signed-in employee and vehicle.");
  }
  const openingOdometer = Math.max(0, Number(body.openingOdometer) || 0);
  const closingValue = body.closingOdometer == null ? null : Math.max(0, Number(body.closingOdometer) || 0);
  const closingOdometer = closingValue != null && closingValue >= openingOdometer ? closingValue : null;
  let openingImageData: string | null;
  let closingImageData: string | null;
  try {
    openingImageData = validImageData(body.openingImageData);
    closingImageData = validImageData(body.closingImageData);
  } catch (error) {
    return jsonData({ message: error instanceof Error ? error.message : "Invalid odometer evidence." }, { status: 400 });
  }
  if (!openingImageData) return jsonData({ message: "Opening odometer photo is required." }, { status: 400 });
  if (closingOdometer != null && !closingImageData) return jsonData({ message: "Closing odometer photo is required." }, { status: 400 });
  const status = closingOdometer != null && closingImageData ? "AWAITING_VERIFICATION" : "OPENING_SUBMITTED";

  const [saved] = await prisma.$queryRaw<DbDailyVehicleReport[]>(Prisma.sql`
    INSERT INTO "daily_vehicle_reports" (
      "id", "reportDate", "username", "displayName", "roleCode", "vehicleId", "vehicleName",
      "openingOdometer", "closingOdometer", "openingImageData", "closingImageData", "status",
      "verificationNote", "verifiedByUsername", "verifiedAt", "createdAt", "updatedAt"
    ) VALUES (
      ${createId("daily-report")}, ${date}::date, ${body.username}, ${body.displayName}, ${body.roleCode},
      ${body.vehicleId}, ${body.vehicleName}, ${openingOdometer}, ${closingOdometer},
      ${openingImageData}, ${closingImageData}, ${status}, NULL, NULL, NULL, NOW(), NOW()
    )
    ON CONFLICT ("reportDate", "username") DO UPDATE SET
      "displayName" = EXCLUDED."displayName",
      "roleCode" = EXCLUDED."roleCode",
      "vehicleId" = EXCLUDED."vehicleId",
      "vehicleName" = EXCLUDED."vehicleName",
      "openingOdometer" = EXCLUDED."openingOdometer",
      "closingOdometer" = EXCLUDED."closingOdometer",
      "openingImageData" = EXCLUDED."openingImageData",
      "closingImageData" = EXCLUDED."closingImageData",
      "status" = EXCLUDED."status",
      "verificationNote" = NULL,
      "verifiedByUsername" = NULL,
      "verifiedAt" = NULL,
      "updatedAt" = NOW()
    RETURNING
      "id", "reportDate", "username", "displayName", "roleCode", "vehicleId", "vehicleName",
      "openingOdometer", "closingOdometer", "openingImageData", "closingImageData", "status",
      "verificationNote", "verifiedByUsername", "verifiedAt", "createdAt", "updatedAt"
  `);

  return jsonData(serialize(saved));
}

export async function PATCH(request: NextRequest) {
  const session = reportSession(request);
  if (!session) return accessError(401, "Sign in to review daily readings.");
  if (session.role !== "ADMIN" && session.role !== "BACK_OFFICE") {
    return accessError(403, "Only Back Office or Admin can verify daily readings.");
  }
  const body = (await request.json()) as {
    id?: string;
    action?: "VERIFY" | "REQUEST_CORRECTION";
    verifierUsername?: string;
    note?: string;
  };
  if (!body.id || !body.verifierUsername || !body.action) {
    return jsonData({ message: "Report, verifier, and action are required." }, { status: 400 });
  }
  if (body.verifierUsername !== session.username) return accessError(403, "Verifier must match the signed-in employee.");
  if (body.action === "REQUEST_CORRECTION" && !body.note?.trim()) {
    return jsonData({ message: "Add a correction reason." }, { status: 400 });
  }

  const nextStatus = body.action === "VERIFY" ? "VERIFIED" : "CORRECTION_REQUIRED";
  const [saved] = await prisma.$queryRaw<DbDailyVehicleReport[]>(Prisma.sql`
    UPDATE "daily_vehicle_reports"
    SET
      "status" = ${nextStatus},
      "verificationNote" = ${body.action === "VERIFY" ? null : body.note?.trim() ?? null},
      "verifiedByUsername" = ${body.action === "VERIFY" ? body.verifierUsername : null},
      "verifiedAt" = ${body.action === "VERIFY" ? new Date() : null},
      "updatedAt" = NOW()
    WHERE "id" = ${body.id}
      AND "closingOdometer" IS NOT NULL
      AND "openingImageData" IS NOT NULL
      AND "closingImageData" IS NOT NULL
      AND "status" IN ('AWAITING_VERIFICATION', 'CORRECTION_REQUIRED')
    RETURNING
      "id", "reportDate", "username", "displayName", "roleCode", "vehicleId", "vehicleName",
      "openingOdometer", "closingOdometer", "openingImageData", "closingImageData", "status",
      "verificationNote", "verifiedByUsername", "verifiedAt", "createdAt", "updatedAt"
  `);

  if (!saved) return jsonData({ message: "This report is not ready for verification." }, { status: 409 });
  return jsonData(serialize(saved));
}
