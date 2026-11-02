import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import type { AppRole, StaffAccount } from "@prisma/client";
import { prisma } from "@/lib/db";

export const SESSION_COOKIE = "chills_session";

/** Field staff stay signed in for a working fortnight; the owner's browser the same. */
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** `lastSeenAt` is only rewritten once an hour so reads stay cheap. */
const LAST_SEEN_THROTTLE_MS = 60 * 60 * 1000;

export type StaffSessionUser = {
  accountId: string;
  username: string;
  displayName: string;
  role: AppRole;
  vehicleId: string | null;
  mustChangePassword: boolean;
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function constantTimeEquals(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function toSessionUser(account: StaffAccount): StaffSessionUser {
  return {
    accountId: account.id,
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    vehicleId: account.vehicleId,
    mustChangePassword: account.mustChangePassword
  };
}

export async function createSession(
  accountId: string,
  context: { userAgent?: string | null; ipAddress?: string | null } = {}
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.staffSession.create({
    data: {
      tokenHash: hashToken(token),
      accountId,
      expiresAt,
      userAgent: context.userAgent?.slice(0, 255) ?? null,
      ipAddress: context.ipAddress?.slice(0, 64) ?? null
    }
  });

  return { token, expiresAt };
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt
  };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { ...sessionCookieOptions(new Date(0)), expires: new Date(0) });
}

/**
 * Resolves the signed-in staff member from the session cookie.
 *
 * The cookie holds an opaque random token and nothing else — role and identity
 * always come from the database row, so a tampered cookie cannot grant a role.
 */
async function resolveToken(token: string | undefined): Promise<StaffSessionUser | null> {
  if (!token) return null;

  const session = await prisma.staffSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { account: true }
  });

  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  if (!session.account.isActive) return null;

  if (Date.now() - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    await prisma.staffSession
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }

  return toSessionUser(session.account);
}

/** For server components and server actions. */
export async function getSessionUser() {
  const jar = await cookies();
  return resolveToken(jar.get(SESSION_COOKIE)?.value);
}

/** For route handlers, which already hold the request. */
export function getSessionUserFromRequest(request: NextRequest) {
  return resolveToken(request.cookies.get(SESSION_COOKIE)?.value);
}

export async function revokeSessionByToken(token: string | undefined) {
  if (!token) return;
  await prisma.staffSession
    .updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } })
    .catch(() => undefined);
}

export async function revokeAllSessionsForAccount(accountId: string) {
  await prisma.staffSession.updateMany({
    where: { accountId, revokedAt: null },
    data: { revokedAt: new Date() }
  });
}

// Session housekeeping is a scheduled job, not request work — see
// scripts/purge-sessions.ts (`npm run auth:purge-sessions`). Stale rows are
// harmless for correctness because lookups are always by token hash.
