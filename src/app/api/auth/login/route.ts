import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-response";
import { authenticate } from "@/lib/auth/accounts";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

function clientIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return request.headers.get("x-real-ip");
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };

    if (!body.username || !body.password) {
      return NextResponse.json(
        { message: "Enter your username and password." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const result = await authenticate(body.username, body.password);
    if (!result.ok) {
      return NextResponse.json(
        { message: result.message },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { token, expiresAt } = await createSession(result.account.id, {
      userAgent: request.headers.get("user-agent"),
      ipAddress: clientIp(request)
    });

    const response = NextResponse.json(
      {
        data: {
          username: result.account.username,
          displayName: result.account.displayName,
          role: result.account.role,
          vehicleId: result.account.vehicleId,
          mustChangePassword: result.account.mustChangePassword
        }
      },
      { headers: { "Cache-Control": "no-store" } }
    );

    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
