export const apiRoutes = {
  auth: ["/api/auth/login", "/api/auth/logout", "/api/auth/me"],
  masters: ["/api/parties", "/api/products", "/api/price-lists", "/api/routes", "/api/vehicles"],
  orders: ["/api/orders", "/api/pricing/resolve"],
  dispatch: ["/api/dispatches", "/api/dispatches/:id/loading-sheet"],
  delivery: ["/api/delivery/today", "/api/delivery/orders/:id/confirm"],
  invoices: ["/api/invoices", "/api/invoices/from-delivery", "/api/invoices/:id/pdf"],
  payments: ["/api/payments", "/api/parties/:id/ledger", "/api/parties/:id/outstanding"],
  reports: ["/api/reports/sales/daily", "/api/reports/accounts/outstanding"]
} as const;
