import { NextRequest } from "next/server";
import type { CounterVisit as DbCounterVisit, Prisma } from "@prisma/client";
import { jsonData, jsonError } from "@/lib/api-response";
import { AuthError, requirePermission } from "@/lib/auth/guard";
import type { StaffSessionUser } from "@/lib/auth/session";
import { isNoOrderReason, type CounterVisit } from "@/lib/counter-visits";
import { localDateKey } from "@/lib/daily-reports";
import { prisma } from "@/lib/db";
import { flushFactorySync, queueDsrSync } from "@/lib/factory/factory-sync";

export const dynamic = "force-dynamic";

function visitDate(value?: string | null) {
  const key = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : localDateKey();
  return new Date(`${key}T00:00:00.000Z`);
}

function serialize(visit: DbCounterVisit): CounterVisit {
  return {
    id: visit.id,
    visitDate: visit.visitDate.toISOString().slice(0, 10),
    username: visit.username,
    displayName: visit.displayName,
    roleCode: visit.roleCode,
    vehicleId: visit.vehicleId,
    partyNumber: visit.partyNumber,
    partyName: visit.partyName,
    outcome: visit.outcome,
    noOrderReason: visit.noOrderReason,
    noOrderNote: visit.noOrderNote,
    orderId: visit.orderId,
    orderNumber: visit.orderNumber,
    orderAmount: visit.orderAmount == null ? null : Number(visit.orderAmount),
    invoiceId: visit.invoiceId,
    invoiceNumber: visit.invoiceNumber,
    visitedAt: visit.visitedAt.toISOString()
  };
}

const isFieldStaff = (user: StaffSessionUser) => user.role === "MARKETING" || user.role === "DELIVERY";

/**
 * The day must be open to record a counter.
 *
 * Checked on the server so the rule holds even if the UI is bypassed: without
 * an opening reading there is no day to attach work to, and after the closing
 * reading the day's numbers have already gone to Back Office.
 */
async function assertDayIsOpen(username: string, date: Date) {
  const report = await prisma.dailyVehicleReport.findUnique({
    where: { reportDate_username: { reportDate: date, username } },
    select: { openingOdometer: true, closingOdometer: true, autoClosedAt: true }
  });

  if (!report?.openingOdometer) {
    throw new AuthError(409, "Start your day with the opening odometer reading first.");
  }
  if (report.autoClosedAt) {
    throw new AuthError(409, "That day was closed automatically at 4:30 AM because it was left open. Ask Back Office to reopen it.");
  }
  if (report.closingOdometer != null) {
    throw new AuthError(409, "Your day is already closed. Ask Back Office to reopen it if you need to add a counter.");
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const params = request.nextUrl.searchParams;
    const date = visitDate(params.get("date"));

    // Field staff see only their own round; reviewers can filter by person or vehicle.
    const where: Prisma.CounterVisitWhereInput = { visitDate: date };
    if (isFieldStaff(user)) {
      where.username = user.username;
    } else {
      const username = params.get("username");
      const vehicleId = params.get("vehicleId");
      if (username) where.username = username;
      if (vehicleId) where.vehicleId = vehicleId;
    }

    const visits = await prisma.counterVisit.findMany({ where, orderBy: { visitedAt: "asc" } });
    return jsonData(visits.map(serialize));
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Records one counter.
 *
 * Body: { date?, partyNumber, partyName, outcome, noOrderReason?, noOrderNote?,
 *         orderId?, orderNumber?, orderAmount?, invoiceId?, invoiceNumber? }
 *
 * Employee, role and vehicle always come from the session. Re-posting the same
 * counter on the same day updates that row rather than adding a duplicate, so a
 * retried request from a phone with a bad signal is harmless.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission(request, "orders:manage");
    if (!isFieldStaff(user)) {
      throw new AuthError(403, "Only marketing and delivery staff record counter visits.");
    }
    if (!user.vehicleId) {
      throw new AuthError(400, "Your account is not assigned to a vehicle. Ask the admin to set one.");
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const date = visitDate(typeof body.date === "string" ? body.date : null);
    await assertDayIsOpen(user.username, date);

    const partyNumber = String(body.partyNumber ?? "").trim();
    const partyName = String(body.partyName ?? "").trim();
    if (!partyNumber || !partyName) throw new AuthError(400, "Choose which counter you visited.");

    const outcome: DbCounterVisit["outcome"] | null =
      body.outcome === "ORDER" ? "ORDER" : body.outcome === "NO_ORDER" ? "NO_ORDER" : null;
    if (!outcome) throw new AuthError(400, "Say whether the counter placed an order.");

    let noOrderReason: CounterVisit["noOrderReason"] = null;
    let noOrderNote: string | null = null;

    if (outcome === "NO_ORDER") {
      if (!isNoOrderReason(body.noOrderReason)) {
        throw new AuthError(400, "Choose a reason why there was no order.");
      }
      noOrderReason = body.noOrderReason;
      noOrderNote = typeof body.noOrderNote === "string" ? body.noOrderNote.trim() || null : null;
      if (noOrderReason === "OTHER" && !noOrderNote) {
        throw new AuthError(400, "Write the reason when you choose “Other reason”.");
      }
    }

    const orderAmount = Number(body.orderAmount);
    const shared = {
      displayName: user.displayName,
      roleCode: user.role,
      vehicleId: user.vehicleId,
      partyName,
      outcome,
      noOrderReason,
      noOrderNote,
      orderId: outcome === "ORDER" && typeof body.orderId === "string" ? body.orderId : null,
      orderNumber: outcome === "ORDER" && typeof body.orderNumber === "string" ? body.orderNumber : null,
      orderAmount: outcome === "ORDER" && Number.isFinite(orderAmount) ? orderAmount : null,
      invoiceId: outcome === "ORDER" && typeof body.invoiceId === "string" ? body.invoiceId : null,
      invoiceNumber: outcome === "ORDER" && typeof body.invoiceNumber === "string" ? body.invoiceNumber : null,
      visitedAt: new Date()
    };

    const visit = await prisma.counterVisit.upsert({
      where: { visitDate_username_partyNumber: { visitDate: date, username: user.username, partyNumber } },
      create: { visitDate: date, username: user.username, partyNumber, ...shared },
      update: shared
    });
    await queueDsrSync(prisma, date, user.username);
    void flushFactorySync().catch(() => undefined);

    return jsonData(serialize(visit));
  } catch (error) {
    return jsonError(error);
  }
}

/** Undo a counter recorded by mistake. Only your own, only while the day is open. */
export async function DELETE(request: NextRequest) {
  try {
    const user = await requirePermission(request, "orders:manage");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new AuthError(400, "Which counter should be removed?");

    const visit = await prisma.counterVisit.findUnique({ where: { id } });
    if (!visit) throw new AuthError(404, "That counter visit was not found.");

    if (isFieldStaff(user)) {
      if (visit.username !== user.username) throw new AuthError(404, "That counter visit was not found.");
      await assertDayIsOpen(user.username, visit.visitDate);
      if (visit.outcome === "ORDER") {
        throw new AuthError(409, "This counter has an order against it. Cancel the order first.");
      }
    } else if (user.role !== "ADMIN") {
      throw new AuthError(403, "Only the admin can remove another employee's counter visit.");
    }

    await prisma.counterVisit.delete({ where: { id: visit.id } });
    await queueDsrSync(prisma, visit.visitDate, visit.username);
    void flushFactorySync().catch(() => undefined);
    return jsonData({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
