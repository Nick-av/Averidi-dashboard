"use client";

import { useEffect } from "react";

/**
 * Registers the Dashboard-only worker in production. Development deliberately
 * avoids a persistent worker so local changes are not hidden by stale caches.
 */
export default function PwaServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    let active = true;
    void navigator.serviceWorker
      .register("/dashboard/app/sw.js", {
        scope: "/dashboard/app/",
        updateViaCache: "none",
      })
      .catch(() => {
        // The hosted app remains fully usable without service-worker support.
      });

    return () => {
      active = false;
      void active;
    };
  }, []);

  return null;
}
