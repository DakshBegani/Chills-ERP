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
