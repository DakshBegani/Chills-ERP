"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Plus, ShieldCheck, UserX } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { useConfirm } from "@/components/Confirmation";
import { roleLabels, type RoleCode } from "@/lib/access-control";

type Account = {
  id: string;
  username: string;
  displayName: string;
  role: RoleCode;
  vehicleId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
};

const ROLES: RoleCode[] = ["ADMIN", "BACK_OFFICE", "DELIVERY", "MARKETING"];

function formatLastLogin(value: string | null) {
  if (!value) return "Never signed in";
  const date = new Date(value);
  return `Last sign-in ${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

export function StaffAccountsWorkspace() {
  const { role, deliveryVehicles } = useActiveRole();
  const confirm = useConfirm();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [suggested, setSuggested] = useState("");
  /** Shown once after a reset or a create so the admin can pass the password on. */
  const [revealed, setRevealed] = useState<{ username: string; password: string } | null>(null);

  const [draft, setDraft] = useState({ username: "", displayName: "", role: "MARKETING" as RoleCode, vehicleId: "" });

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/admin/users", { credentials: "same-origin", cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        data?: { accounts: Account[]; suggestedPassword: string };
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? "Could not load accounts.");
      setAccounts(payload.data?.accounts ?? []);
      setSuggested(payload.data?.suggestedPassword ?? "");
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load accounts.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (role === "ADMIN") void load();
  }, [load, role]);

  if (role !== "ADMIN") {
    return <div className="panel">Only the admin can manage staff accounts.</div>;
  }

  async function send(body: Record<string, unknown>, method: "POST" | "PATCH" = "PATCH") {
    const response = await fetch("/api/admin/users", {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { account?: Account; reset?: { username: string; password: string } };
      message?: string;
    };
    if (!response.ok) throw new Error(payload.message ?? "Could not save.");
    return payload.data;
  }

  async function resetPassword(account: Account) {
    setBusyId(account.id);
    setError("");
    try {
      const data = await send({ id: account.id, action: "reset-password" });
      if (data?.reset) setRevealed(data.reset);
      await load();
      confirm("Password reset", `${account.displayName} must sign in again`);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Could not reset the password.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleActive(account: Account) {
    setBusyId(account.id);
    setError("");
    try {
      await send({ id: account.id, isActive: !account.isActive });
      await load();
      confirm(account.isActive ? "Account disabled" : "Account enabled");
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Could not update the account.");
    } finally {
      setBusyId(null);
    }
  }

  async function createAccount() {
    setBusyId("new");
    setError("");
    try {
      const password = suggested;
      await send(
        {
          username: draft.username,
          displayName: draft.displayName,
          role: draft.role,
          vehicleId: draft.vehicleId || null,
          password
        },
        "POST"
      );
      setRevealed({ username: draft.username.trim().toLowerCase(), password });
      setDraft({ username: "", displayName: "", role: "MARKETING", vehicleId: "" });
      setIsAdding(false);
      await load();
      confirm("Account created");
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create the account.");
    } finally {
      setBusyId(null);
    }
  }

  const needsVehicle = draft.role === "DELIVERY" || draft.role === "MARKETING";

  return (
    <section className="panel staff-accounts">
      <div className="section-toolbar">
        <h2>Staff accounts</h2>
        <button className="button secondary" type="button" onClick={() => setIsAdding((open) => !open)}>
          <Plus size={16} aria-hidden="true" /> {isAdding ? "Cancel" : "Add person"}
        </button>
      </div>

      <p className="muted staff-accounts-note">
        Passwords are stored one-way encrypted, so nobody — not even you — can read an existing one.
        To give someone access, reset their password here and pass on the value shown.
      </p>

      {error ? <div className="warning">{error}</div> : null}

      {revealed ? (
        <div className="staff-reveal" role="status">
          <div>
            <small>New password for <strong>{revealed.username}</strong> — shown once, write it down now</small>
            <code>{revealed.password}</code>
          </div>
          <button className="button secondary" type="button" onClick={() => setRevealed(null)}>Done</button>
        </div>
      ) : null}

      {isAdding ? (
        <div className="staff-add-form form-grid">
          <div className="field">
            <label>Username</label>
            <input
              value={draft.username}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="marketing005"
              onChange={(event) => setDraft({ ...draft, username: event.target.value })}
            />
          </div>
          <div className="field">
            <label>Display name</label>
            <input
              value={draft.displayName}
              placeholder="Marketing 5"
              onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
            />
          </div>
          <div className="field">
            <label>Role</label>
            <select value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as RoleCode, vehicleId: "" })}>
              {ROLES.map((value) => (
                <option key={value} value={value}>{roleLabels[value]}</option>
              ))}
            </select>
          </div>
          {needsVehicle ? (
            <div className="field">
              <label>Vehicle</label>
              <select value={draft.vehicleId} onChange={(event) => setDraft({ ...draft, vehicleId: event.target.value })}>
                <option value="">Choose a vehicle</option>
                {deliveryVehicles
                  .filter((vehicle) => (draft.role === "MARKETING" ? vehicle.kind === "MARKETING" : vehicle.kind !== "MARKETING"))
                  .map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>{vehicle.number}</option>
                  ))}
              </select>
            </div>
          ) : null}
          <div className="field span-2">
            <label>Starting password</label>
            <input value={suggested} onChange={(event) => setSuggested(event.target.value)} />
            <small className="muted">They will be asked to change this after signing in.</small>
          </div>
          <button
            className="button primary span-2"
            type="button"
            disabled={busyId === "new" || !draft.username || !draft.displayName || (needsVehicle && !draft.vehicleId)}
            onClick={() => void createAccount()}
          >
            {busyId === "new" ? "Creating…" : "Create account"}
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div className="staff-loading"><Loader2 size={18} className="spin" aria-hidden="true" /> Loading accounts…</div>
      ) : (
        <div className="staff-account-list">
          {accounts.map((account) => (
            <article className={`staff-account-card ${account.isActive ? "" : "is-inactive"}`} key={account.id}>
              <div className="staff-account-head">
                <div>
                  <strong>{account.displayName}</strong>
                  <small>{account.username} · {roleLabels[account.role]}{account.vehicleId ? ` · ${account.vehicleId}` : ""}</small>
                </div>
                <div className="staff-account-badges">
                  {account.isActive ? null : <span className="pill muted">Disabled</span>}
                  {account.lockedUntil ? <span className="pill warn">Locked</span> : null}
                  {account.mustChangePassword ? <span className="pill">Must change password</span> : null}
                </div>
              </div>
              <small className="muted">{formatLastLogin(account.lastLoginAt)}</small>
              <div className="staff-account-actions">
                <button className="button secondary" type="button" disabled={busyId === account.id} onClick={() => void resetPassword(account)}>
                  <KeyRound size={15} aria-hidden="true" /> Reset password
                </button>
                <button className="button secondary" type="button" disabled={busyId === account.id} onClick={() => void toggleActive(account)}>
                  {account.isActive ? <><UserX size={15} aria-hidden="true" /> Disable</> : <><ShieldCheck size={15} aria-hidden="true" /> Enable</>}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
