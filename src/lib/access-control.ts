export type RoleCode =
  | "ADMIN_OWNER"
  | "OFFICE_STAFF"
  | "SALES_DELIVERY"
  | "DISPATCH_MANAGER"
  | "ACCOUNTANT"
  | "VIEWER";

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
  ADMIN_OWNER: [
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
  OFFICE_STAFF: [
    "dashboard:read",
    "parties:manage",
    "products:manage",
    "orders:manage",
    "invoices:read",
    "reports:read"
  ],
  SALES_DELIVERY: [
    "dashboard:read",
    "orders:manage",
    "delivery:confirm",
    "invoices:create",
    "invoices:read",
    "payments:manage",
    "stock:manage"
  ],
  DISPATCH_MANAGER: [
    "dashboard:read",
    "orders:manage",
    "dispatch:manage",
    "invoices:read",
    "reports:read"
  ],
  ACCOUNTANT: [
    "dashboard:read",
    "invoices:read",
    "payments:manage",
    "ledger:read",
    "reports:read"
  ],
  VIEWER: ["dashboard:read", "invoices:read", "ledger:read", "reports:read"]
};

export function isRoleCode(value: string | null): value is RoleCode {
  return Boolean(value && value in rolePermissions);
}

export function can(role: RoleCode, permission: Permission) {
  return (rolePermissions[role] ?? rolePermissions.ADMIN_OWNER).includes(permission);
}

export function permissionsFor(role: RoleCode) {
  return rolePermissions[role] ?? rolePermissions.ADMIN_OWNER;
}

export function visibleNavForRole(role: RoleCode) {
  const permissions = rolePermissions[role] ?? rolePermissions.ADMIN_OWNER;

  return {
    dashboard: permissions.includes("dashboard:read"),
    parties: true,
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
