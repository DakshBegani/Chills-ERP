export type CounterVisitOutcome = "ORDER" | "NO_ORDER";

export type NoOrderReason =
  | "STOCK_AVAILABLE"
  | "SHOP_CLOSED"
  | "OWNER_ABSENT"
  | "PAYMENT_PENDING"
  | "PRICE_TOO_HIGH"
  | "CREDIT_LIMIT_REACHED"
  | "BUYING_FROM_COMPETITOR"
  | "SLOW_SEASON"
  | "FREEZER_PROBLEM"
  | "OTHER";

export type CounterVisit = {
  id: string;
  visitDate: string;
  username: string;
  displayName: string;
  roleCode: string;
  vehicleId: string;
  partyNumber: string;
  partyName: string;
  outcome: CounterVisitOutcome;
  noOrderReason: NoOrderReason | null;
  noOrderNote: string | null;
  orderId: string | null;
  orderNumber: string | null;
  orderAmount: number | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  visitedAt: string;
};

/**
 * Shown in the order the field staff are most likely to need them, so the
 * common answers are reachable without scrolling the dropdown.
 */
export const noOrderReasons: { value: NoOrderReason; label: string }[] = [
  { value: "STOCK_AVAILABLE", label: "Still has stock" },
  { value: "SHOP_CLOSED", label: "Shop was closed" },
  { value: "OWNER_ABSENT", label: "Owner not available" },
  { value: "PAYMENT_PENDING", label: "Old payment pending" },
  { value: "PRICE_TOO_HIGH", label: "Price too high" },
  { value: "CREDIT_LIMIT_REACHED", label: "Credit limit reached" },
  { value: "BUYING_FROM_COMPETITOR", label: "Buying from competitor" },
  { value: "SLOW_SEASON", label: "Slow sales / off season" },
  { value: "FREEZER_PROBLEM", label: "Freezer full or not working" },
  { value: "OTHER", label: "Other reason" }
];

export const noOrderReasonLabels: Record<NoOrderReason, string> = Object.fromEntries(
  noOrderReasons.map((reason) => [reason.value, reason.label])
) as Record<NoOrderReason, string>;

export function isNoOrderReason(value: unknown): value is NoOrderReason {
  return typeof value === "string" && value in noOrderReasonLabels;
}

/**
 * Where the employee is in their day. Everything the field UI offers is gated
 * on this: no counters before the opening reading, none after the closing one.
 */
export type DayState = "NOT_STARTED" | "OPEN" | "CLOSED";

export function dayStateFrom(
  report: { openingOdometer?: number | null; closingOdometer?: number | null; autoClosedAt?: string | null } | undefined
): DayState {
  if (!report || !report.openingOdometer) return "NOT_STARTED";
  // A day the employee never closed is shut by the 04:30 sweep; it is closed
  // just the same, only without a closing reading.
  if (report.closingOdometer != null || report.autoClosedAt) return "CLOSED";
  return "OPEN";
}

/** The cutoff a forgotten day is closed at, in the vehicle's local time. */
export const AUTO_CLOSE_LABEL = "4:30 AM";

export type CounterVisitSummary = {
  visited: number;
  withOrder: number;
  withoutOrder: number;
  orderValue: number;
  /** Share of visited counters that placed an order, 0-100. */
  conversionPercent: number;
  reasonCounts: { reason: NoOrderReason; label: string; count: number }[];
};

export function summarizeVisits(visits: CounterVisit[]): CounterVisitSummary {
  const withOrder = visits.filter((visit) => visit.outcome === "ORDER");
  const withoutOrder = visits.filter((visit) => visit.outcome === "NO_ORDER");

  const counts = new Map<NoOrderReason, number>();
  for (const visit of withoutOrder) {
    if (!visit.noOrderReason) continue;
    counts.set(visit.noOrderReason, (counts.get(visit.noOrderReason) ?? 0) + 1);
  }

  return {
    visited: visits.length,
    withOrder: withOrder.length,
    withoutOrder: withoutOrder.length,
    orderValue: withOrder.reduce((total, visit) => total + (visit.orderAmount ?? 0), 0),
    conversionPercent: visits.length ? Math.round((withOrder.length / visits.length) * 100) : 0,
    reasonCounts: [...counts.entries()]
      .map(([reason, count]) => ({ reason, label: noOrderReasonLabels[reason], count }))
      .sort((a, b) => b.count - a.count)
  };
}
