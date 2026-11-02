"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";

/** Optional button on the confirmation, e.g. "Share invoice" after billing. */
export type ConfirmAction = { label: string; href?: string; onClick?: () => void };

type ConfirmationContextValue = {
  /** Shows the green "done" animation. It survives route changes, so call it right before router.push(). */
  confirm: (message: string, detail?: string, action?: ConfirmAction) => void;
};

const ConfirmationContext = createContext<ConfirmationContextValue>({ confirm: () => undefined });

export function useConfirm() {
  return useContext(ConfirmationContext).confirm;
}

/** Messages for links that carry ?success=<key> (kept for links opened from outside the app). */
export const successMessages: Record<string, string> = {
  "stock-updated": "Stock updated",
  "order-added": "Order placed",
  "order-sent": "Order sent to Back Office",
  "order-delivered": "Order delivered",
  "invoice-generated": "Invoice generated",
  "payment-recorded": "Payment recorded"
};

const VISIBLE_MS = 1700;
/** Stays a little longer when there is a button to tap. */
const VISIBLE_WITH_ACTION_MS = 4500;

export function ConfirmationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [current, setCurrent] = useState<{ id: number; message: string; detail?: string; action?: ConfirmAction } | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const confirm = useCallback((message: string, detail?: string, action?: ConfirmAction) => {
    window.clearTimeout(timerRef.current);
    setCurrent({ id: Date.now(), message, detail, action });
    try {
      navigator.vibrate?.(30);
    } catch {
      // Vibration is optional.
    }
    timerRef.current = window.setTimeout(() => setCurrent(null), action ? VISIBLE_WITH_ACTION_MS : VISIBLE_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  return (
    <ConfirmationContext.Provider value={{ confirm }}>
      {children}
      {current ? (
        <div
          key={current.id}
          className="success-confirmation-backdrop"
          role="status"
          aria-live="polite"
          onClick={() => setCurrent(null)}
        >
          <div className="success-confirmation-card">
            <svg className="success-check" viewBox="0 0 52 52" aria-hidden="true">
              <circle className="success-check-circle" cx="26" cy="26" r="24" />
              <path className="success-check-mark" d="M15 27.5l7.5 7.5L38 18.5" />
            </svg>
            <strong>{current.message}</strong>
            {current.detail ? <small>{current.detail}</small> : null}
            {current.action ? (
              <button
                type="button"
                className="button primary success-confirmation-action"
                onClick={(event) => {
                  event.stopPropagation();
                  const action = current.action!;
                  setCurrent(null);
                  if (action.onClick) action.onClick();
                  else if (action.href) router.push(action.href as Route);
                }}
              >
                {current.action.label}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </ConfirmationContext.Provider>
  );
}
