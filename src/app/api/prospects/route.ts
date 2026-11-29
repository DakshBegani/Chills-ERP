import { NextRequest } from "next/server";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireRole } from "@/lib/auth/guard";
import { localDateKey } from "@/lib/daily-reports";
import { prisma } from "@/lib/db";
import { flushFactorySync, queueDsrSync, queueFactorySync } from "@/lib/factory/factory-sync";

export const dynamic = "force-dynamic";

/** New counters the field team found today, newest first. */
export async function GET(request: NextRequest) {
  try {
    const session = await requireRole(request, "MARKETING", "DELIVERY", "BACK_OFFICE", "ADMIN");
    const isFieldProfile = session.role === "MARKETING" || session.role === "DELIVERY";
    const prospects = await prisma.prospect.findMany({
      where: isFieldProfile ? { capturedByUsername: session.username } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
      // The photo is heavy and no list screen shows it.
      omit: { photoData: true }
    });
    return jsonData(prospects);
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * Records a counter the team has approached but which is not a customer yet.
 *
 * This never creates a Party: real accounts are opened by the office in the
 * factory master, and a lead that never converts must not become billable by
 * accident. The row is mirrored to tbl_prospect_master through the usual
 * outbox, so a factory outage delays the mirror but never loses the lead.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireRole(request, "MARKETING", "DELIVERY", "BACK_OFFICE", "ADMIN");
    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      ownerName?: string;
      phone?: string;
      beatCode?: string;
      notes?: string;
      leadStatus?: string;
      photoData?: string;
    };

    const name = body.name?.trim();
    if (!name) return jsonData({ message: "Enter the counter name." }, { status: 400 });

    // Only the three the factory's funnel understands; anything else is WARM.
    const leadStatus = ["HOT", "WARM", "COLD"].includes(body.leadStatus ?? "") ? body.leadStatus! : "WARM";
    const photoData = body.photoData?.startsWith("data:image/") && body.photoData.length <= 1_500_000 ? body.photoData : null;

    const phone = body.phone?.replace(/\D/g, "").slice(0, 15) || null;
    if (phone && phone.length < 10) {
      return jsonData({ message: "Enter a 10-digit phone number, or leave it empty." }, { status: 400 });
    }

    const saved = await prisma.$transaction(async (tx) => {
      const prospect = await tx.prospect.create({
        data: {
          name,
          ownerName: body.ownerName?.trim() || null,
          phone,
          beatCode: body.beatCode?.trim() || null,
          notes: body.notes?.trim() || null,
          leadStatus,
          photoData,
          capturedByUsername: session.username,
          capturedByName: session.displayName,
          visitDate: new Date(`${localDateKey()}T00:00:00.000Z`)
        }
      });
      await queueFactorySync(tx, "PROSPECT", prospect.id);
      // A new counter is a visit too: it appears on the day's DSR as NEW.
      await queueDsrSync(tx, prospect.visitDate, session.username);
      return prospect;
    });

    void flushFactorySync().catch(() => undefined);
    // Echo everything except the photo, which the caller already holds.
    const { photoData: _photo, ...withoutPhoto } = saved;
    return jsonData(withoutPhoto, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
