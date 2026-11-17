"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import { copy } from "@/lib/content";
import { useLabels } from "@/lib/use-labels";

/** Where each role lands after signing in. */
const HOME_FOR_ROLE: Record<string, string> = {
  ADMIN: "/",
  BACK_OFFICE: "/orders",
  DELIVERY: "/orders",
  MARKETING: "/orders"
};

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useActiveRole();
  const labels = useLabels();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setIsSubmitting(true);
    setMessage("");
    try {
      const result = await login(username, password);
      if (!result.ok) {
        setMessage(result.message ?? "Login failed.");
        return;
      }
      // Only same-origin paths are honoured so `next` cannot bounce to another host.
      const requested = searchParams.get("next");
      const safeNext = requested && requested.startsWith("/") && !requested.startsWith("//") ? requested : null;
      router.replace(safeNext ?? HOME_FOR_ROLE[result.role ?? ""] ?? "/");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-brand-mark">
        <span className="login-logo-shell">
          <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
        </span>
        <h1>{labels.signIn}</h1>
      </div>

      <form className="login-form-panel" onSubmit={submitLogin}>
        <div className="field">
          <label>{labels.username}</label>
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder={labels.enterUsername} autoCapitalize="none" spellCheck={false} disabled={isSubmitting} />
        </div>
        <div className="field">
          <label>{labels.password}</label>
          <div className="password-field">
            <input value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder={labels.enterPassword} type={showPassword ? "text" : "password"} disabled={isSubmitting} />
            <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? labels.hidePassword : labels.showPassword}>
              {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {message ? <div className="warning">{message}</div> : null}
        <button className="button primary glow" type="submit" disabled={isSubmitting}>
          {isSubmitting ? labels.signingIn : labels.signIn}
        </button>
      </form>
    </main>
  );
}
