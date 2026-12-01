"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type LicenseState = {
  status: string;
  installationId: string | null;
  license?: { licenseId: string; planCode: string; expiresAt: string | null; offlineUntil: string | null } | null;
};

export default function DesktopLicense() {
  const [state, setState] = useState<LicenseState | null>(null);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const response = await fetch("/dashboard/app/api/auth/desktop-license", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error("Unable to read local licence status.");
    setState(await response.json() as LicenseState);
  }
  useEffect(() => { void refresh().catch(error => setMessage(error.message)); }, []);

  async function activate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/dashboard/app/api/auth/desktop-license", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() })
      });
      const result = await response.json() as { error?: string; status?: string };
      if (!response.ok) throw new Error(result.error ?? "Licence activation failed.");
      setToken("");
      setMessage("Licence activated on this installation.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Licence activation failed.");
    } finally { setBusy(false); }
  }

  return <main className="av-auth"><section className="av-card">
    <h1>Desktop licence</h1>
    <p>Activate Averidi Dashboard on this computer. Once activated, the signed licence is verified locally and normal use does not require a permanent internet connection.</p>
    {state ? <>
      <p><strong>Status:</strong> {state.status}</p>
      {state.license ? <dl>
        <dt>Plan</dt><dd>{state.license.planCode}</dd>
        <dt>Licence expires</dt><dd>{state.license.expiresAt ?? "No expiry"}</dd>
        <dt>Offline validity until</dt><dd>{state.license.offlineUntil ?? "No check-in deadline"}</dd>
      </dl> : null}
      <label>Installation ID</label>
      <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all" }}>{state.installationId ?? "Unavailable"}</code>
      <button type="button" disabled={!state.installationId} onClick={() => void navigator.clipboard.writeText(state.installationId ?? "")}>Copy installation ID</button>
    </> : <p>Checking licence status…</p>}
    <form className="av-form" onSubmit={activate}>
      <label>Signed licence token<textarea required rows={5} value={token} onChange={event => setToken(event.target.value)} /></label>
      <button disabled={busy || !token.trim()}>{busy ? "Activating…" : "Activate licence"}</button>
    </form>
    {message ? <p role="status">{message}</p> : null}
    <p><Link href="/desktop-setup">Set up the first local account</Link></p>
    <p><Link href="/login">Sign in to an existing local account</Link></p>
  </section></main>;
}
