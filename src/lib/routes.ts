import { copy } from "@/lib/content";

export const navItems = [
  { key: "dashboard", href: "/", label: copy.nav.dashboard },
  { key: "parties", href: "/parties", label: copy.nav.parties },
  { key: "products", href: "/products", label: copy.nav.products },
  { key: "priceLists", href: "/price-lists", label: copy.nav.priceLists },
  { key: "orders", href: "/orders", label: copy.nav.orders },
  { key: "dispatch", href: "/dispatch", label: copy.nav.dispatch },
  { key: "invoices", href: "/invoices", label: copy.nav.invoices },
  { key: "payments", href: "/payments", label: copy.nav.payments },
  { key: "returns", href: "/returns", label: copy.nav.returns },
  { key: "stock", href: "/stock", label: copy.nav.stock },
  { key: "reports", href: "/reports", label: copy.nav.reports },
  { key: "analytics", href: "/analytics", label: copy.nav.analytics },
  { key: "settings", href: "/settings", label: copy.nav.settings }
] as const;
