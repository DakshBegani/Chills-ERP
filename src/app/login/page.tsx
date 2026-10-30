"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { copy } from "@/lib/content";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useActiveRole();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = login(username, password);
    if (!result.ok) {
      setMessage(result.message ?? "Login failed.");
      return;
    }
    const normalizedUsername = username.trim().toLowerCase();
    const operationalLogin = normalizedUsername.startsWith("delivery") || normalizedUsername.startsWith("marketing") || normalizedUsername.startsWith("backoffice");
    router.replace(operationalLogin ? "/orders" : "/");
  }

  return (
    <main className="login-page">
      <section className="login-brand-panel">
        <span className="login-logo-shell">
          <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
        </span>
        <p className="eyebrow">{copy.auth.loginEyebrow}</p>
        <h1>{copy.auth.loginTitle}</h1>
      </section>

      <form className="login-form-panel" onSubmit={submitLogin}>
        <p className="eyebrow">{copy.auth.loginAction}</p>
        <h2>{copy.auth.signIn}</h2>
        <div className="field">
          <label>{copy.auth.username}</label>
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder="Enter username" />
        </div>
        <div className="field">
          <label>{copy.auth.password}</label>
          <input value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter password" type="password" />
        </div>
        {message ? <div className="warning">{message}</div> : null}
        <button className="button primary glow" type="submit">{copy.auth.signIn}</button>
      </form>
    </main>
  );
}
