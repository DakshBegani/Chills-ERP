export type AnalyticsPeriod = "week" | "month" | "quarter" | "year";

export const analyticsPeriods: { value: AnalyticsPeriod; label: string; days: number }[] = [
  { value: "week", label: "This week", days: 7 },
  { value: "month", label: "This month", days: 30 },
  { value: "quarter", label: "3 months", days: 90 },
  { value: "year", label: "This year", days: 365 }
];

export function isAnalyticsPeriod(value: unknown): value is AnalyticsPeriod {
  return typeof value === "string" && analyticsPeriods.some((period) => period.value === value);
}

export function daysForPeriod(period: AnalyticsPeriod) {
  return analyticsPeriods.find((entry) => entry.value === period)?.days ?? 30;
}

export type ProductRow = {
  sku: string;
  name: string;
  category: string;
  boxes: number;
  revenue: number;
  invoiceCount: number;
};

export type PartyRow = {
  partyNumber: string;
  name: string;
  category: string;
  revenue: number;
  boxes: number;
  invoiceCount: number;
  outstanding: number;
};

export type TrendPoint = { date: string; revenue: number; boxes: number; invoices: number };

export type CategoryRow = { category: string; boxes: number; revenue: number };

export type StaffRow = {
  username: string;
  displayName: string;
  roleCode: string;
  counters: number;
  orders: number;
  orderValue: number;
  conversionPercent: number;
};

export type AnalyticsPayload = {
  period: AnalyticsPeriod;
  from: string;
  to: string;
  headline: {
    revenue: number;
    revenueChangePercent: number | null;
    invoiceCount: number;
    boxesSold: number;
    activeParties: number;
    averageInvoiceValue: number;
    collected: number;
    outstanding: number;
  };
  topProducts: ProductRow[];
  slowProducts: ProductRow[];
  topParties: PartyRow[];
  categories: CategoryRow[];
  trend: TrendPoint[];
  staff: StaffRow[];
  declineReasons: { reason: string; label: string; count: number }[];
  counters: { visited: number; withOrder: number; conversionPercent: number };
};

/** Human label for a ProductCategory enum value. */
export function categoryLabel(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
