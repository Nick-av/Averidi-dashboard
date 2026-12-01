"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

export default function DesktopLocalSetup() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/dashboard/app/api/auth/desktop-setup", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Local account setup is unavailable.");
        return response.json() as Promise<{ setupRequired: boolean }>;
      })
      .then(data => { if (active) setSetupRequired(data.setupRequired); })
      .catch(error => { if (active) { setSetupRequired(false); setMessage(error instanceof Error ? error.message : "Local account setup is unavailable."); } });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || setupRequired !== true) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/dashboard/app/api/auth/desktop-setup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });
      const result = await response.json() as { error?: string; redirect?: string; recoveryCode?: string };
      if (response.ok && result.redirect === "/dashboard/app/workspaces" && result.recoveryCode) {
        setPassword("");
        setRecoveryCode(result.recoveryCode);
        return;
      }
      const messages: Record<string, string> = {
        DESKTOP_ALREADY_INITIALIZED: "A local account has already been created on this computer. Sign in instead.",
        INVALID_INPUT: "Enter your name, a valid email address and a password of 12–128 characters.",
        INVALID_ORIGIN: "The local account request was rejected. Restart Averidi Dashboard and try again.",
        RATE_LIMITED: "Too many setup attempts. Wait 15 minutes before trying again."
      };
      setMessage(messages[result.error ?? ""] ?? "Local account setup is unavailable. Try again.");
      if (response.status === 409) setSetupRequired(false);
    } catch {
      setMessage("We could not connect to the local Dashboard service. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCode) return <main className="av-auth"><section className="av-card"><h1>Save your recovery code</h1><p>Keep this code somewhere secure. It is shown only once and lets you reset your local password if you lose it.</p><pre style={{ overflowWrap: "anywhere", userSelect: "all" }}>{recoveryCode}</pre><button type="button" onClick={() => void navigator.clipboard.writeText(recoveryCode)}>Copy recovery code</button><button type="button" onClick={() => window.location.assign("/dashboard/app/workspaces")}>Continue to Averidi Dashboard</button></section></main>;

  return <main className="av-auth">
    <section className="av-card">
      <h1>Set up Averidi Dashboard on this computer</h1>
      <p>Create the first local account for this desktop installation. Your account, password hash, sessions and workspace data are stored in this computer’s protected local database.</p>
      <p>This is a separate local account, not a sign-in to your Averidi website account. No verification email is sent, so setup works offline.</p>
      {setupRequired === null ? <p role="status">Checking local account setup…</p> : null}
      {setupRequired === false ? <p role="status">This computer is already set up. <Link href="/login">Sign in to your local account</Link>.</p> : null}
      {setupRequired === true ? <form className="av-form" onSubmit={submit}>
        <label>Your name<input required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={event => setName(event.target.value)} disabled={busy} /></label>
        <label>Email address (local sign-in ID)<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} /></label>
        <label>Password (12–128 characters)<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} disabled={busy} /></label>
        <button type="submit" disabled={busy || name.trim().length < 2 || !email || password.length < 12}>{busy ? "Creating local account…" : "Create local account"}</button>
      </form> : null}
      {message ? <p role="alert">{message}</p> : null}
      <p><Link href="/login">Already have a local account? Sign in</Link></p>
    </section>
  </main>;
}
