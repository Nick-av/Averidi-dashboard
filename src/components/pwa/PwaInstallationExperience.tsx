"use client";

import { useEffect, useState } from "react";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};
type InstallPlatform = "chromium" | "safari-macos" | "safari-ios";

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: minimal-ui)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Offers the browser's native install prompt where available and concise,
 * platform-specific instructions for Safari's manual installation flow.
 * The installed app continues to use the same hosted Dashboard and services.
 */
export default function PwaInstallationExperience() {
  const [platform, setPlatform] = useState<InstallPlatform | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isStandalone()) {
      setInstalled(true);
      return;
    }

    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/i.test(ua)
      && !/(?:CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Edg)/i.test(ua);

    if (isIOS) setPlatform("safari-ios");
    else if (!isIOS && isSafari && /Macintosh/i.test(ua)) setPlatform("safari-macos");
    else if (!isIOS && /(?:Chrome|Chromium|Edg)/i.test(ua)) setPlatform("chromium");

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
      setPlatform("chromium");
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowInstructions(false);
    };
    const onDisplayModeChange = () => {
      if (isStandalone()) setInstalled(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    const displayMode = window.matchMedia("(display-mode: standalone)");
    displayMode.addEventListener?.("change", onDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      displayMode.removeEventListener?.("change", onDisplayModeChange);
    };
  }, []);

  async function installOrExplain() {
    if (!installPrompt) {
      setShowInstructions((visible) => !visible);
      return;
    }
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") setInstalled(true);
      else setDismissed(true);
    } catch {
      setShowInstructions(true);
    } finally {
      setInstalling(false);
    }
  }

  if (!platform || installed || dismissed) return null;

  const instructions = platform === "safari-ios"
    ? "On your iPhone or iPad, tap Share in Safari or another supported browser, then choose Add to Home Screen. Confirm Add to place Averidi on your Home Screen."
    : platform === "safari-macos"
      ? "In Safari on a supported macOS version, choose File, then Add to Dock. Averidi will open in its own window."
      : "Use the browser's Install Averidi Dashboard option from the address-bar install icon or the browser menu. In Microsoft Edge, look under Apps.";

  return (
    <aside
      aria-label="Install Averidi Dashboard"
      style={{
        position: "fixed",
        zIndex: 1000,
        right: "max(16px, env(safe-area-inset-right))",
        bottom: "max(16px, env(safe-area-inset-bottom))",
        width: "min(360px, calc(100vw - 32px))",
        padding: "16px",
        border: "1px solid var(--av-border, #ccd9e5)",
        borderRadius: "12px",
        background: "var(--av-surface, #fff)",
        color: "var(--av-ink, #172d45)",
        boxShadow: "0 8px 28px rgba(16,44,72,.16)",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
        <div>
          <strong style={{ display: "block", marginBottom: "4px" }}>Install Averidi Dashboard</strong>
          <span style={{ display: "block", color: "var(--av-muted, #526779)", fontSize: "13px", lineHeight: 1.45 }}>
            Add the hosted Dashboard to your device and launch it in its own app window.
          </span>
        </div>
        <button
          type="button"
          aria-label="Dismiss installation suggestion"
          onClick={() => setDismissed(true)}
          style={{ minHeight: "30px", padding: "2px 8px", flex: "0 0 auto" }}
        >
          ×
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginTop: "12px" }}>
        <button
          type="button"
          onClick={() => void installOrExplain()}
          disabled={installing}
          className="av-button-primary"
          style={{ minHeight: "40px", cursor: installing ? "wait" : "pointer" }}
        >
          {installing ? "Opening install…" : installPrompt ? "Install app" : "How to install"}
        </button>
        <button type="button" onClick={() => setDismissed(true)} style={{ minHeight: "40px" }}>
          Not now
        </button>
      </div>
      {showInstructions && (
        <p role="status" style={{ margin: "12px 0 0", color: "var(--av-muted, #526779)", fontSize: "13px", lineHeight: 1.5 }}>
          {instructions}
        </p>
      )}
      <p style={{ margin: "10px 0 0", color: "var(--av-muted, #526779)", fontSize: "12px" }}>
        An internet connection is required to use your Dashboard data and services.
      </p>
    </aside>
  );
}
