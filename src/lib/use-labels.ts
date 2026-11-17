"use client";

import { useActiveRole } from "@/components/AppProviders";

/**
 * The labels for the language this device is set to. Use in place of importing
 * a dictionary directly, so a label follows the toggle in Settings.
 */
export function useLabels() {
  return useActiveRole().labels;
}
