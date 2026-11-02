import { NextRequest } from "next/server";
import type { AppRole } from "@prisma/client";
import { jsonData, jsonError } from "@/lib/api-response";
import {
  createAccount,
  deleteAccount,
  listAccounts,
  resetPassword,
  updateAccount
} from "@/lib/auth/accounts";
import { AuthError, requireRole } from "@/lib/auth/guard";
import { suggestPassword } from "@/lib/auth/password";

export const dynamic = "force-dynamic";

const ROLES: AppRole[] = ["ADMIN", "BACK_OFFICE", "DELIVERY", "MARKETING"];

function parseRole(value: unknown): AppRole {
  if (typeof value === "string" && (ROLES as string[]).includes(value)) return value as AppRole;
  throw new AuthError(400, "Choose a valid role.");
}

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN");
    return jsonData({ accounts: await listAccounts(), suggestedPassword: suggestPassword() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, "ADMIN");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const account = await createAccount({
      username: String(body.username ?? ""),
      displayName: String(body.displayName ?? ""),
      role: parseRole(body.role),
      vehicleId: typeof body.vehicleId === "string" && body.vehicleId ? body.vehicleId : null,
      password: String(body.password ?? "")
    });

    return jsonData({ account });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireRole(request, "ADMIN");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const id = typeof body.id === "string" ? body.id : "";
    if (!id) throw new AuthError(400, "Account id is required.");

    // A password reset is its own action and returns the new value once.
    if (body.action === "reset-password") {
      const password = typeof body.password === "string" && body.password
        ? body.password
        : suggestPassword();
      const result = await resetPassword(id, password);
      return jsonData({ reset: result });
    }

    const account = await updateAccount(
      {
        id,
        displayName: typeof body.displayName === "string" ? body.displayName : undefined,
        role: body.role === undefined ? undefined : parseRole(body.role),
        vehicleId: body.vehicleId === undefined
          ? undefined
          : typeof body.vehicleId === "string" && body.vehicleId
            ? body.vehicleId
            : null,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined
      },
      admin.accountId
    );

    return jsonData({ account });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const admin = await requireRole(request, "ADMIN");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) throw new AuthError(400, "Account id is required.");
    await deleteAccount(id, admin.accountId);
    return jsonData({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
