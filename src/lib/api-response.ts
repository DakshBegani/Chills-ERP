import { NextResponse } from "next/server";

type JsonInit = ResponseInit & {
  privateMaxAge?: number;
  staleWhileRevalidate?: number;
};

export function jsonData<T>(data: T, init: JsonInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");

  if (init.privateMaxAge != null) {
    headers.set("Cache-Control", `private, max-age=${init.privateMaxAge}, stale-while-revalidate=${init.staleWhileRevalidate ?? init.privateMaxAge}`);
  } else if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store");
  }

  headers.set("X-Content-Type-Options", "nosniff");
  return NextResponse.json({ data }, { ...init, headers });
}

/** Turns a thrown business-rule error into a JSON error the UI can show; anything else becomes a 500. */
export function jsonError(error: unknown) {
  const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 500;
  // In development the real reason is shown so problems (e.g. a missing migration) are obvious.
  const showDetail = status < 500 || process.env.NODE_ENV !== "production";
  const message = error instanceof Error && showDetail
    ? status < 500 ? error.message : `Server error: ${error.message.split("\n").filter(Boolean).slice(-1)[0] ?? error.message}`
    : "Something went wrong. Please try again.";
  if (status >= 500) console.error(error);
  return NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}
