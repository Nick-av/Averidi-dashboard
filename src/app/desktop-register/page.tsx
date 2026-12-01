"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

export default function DesktopRegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invitationToken, setInvitationToken] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [created, setCreated] = useState(false);
  const [accountExists, setAccountExists] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token") ?? "";
    setInvitationToken(token);
    setEmail(params.get("email") ?? "");
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      fetch("/dashboard/app/api/auth/me", { credentials: "same-origin", cache: "no-store" })
        .then(response => {
          if (response.ok) window.location.replace("/dashboard/app/invitations/accept?token=" + encodeURIComponent(token));
        })
        .catch(() => undefined);
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/dashboard/app/api/auth/desktop-register", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, invitationToken })
      });
      const result = await response.json() as { error?: string; redirect?: string; recoveryCode?: string };
      if (response.ok && result.redirect && result.recoveryCode) {
        setPassword("");
        setRecoveryCode(result.recoveryCode);
        setCreated(true);
        return;
      }
      const messages: Record<string, string> = {
        INVALID_INPUT: "Enter your name, invitation email, a password of 12–128 characters and a valid invitation link.",
        INVALID_INVITATION: "This invitation is invalid, expired, revoked or has already been used. Ask the workspace administrator for a new invitation.",
        ACCOUNT_EXISTS: "An account already exists for this email. Sign in, then open the invitation link again.",
        RATE_LIMITED: "Too many attempts. Wait 15 minutes before trying again."
      };
      setAccountExists(result.error === "ACCOUNT_EXISTS");
      setMessage(messages[result.error ?? ""] ?? "Local account registration is unavailable. Try again.");
    } catch {
      setMessage("The local Dashboard service could not be reached. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (created) return <main className="av-auth"><section className="av-card">
    <h1>Save your account recovery code</h1>
    <p>Your local account has been created and the workspace invitation accepted. Save this recovery code somewhere secure. It is shown only once and can be used to reset your password if you lose it.</p>
    <pre style={{ overflowWrap: "anywhere", userSelect: "all" }}>{recoveryCode}</pre>
    <button type="button" onClick={() => void navigator.clipboard.writeText(recoveryCode)}>Copy recovery code</button>
    <button type="button" onClick={() => window.location.assign("/dashboard/app/workspaces")}>Continue to Averidi Dashboard</button>
  </section></main>;

  return <main className="av-auth"><section className="av-card">
    <h1>Create your local Averidi account</h1>
    <p>Use the email address the workspace administrator invited. The invitation securely assigns your workspace role.</p>
    <form className="av-form" onSubmit={submit}>
      <label>Name<input required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={event => setName(event.target.value)} disabled={busy} /></label>
      <label>Invitation email<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} disabled={busy} /></label>
      <label>Password (12–128 characters)<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} disabled={busy} /></label>
      <label>Workspace invitation token<input required value={invitationToken} onChange={event => setInvitationToken(event.target.value.trim())} disabled={busy} /></label>
      <button type="submit" disabled={busy}>{busy ? "Creating account…" : "Create account and join workspace"}</button>
    </form>
    {message ? <p role="alert">{message}</p> : null}
    {accountExists ? <p><Link href={"/login?next=" + encodeURIComponent("/dashboard/app/invitations/accept?token=" + invitationToken)}>Sign in and accept this invitation</Link></p> : null}
    <p><Link href="/login">Already have an account? Sign in</Link></p>
  </section></main>;
}
