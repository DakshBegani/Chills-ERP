import { NextRequest } from "next/server";
import { LocalInvoice } from "@/lib/local-erp";
import { listInvoices, upsertLocalInvoice } from "@/lib/erp-db";
import { jsonData, jsonError } from "@/lib/api-response";
import { requirePermission, scopedVehicleId } from "@/lib/auth/guard";

export async function GET(request: NextRequest) {
  try {
    const user = await requirePermission(request, "invoices:read");
    const searchParams = request.nextUrl.searchParams;
    return jsonData(
      await listInvoices({
        limit: Number(searchParams.get("limit") ?? 250),
        cursor: searchParams.get("cursor") ?? undefined,
        vehicleId: scopedVehicleId(user, searchParams.get("vehicleId"))
      }),
      { privateMaxAge: 3, staleWhileRevalidate: 15 }
    );
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requirePermission(request, "invoices:create");
    const body = (await request.json()) as LocalInvoice;
    if ("data" in (body as object)) {
      return jsonData({ message: "Bulk replace is no longer supported. Save one record at a time." }, { status: 400 });
    }
    return jsonData(await upsertLocalInvoice(body));
  } catch (error) {
    return jsonError(error);
  }
}
