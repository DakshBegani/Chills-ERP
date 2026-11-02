"use client";

import { FormEvent, useState } from "react";
import { useActiveRole } from "@/components/AppProviders";

/**
 * Blocks the app until a first-time or reset password is changed.
 *
 * Admin-issued passwords are known to whoever handed them over, so they are
 * only ever valid long enough for the employee to choose their own.
 */
export function ChangePasswordGate() {
  const { session, refreshSession } = useActiveRole();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session?.mustChangePassword) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    if (newPassword !== confirmPassword) {
      setMessage("The two new passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) {
        setMessage(payload.message ?? "Could not change the password.");
        return;
      }
      await refreshSession();
    } catch {
      setMessage("Could not reach the server. Check your connection.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="password-gate" role="dialog" aria-modal="true" aria-labelledby="password-gate-title">
      <form className="password-gate-panel" onSubmit={submit}>
        <h2 id="password-gate-title">Choose your password</h2>
        <p className="muted">
          You are signed in with a password the admin gave you. Pick your own to continue — at least
          8 characters, with a letter and a number.
        </p>

        <div className="field">
          <label>Current password</label>
          <input
            type="password"
            value={currentPassword}
            autoComplete="current-password"
            onChange={(event) => setCurrentPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </div>
        <div className="field">
          <label>New password</label>
          <input
            type="password"
            value={newPassword}
            autoComplete="new-password"
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </div>
        <div className="field">
          <label>Repeat new password</label>
          <input
            type="password"
            value={confirmPassword}
            autoComplete="new-password"
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={isSubmitting}
          />
        </div>

        {message ? <div className="warning">{message}</div> : null}

        <button className="button primary" type="submit" disabled={isSubmitting || !currentPassword || !newPassword}>
          {isSubmitting ? "Saving…" : "Save password"}
        </button>
      </form>
    </div>
  );
}
