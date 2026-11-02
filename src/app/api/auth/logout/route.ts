import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-response";
import { revokeSessionByToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await revokeSessionByToken(request.cookies.get(SESSION_COOKIE)?.value);

    const response = NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
