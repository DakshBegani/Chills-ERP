"use client";

import { useEffect, useRef } from "react";

/**
 * Reloads the page when the server has been redeployed.
 *
 * The Android app is a WebView pointed at this site, and staff leave it open
 * for days. A deploy regenerates every Server Action id, so a page loaded
 * before the deploy fails on its next form submit with "Failed to find Server
 * Action" — the user sees a generic failure and has no refresh button to reach
 * for. This checks the running build and reloads once it has moved on.
 *
 * Checks happen when the app comes back to the foreground rather than on a
 * timer: that is when a delivery hand is about to act, and it costs nothing
 * while the phone is in a pocket.
 */

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function VersionWatcher() {
  // Whichever build this JavaScript was compiled into.
  const loadedBuild = process.env.NEXT_PUBLIC_BUILD_ID;
  const lastCheck = useRef(0);
  const reloading = useRef(false);

  useEffect(() => {
    if (!loadedBuild) return;

    async function check() {
      if (reloading.current) return;
      // The foreground event can fire in bursts; one check a minute is plenty.
      if (Date.now() - lastCheck.current < 60_000) return;
      lastCheck.current = Date.now();

      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        if (!response.ok) return;
        const { buildId } = (await response.json()) as { buildId?: string };
        if (!buildId || buildId === "unknown" || buildId === loadedBuild) return;

        // Never interrupt someone mid-entry: a reload here would discard a
        // half-filled invoice. Wait until the next time they return to the app.
        const typing = document.activeElement?.tagName;
        if (typing === "INPUT" || typing === "TEXTAREA" || typing === "SELECT") return;

        reloading.current = true;
        window.location.reload();
      } catch {
        // Offline or the server is restarting mid-deploy. Try again later.
      }
    }

    function onVisible() {
      if (document.visibilityState === "visible") void check();
    }

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    // Capacitor raises this when the Android app returns to the foreground,
    // which does not always produce a visibilitychange in the WebView.
    document.addEventListener("resume", onVisible);

    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("resume", onVisible);
      window.clearInterval(timer);
    };
  }, [loadedBuild]);

  return null;
}
