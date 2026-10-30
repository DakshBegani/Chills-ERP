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
    "stock:manage",
    "reports:read"
  ],
  MARKETING: [
    "dashboard:read",
    "orders:manage",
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
    payments: permissions.includes("payments:manage"),
    returns: false,
    stock: permissions.includes("stock:manage"),
    reports: permissions.includes("reports:read"),
    access: false,
    settings: permissions.includes("settings:manage")
  };
}
