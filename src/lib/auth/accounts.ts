import type { AppRole, StaffAccount } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { revokeAllSessionsForAccount } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/guard";

const MAX_FAILED_LOGINS = 8;
const LOCKOUT_MS = 15 * 60 * 1000;

export type StaffAccountView = {
  id: string;
  username: string;
  displayName: string;
  role: AppRole;
  vehicleId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
};

/** Never includes the hash — callers are UI surfaces. */
export function toAccountView(account: StaffAccount): StaffAccountView {
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    vehicleId: account.vehicleId,
    isActive: account.isActive,
    mustChangePassword: account.mustChangePassword,
    lastLoginAt: account.lastLoginAt?.toISOString() ?? null,
    lockedUntil: account.lockedUntil && account.lockedUntil.getTime() > Date.now()
      ? account.lockedUntil.toISOString()
      : null,
    createdAt: account.createdAt.toISOString()
  };
}

export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

/**
 * Checks a username/password pair.
 *
 * Returns a single opaque failure message for every rejection reason so the
 * response cannot be used to enumerate valid usernames. A dummy hash
 * comparison runs when the account is missing to keep timing even.
 */
const DUMMY_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKcEe.6Wh7PrEgjJZ.1BnRyYOj5Vq5aPDUtJO";

export async function authenticate(usernameInput: string, passwordInput: string) {
  const username = normalizeUsername(usernameInput ?? "");
  const password = passwordInput ?? "";

  const account = await prisma.staffAccount.findUnique({ where: { username } });

  if (!account) {
    await verifyPassword(password, DUMMY_HASH);
    return { ok: false as const, message: "Invalid username or password." };
  }

  if (account.lockedUntil && account.lockedUntil.getTime() > Date.now()) {
    return { ok: false as const, message: "Too many failed attempts. Try again in a few minutes." };
  }

  const matches = account.isActive && (await verifyPassword(password, account.passwordHash));

  if (!matches) {
    const failedLoginCount = account.failedLoginCount + 1;
    await prisma.staffAccount.update({
      where: { id: account.id },
      data: {
        failedLoginCount,
        lockedUntil: failedLoginCount >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCKOUT_MS) : null
      }
    });
    return { ok: false as const, message: "Invalid username or password." };
  }

  await prisma.staffAccount.update({
    where: { id: account.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }
  });

  return { ok: true as const, account };
}

export async function listAccounts() {
  const accounts = await prisma.staffAccount.findMany({
    orderBy: [{ role: "asc" }, { username: "asc" }]
  });
  return accounts.map(toAccountView);
}

export type CreateAccountInput = {
  username: string;
  displayName: string;
  role: AppRole;
  vehicleId?: string | null;
  password: string;
};

function assertRoleVehicle(role: AppRole, vehicleId: string | null | undefined) {
  if ((role === "DELIVERY" || role === "MARKETING") && !vehicleId) {
    throw new AuthError(400, "Delivery and marketing accounts must be assigned a vehicle.");
  }
}

export async function createAccount(input: CreateAccountInput) {
  const username = normalizeUsername(input.username);
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new AuthError(400, "Username must be 3-32 characters using letters, numbers, dot, dash or underscore.");
  }
  const displayName = input.displayName?.trim();
  if (!displayName) throw new AuthError(400, "Display name is required.");

  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(400, problem);

  assertRoleVehicle(input.role, input.vehicleId);

  const existing = await prisma.staffAccount.findUnique({ where: { username } });
  if (existing) throw new AuthError(409, "That username is already taken.");

  const account = await prisma.staffAccount.create({
    data: {
      username,
      displayName,
      role: input.role,
      vehicleId: input.role === "DELIVERY" || input.role === "MARKETING" ? input.vehicleId! : null,
      passwordHash: await hashPassword(input.password),
      mustChangePassword: true
    }
  });

  return toAccountView(account);
}

export type UpdateAccountInput = {
  id: string;
  displayName?: string;
  role?: AppRole;
  vehicleId?: string | null;
  isActive?: boolean;
};

export async function updateAccount(input: UpdateAccountInput, actingAccountId: string) {
  const account = await prisma.staffAccount.findUnique({ where: { id: input.id } });
  if (!account) throw new AuthError(404, "Account not found.");

  const role = input.role ?? account.role;
  const vehicleId = input.vehicleId !== undefined ? input.vehicleId : account.vehicleId;
  assertRoleVehicle(role, vehicleId);

  if (input.isActive === false && account.id === actingAccountId) {
    throw new AuthError(400, "You cannot deactivate your own account.");
  }

  if (role !== "ADMIN" && account.role === "ADMIN") {
    await assertAnotherAdminExists(account.id);
  }
  if (input.isActive === false && account.role === "ADMIN") {
    await assertAnotherAdminExists(account.id);
  }

  const updated = await prisma.staffAccount.update({
    where: { id: account.id },
    data: {
      displayName: input.displayName?.trim() || account.displayName,
      role,
      vehicleId: role === "DELIVERY" || role === "MARKETING" ? vehicleId : null,
      isActive: input.isActive ?? account.isActive
    }
  });

  // A deactivated or demoted account must lose its live sessions immediately.
  if (updated.isActive === false || updated.role !== account.role) {
    await revokeAllSessionsForAccount(account.id);
  }

  return toAccountView(updated);
}

async function assertAnotherAdminExists(excludingId: string) {
  const remaining = await prisma.staffAccount.count({
    where: { role: "ADMIN", isActive: true, id: { not: excludingId } }
  });
  if (remaining === 0) throw new AuthError(400, "At least one active admin account must remain.");
}

/**
 * Admin-driven password reset. Stored credentials stay one-way hashed; the
 * plaintext is returned exactly once in this response so the admin can pass it
 * on, and is never persisted or readable again.
 */
export async function resetPassword(accountId: string, newPassword: string) {
  const problem = passwordProblem(newPassword);
  if (problem) throw new AuthError(400, problem);

  const account = await prisma.staffAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new AuthError(404, "Account not found.");

  await prisma.staffAccount.update({
    where: { id: account.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: true,
      failedLoginCount: 0,
      lockedUntil: null
    }
  });

  await revokeAllSessionsForAccount(account.id);

  return { username: account.username, password: newPassword };
}

/** Self-service change, used to clear `mustChangePassword`. */
export async function changeOwnPassword(accountId: string, currentPassword: string, newPassword: string) {
  const problem = passwordProblem(newPassword);
  if (problem) throw new AuthError(400, problem);

  const account = await prisma.staffAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new AuthError(404, "Account not found.");

  if (!(await verifyPassword(currentPassword ?? "", account.passwordHash))) {
    throw new AuthError(400, "Current password is incorrect.");
  }

  await prisma.staffAccount.update({
    where: { id: account.id },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false }
  });
}

export async function deleteAccount(accountId: string, actingAccountId: string) {
  if (accountId === actingAccountId) throw new AuthError(400, "You cannot delete your own account.");
  const account = await prisma.staffAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new AuthError(404, "Account not found.");
  if (account.role === "ADMIN") await assertAnotherAdminExists(account.id);
  await prisma.staffAccount.delete({ where: { id: account.id } });
}
