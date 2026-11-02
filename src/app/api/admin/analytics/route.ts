import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { jsonData, jsonError } from "@/lib/api-response";
import { requireRole } from "@/lib/auth/guard";
import {
  categoryLabel,
  daysForPeriod,
  isAnalyticsPeriod,
  type AnalyticsPayload,
  type AnalyticsPeriod,
  type CategoryRow,
  type PartyRow,
  type ProductRow,
  type StaffRow,
  type TrendPoint
} from "@/lib/analytics";
import { noOrderReasonLabels, type NoOrderReason } from "@/lib/counter-visits";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const num = (value: unknown) => Number(value ?? 0);

/**
 * Business analytics for the owner.
 *
 * Every figure is aggregated in SQL rather than by loading rows into the app —
 * the product and party breakdowns span every invoice line in the period, which
 * is far too much to pull over the wire.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN");

    const requested = request.nextUrl.searchParams.get("period");
    const period: AnalyticsPeriod = isAnalyticsPeriod(requested) ? requested : "month";
    const days = daysForPeriod(period);

    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    // Same length again, immediately before, for the change figure.
    const previousFrom = new Date(from.getTime() - days * 24 * 60 * 60 * 1000);

    const [
      headlineRows,
      previousRows,
      collectedRows,
      outstandingRows,
      topProductRows,
      slowProductRows,
      topPartyRows,
      categoryRows,
      trendRows,
      staffRows,
      declineRows,
      counterRows
    ] = await Promise.all([
      // Boxes are rolled up per invoice first. Joining invoice_items directly
      // would repeat each invoice once per line and inflate the revenue sum.
      prisma.$queryRaw<{ revenue: unknown; invoices: unknown; boxes: unknown; parties: unknown }[]>`
        WITH invoice_boxes AS (
          SELECT "invoiceId", SUM("quantityBoxes") AS boxes
          FROM "invoice_items"
          GROUP BY "invoiceId"
        )
        SELECT
          COALESCE(SUM(i."totalAmount"), 0) AS revenue,
          COUNT(i."id")                     AS invoices,
          COALESCE(SUM(ib.boxes), 0)        AS boxes,
          COUNT(DISTINCT i."partyId")       AS parties
        FROM "invoices" i
        LEFT JOIN invoice_boxes ib ON ib."invoiceId" = i."id"
        WHERE i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
      `,

      prisma.$queryRaw<{ revenue: unknown }[]>`
        SELECT COALESCE(SUM("totalAmount"), 0) AS revenue
        FROM "invoices"
        WHERE "invoiceDate" >= ${previousFrom} AND "invoiceDate" < ${from}
      `,

      prisma.$queryRaw<{ collected: unknown }[]>`
        SELECT COALESCE(SUM("amount"), 0) AS collected
        FROM "payments"
        WHERE "paymentDate" >= ${from} AND "paymentDate" <= ${to}
      `,

      prisma.$queryRaw<{ outstanding: unknown }[]>`
        SELECT COALESCE(SUM("balanceAmount"), 0) AS outstanding
        FROM "invoices"
        WHERE "paymentStatus" <> 'PAID'
      `,

      // Most-requested products in the period.
      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          p."sku", p."invoicePrintName" AS name, p."category"::text AS category,
          COALESCE(SUM(ii."quantityBoxes"), 0) AS boxes,
          COALESCE(SUM(ii."lineTotal"), 0)     AS revenue,
          COUNT(DISTINCT ii."invoiceId")       AS "invoiceCount"
        FROM "invoice_items" ii
        JOIN "invoices" i ON i."id" = ii."invoiceId"
        JOIN "products" p ON p."id" = ii."productId"
        WHERE i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
        GROUP BY p."sku", p."invoicePrintName", p."category"
        ORDER BY boxes DESC, revenue DESC
        LIMIT 10
      `,

      // Slowest movers. A LEFT JOIN so active products with NO sales in the
      // period still appear — those are the ones worth knowing about.
      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          p."sku", p."invoicePrintName" AS name, p."category"::text AS category,
          COALESCE(SUM(ii."quantityBoxes"), 0) AS boxes,
          COALESCE(SUM(ii."lineTotal"), 0)     AS revenue,
          COUNT(DISTINCT ii."invoiceId")       AS "invoiceCount"
        FROM "products" p
        LEFT JOIN "invoice_items" ii ON ii."productId" = p."id"
          AND EXISTS (
            SELECT 1 FROM "invoices" i
            WHERE i."id" = ii."invoiceId"
              AND i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
          )
        WHERE p."isActive" = true
        GROUP BY p."sku", p."invoicePrintName", p."category"
        ORDER BY boxes ASC, p."invoicePrintName" ASC
        LIMIT 10
      `,

      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          pa."partyNumber", pa."name", pa."category"::text AS category,
          COALESCE(SUM(i."totalAmount"), 0) AS revenue,
          COALESCE((
            SELECT SUM(ii."quantityBoxes")
            FROM "invoice_items" ii
            WHERE ii."invoiceId" IN (
              SELECT i2."id" FROM "invoices" i2
              WHERE i2."partyId" = pa."id"
                AND i2."invoiceDate" >= ${from} AND i2."invoiceDate" <= ${to}
            )
          ), 0) AS boxes,
          COUNT(DISTINCT i."id") AS "invoiceCount",
          COALESCE((
            SELECT SUM(i3."balanceAmount") FROM "invoices" i3
            WHERE i3."partyId" = pa."id" AND i3."paymentStatus" <> 'PAID'
          ), 0) AS outstanding
        FROM "parties" pa
        JOIN "invoices" i ON i."partyId" = pa."id"
        WHERE i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
        GROUP BY pa."id", pa."partyNumber", pa."name", pa."category"
        ORDER BY revenue DESC
        LIMIT 10
      `,

      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          p."category"::text AS category,
          COALESCE(SUM(ii."quantityBoxes"), 0) AS boxes,
          COALESCE(SUM(ii."lineTotal"), 0)     AS revenue
        FROM "invoice_items" ii
        JOIN "invoices" i ON i."id" = ii."invoiceId"
        JOIN "products" p ON p."id" = ii."productId"
        WHERE i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
        GROUP BY p."category"
        ORDER BY revenue DESC
      `,

      // Per-day totals. Boxes are summed from a pre-aggregated per-invoice CTE so
      // the invoice amount is not multiplied by its number of lines.
      prisma.$queryRaw<Record<string, unknown>[]>`
        WITH invoice_boxes AS (
          SELECT "invoiceId", SUM("quantityBoxes") AS boxes
          FROM "invoice_items"
          GROUP BY "invoiceId"
        )
        SELECT
          to_char(i."invoiceDate", 'YYYY-MM-DD') AS date,
          COALESCE(SUM(i."totalAmount"), 0)      AS revenue,
          COUNT(i."id")                          AS invoices,
          COALESCE(SUM(ib.boxes), 0)             AS boxes
        FROM "invoices" i
        LEFT JOIN invoice_boxes ib ON ib."invoiceId" = i."id"
        WHERE i."invoiceDate" >= ${from} AND i."invoiceDate" <= ${to}
        GROUP BY to_char(i."invoiceDate", 'YYYY-MM-DD')
        ORDER BY date ASC
      `,

      // Field performance comes from the counter log, so declined counters count.
      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          "username", "displayName", "roleCode",
          COUNT(*) AS counters,
          COUNT(*) FILTER (WHERE "outcome" = 'ORDER') AS orders,
          COALESCE(SUM("orderAmount") FILTER (WHERE "outcome" = 'ORDER'), 0) AS "orderValue"
        FROM "counter_visits"
        WHERE "visitDate" >= ${from}::date AND "visitDate" <= ${to}::date
        GROUP BY "username", "displayName", "roleCode"
        ORDER BY "orderValue" DESC
      `,

      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT "noOrderReason"::text AS reason, COUNT(*) AS count
        FROM "counter_visits"
        WHERE "visitDate" >= ${from}::date AND "visitDate" <= ${to}::date
          AND "outcome" = 'NO_ORDER' AND "noOrderReason" IS NOT NULL
        GROUP BY "noOrderReason"
        ORDER BY count DESC
      `,

      prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT
          COUNT(*) AS visited,
          COUNT(*) FILTER (WHERE "outcome" = 'ORDER') AS "withOrder"
        FROM "counter_visits"
        WHERE "visitDate" >= ${from}::date AND "visitDate" <= ${to}::date
      `
    ]);

    const headline = headlineRows[0] ?? {};
    const revenue = num(headline.revenue);
    const previousRevenue = num(previousRows[0]?.revenue);
    const invoiceCount = num(headline.invoices);

    const toProductRow = (row: Record<string, unknown>): ProductRow => ({
      sku: String(row.sku),
      name: String(row.name),
      category: categoryLabel(String(row.category)),
      boxes: num(row.boxes),
      revenue: num(row.revenue),
      invoiceCount: num(row.invoiceCount)
    });

    const visited = num(counterRows[0]?.visited);
    const withOrder = num(counterRows[0]?.withOrder);

    const payload: AnalyticsPayload = {
      period,
      from: from.toISOString(),
      to: to.toISOString(),
      headline: {
        revenue,
        // Null rather than a misleading "+100%" when there is no baseline.
        revenueChangePercent: previousRevenue > 0
          ? Math.round(((revenue - previousRevenue) / previousRevenue) * 100)
          : null,
        invoiceCount,
        boxesSold: num(headline.boxes),
        activeParties: num(headline.parties),
        averageInvoiceValue: invoiceCount ? Math.round(revenue / invoiceCount) : 0,
        collected: num(collectedRows[0]?.collected),
        outstanding: num(outstandingRows[0]?.outstanding)
      },
      topProducts: topProductRows.map(toProductRow),
      slowProducts: slowProductRows.map(toProductRow),
      topParties: topPartyRows.map((row): PartyRow => ({
        partyNumber: String(row.partyNumber),
        name: String(row.name),
        category: categoryLabel(String(row.category)),
        revenue: num(row.revenue),
        boxes: num(row.boxes),
        invoiceCount: num(row.invoiceCount),
        outstanding: num(row.outstanding)
      })),
      categories: categoryRows.map((row): CategoryRow => ({
        category: categoryLabel(String(row.category)),
        boxes: num(row.boxes),
        revenue: num(row.revenue)
      })),
      trend: trendRows.map((row): TrendPoint => ({
        date: String(row.date),
        revenue: num(row.revenue),
        boxes: num(row.boxes),
        invoices: num(row.invoices)
      })),
      staff: staffRows.map((row): StaffRow => {
        const counters = num(row.counters);
        const orders = num(row.orders);
        return {
          username: String(row.username),
          displayName: String(row.displayName),
          roleCode: String(row.roleCode),
          counters,
          orders,
          orderValue: num(row.orderValue),
          conversionPercent: counters ? Math.round((orders / counters) * 100) : 0
        };
      }),
      declineReasons: declineRows.map((row) => {
        const reason = String(row.reason) as NoOrderReason;
        return { reason, label: noOrderReasonLabels[reason] ?? reason, count: num(row.count) };
      }),
      counters: {
        visited,
        withOrder,
        conversionPercent: visited ? Math.round((withOrder / visited) * 100) : 0
      }
    };

    return jsonData(payload, { privateMaxAge: 60, staleWhileRevalidate: 300 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) return jsonError(error);
    return jsonError(error);
  }
}
