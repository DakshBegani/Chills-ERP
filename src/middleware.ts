import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "chills_session";

/**
 * Cheap edge gate: unauthenticated navigations are bounced to /login so the app
 * shell never renders for a signed-out visitor.
 *
 * This only checks that a session cookie is *present*. It is deliberately not
 * the security boundary — the cookie holds an opaque token that means nothing
 * until a route handler or server component resolves it against the database
 * (see src/lib/auth/session.ts). Prisma cannot run in the edge runtime, so real
 * verification always happens server-side behind this.
 */
const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/api/auth/session",
  "/api/auth/logout",
  // Probed by the load balancer, which has no session.
  "/api/health",
  // Returns only the running build id. VersionWatcher polls it from the login
  // screen too, so an outdated app can discover it is outdated before anyone
  // signs in — behind the gate it would answer 401 and never trigger a reload.
  "/api/version"
];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPublic(pathname)) return NextResponse.next();

  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value);
  if (hasSession) return NextResponse.next();

  // API callers get a status they can act on; page loads get redirected.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { message: "Sign in to continue." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const loginUrl = new URL("/login", request.url);
  if (pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|downloads/|mobile-fallback/).*)"]
};
