import { NextRequest, NextResponse } from "next/server";

function unauthorized() {
  return new NextResponse("Staging access required.", {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      "WWW-Authenticate": 'Basic realm="Chills ERP Staging", charset="UTF-8"'
    }
  });
}

export function middleware(request: NextRequest) {
  const expectedUsername = process.env.STAGING_BASIC_AUTH_USERNAME;
  const expectedPassword = process.env.STAGING_BASIC_AUTH_PASSWORD;

  if (!expectedUsername || !expectedPassword) return NextResponse.next();

  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Basic ")) return unauthorized();

  try {
    const decoded = atob(authorization.slice(6));
    const separator = decoded.indexOf(":");
    const username = separator >= 0 ? decoded.slice(0, separator) : "";
    const password = separator >= 0 ? decoded.slice(separator + 1) : "";
    if (username === expectedUsername && password === expectedPassword) {
      return NextResponse.next();
    }
  } catch {
    // Malformed authorization headers are handled as unauthorized.
  }

  return unauthorized();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/).*)"]
};
