"use client";

import { useEffect, useRef, useState } from "react";

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the Dashboard-only worker and offers controlled activation of
 * waiting versions. A new worker is never activated until the user requests it.
 */
export default function PwaServiceWorkerRegistration() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateActivated, setUpdateActivated] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const reloadAfterControllerChange = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let disposed = false;
    let updateCheckTimer: number | undefined;
    let hadController = Boolean(navigator.serviceWorker.controller);

    const showWaitingUpdate = () => {
      if (!disposed && registrationRef.current?.waiting && navigator.serviceWorker.controller) {
        setUpdateAvailable(true);
      }
    };

    const checkForUpdate = async () => {
      const registration = registrationRef.current;
      if (disposed || !registration || !navigator.onLine) return;
      try {
        await registration.update();
        showWaitingUpdate();
      } catch {
        // Failed update checks do not affect the currently running app.
      }
    };

    const onControllerChange = () => {
      if (reloadAfterControllerChange.current) {
        reloadAfterControllerChange.current = false;
        window.location.reload();
        return;
      }
      if (hadController) {
        setUpdateActivated(true);
        setUpdateAvailable(true);
        setUpdateDismissed(false);
      }
      hadController = true;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkForUpdate();
    };
    const onOnline = () => void checkForUpdate();

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    void navigator.serviceWorker
      .register("/dashboard/app/sw.js", {
        scope: "/dashboard/app/",
        updateViaCache: "none",
      })
      .then((registration) => {
        if (disposed) return;
        registrationRef.current = registration;
        showWaitingUpdate();

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed") {
              setUpdateDismissed(false);
              showWaitingUpdate();
            }
          });
        });

        updateCheckTimer = window.setInterval(() => void checkForUpdate(), UPDATE_CHECK_INTERVAL_MS);
        void checkForUpdate();
      })
      .catch(() => {
        // The hosted app remains usable if service-worker support is unavailable.
      });

    return () => {
      disposed = true;
      if (updateCheckTimer !== undefined) window.clearInterval(updateCheckTimer);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  function applyUpdate() {
    if (!window.confirm("Update and reload Averidi Dashboard now? Save any work in progress first.")) return;
    if (updateActivated) {
      window.location.reload();
      return;
    }
    const waiting = registrationRef.current?.waiting;
    if (!waiting) {
      setUpdateAvailable(false);
      return;
    }
    setApplyingUpdate(true);
    reloadAfterControllerChange.current = true;
    waiting.postMessage({ type: "AVERIDI_SKIP_WAITING" });
  }

  if (!updateAvailable || updateDismissed) return null;

  return (
    <aside
      aria-label="Dashboard update available"
      role="status"
      style={{
        position: "fixed",
        zIndex: 1001,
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
      <strong style={{ display: "block", marginBottom: "4px" }}>Averidi Dashboard update available</strong>
      <p style={{ margin: 0, color: "var(--av-muted, #526779)", fontSize: "13px", lineHeight: 1.45 }}>
        {updateActivated
          ? "A newer version is active. Reload this tab to use it."
          : "A newer version is ready. Save work in progress, then update when convenient."}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "12px" }}>
        <button
          type="button"
          className="av-button-primary"
          onClick={applyUpdate}
          disabled={applyingUpdate}
          style={{ minHeight: "40px", cursor: applyingUpdate ? "wait" : "pointer" }}
        >
          {applyingUpdate ? "Updating…" : updateActivated ? "Reload now" : "Update now"}
        </button>
        <button
          type="button"
          onClick={() => setUpdateDismissed(true)}
          disabled={applyingUpdate}
          style={{ minHeight: "40px" }}
        >
          Later
        </button>
      </div>
    </aside>
  );
}
