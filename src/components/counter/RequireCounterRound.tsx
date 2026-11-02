"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useActiveRole } from "@/components/AppProviders";

/**
 * Keeps field staff on the counter workflow.
 *
 * The old entry points ("Add Order", "New Invoice") are still real routes —
 * Back Office uses them, and deep links and the mobile shell may hold them — but
 * for marketing and delivery an order only exists as the outcome of a counter
 * visit, so they are sent to pick the counter first.
 */
export function RequireCounterRound({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { role, session, isAuthLoaded } = useActiveRole();
  const isFieldProfile = role === "MARKETING" || role === "DELIVERY";

  useEffect(() => {
    if (!isAuthLoaded || !session) return;
    if (isFieldProfile) router.replace("/counter" as Route);
  }, [isAuthLoaded, isFieldProfile, router, session]);

  if (isFieldProfile) {
    return <div className="panel empty-state">Opening your counter round…</div>;
  }

  return <>{children}</>;
}
