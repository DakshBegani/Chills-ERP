export type RoleCode =
  | "ADMIN"
  | "BACK_OFFICE"
  | "DELIVERY"
  | "MARKETING";

export type Permission =
  | "dashboard:read"
  | "parties:manage"
  | "products:manage"
  | "prices:manage"
  | "orders:manage"
  | "dispatch:manage"
  | "delivery:confirm"
  | "invoices:create"
  | "invoices:read"
  | "payments:manage"
  // Taking money at a counter against what the party owes. Narrower than
  // payments:manage (the owner's Payments screen) and separate from
  // invoices:create, because marketing collects old dues but never bills.
  | "payments:collect"
  | "ledger:read"
  | "returns:manage"
  | "stock:manage"
  | "reports:read"
  | "settings:manage"
  | "credit:override";

const rolePermissions: Record<RoleCode, Permission[]> = {
  ADMIN: [
    "dashboard:read",
    "parties:manage",
    "products:manage",
    "prices:manage",
    "orders:manage",
    "dispatch:manage",
    "delivery:confirm",
    "invoices:create",
    "invoices:read",
    "payments:manage",
    "payments:collect",
    "ledger:read",
    "returns:manage",
    "stock:manage",
    "reports:read",
    "settings:manage",
    "credit:override"
  ],
  BACK_OFFICE: [
    "dashboard:read",
    "parties:manage",
    "orders:manage",
    "invoices:read",
    "stock:manage",
    "reports:read"
  ],
  DELIVERY: [
    "dashboard:read",
    "orders:manage",
    "delivery:confirm",
    "invoices:create",
    "invoices:read",
    "payments:manage",
    "payments:collect",
    "stock:manage",
    "reports:read"
  ],
  MARKETING: [
    "dashboard:read",
    "orders:manage",
    "payments:collect",
    "reports:read"
  ]
};

export function isRoleCode(value: string | null): value is RoleCode {
  return Boolean(value && value in rolePermissions);
}

export function can(role: RoleCode, permission: Permission) {
  return (rolePermissions[role] ?? rolePermissions.ADMIN).includes(permission);
}

export function permissionsFor(role: RoleCode) {
  return rolePermissions[role] ?? rolePermissions.ADMIN;
}

export function visibleNavForRole(role: RoleCode) {
  const permissions = rolePermissions[role] ?? rolePermissions.ADMIN;

  return {
    dashboard: permissions.includes("dashboard:read"),
    parties: role === "ADMIN" || role === "BACK_OFFICE",
    products: false,
    priceLists: false,
    orders: permissions.includes("orders:manage"),
    dispatch: false,
    delivery: permissions.includes("delivery:confirm"),
    invoices: permissions.includes("invoices:read") || permissions.includes("invoices:create"),
    // Collections are recorded on the invoice itself; the separate Payments list is for the owner.
    payments: role === "ADMIN",
    returns: false,
    // Vehicle stock is managed by the vehicle (Delivery); Back Office sees it in the Daily Stock Report.
    stock: role === "ADMIN" || role === "DELIVERY",
    reports: permissions.includes("reports:read"),
    // Business analytics are the owner's view of the market, not an operational screen.
    analytics: role === "ADMIN",
    access: false,
    // Everyone can open Settings: field staff get the language switch and sign
    // out there, while vehicles and staff accounts inside stay owner-only.
    settings: true
  };
}

export const roleLabels: Record<RoleCode, string> = {
  ADMIN: "Admin",
  BACK_OFFICE: "Back Office",
  DELIVERY: "Delivery",
  MARKETING: "Marketing"
};
