import type { NextRequest } from "next/server";
import type { AppRole } from "@prisma/client";
import { can, type Permission, type RoleCode } from "@/lib/access-control";
import { getSessionUserFromRequest, type StaffSessionUser } from "@/lib/auth/session";

/** Thrown so route handlers can let `jsonError` turn it into the right status. */
export class AuthError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export async function requireSession(request: NextRequest): Promise<StaffSessionUser> {
  const user = await getSessionUserFromRequest(request);
  if (!user) throw new AuthError(401, "Sign in to continue.");
  return user;
}

export async function requireRole(request: NextRequest, ...roles: AppRole[]) {
  const user = await requireSession(request);
  if (!roles.includes(user.role)) {
    throw new AuthError(403, "Your role does not have access to this action.");
  }
  return user;
}

export async function requirePermission(request: NextRequest, permission: Permission) {
  const user = await requireSession(request);
  if (!can(user.role as RoleCode, permission)) {
    throw new AuthError(403, "Your role does not have access to this action.");
  }
  return user;
}

/**
 * Field staff may only ever act on the vehicle their account is pinned to.
 * Admin and back office are free to look across vehicles.
 */
export function assertVehicleScope(user: StaffSessionUser, vehicleId: string | null | undefined) {
  if (user.role !== "DELIVERY" && user.role !== "MARKETING") return;
  if (!vehicleId) return;
  if (user.vehicleId !== vehicleId) {
    throw new AuthError(403, "You can only work on your own vehicle.");
  }
}

/** Narrows a list query to the caller's own vehicle when they are field staff. */
export function scopedVehicleId(user: StaffSessionUser, requested: string | null | undefined) {
  if (user.role === "DELIVERY" || user.role === "MARKETING") return user.vehicleId ?? undefined;
  return requested ?? undefined;
}
