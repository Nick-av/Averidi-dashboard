/*
 * Averidi Dashboard service worker.
 * This file is served at /dashboard/app/sw.js so its maximum browser scope
 * is the Dashboard application path, never the public website root.
 */
const CACHE_PREFIX = "averidi-dashboard-shell-";
// Increment this cache version whenever the worker asset policy changes.
const CACHE_NAME = "averidi-dashboard-shell-v2";
const APP_SCOPE = "/dashboard/app/";
const OFFLINE_URL = "/dashboard/app/offline.html";
const MAX_STATIC_ENTRIES = 100;
const STATIC_DESTINATIONS = new Set(["script", "style", "font", "image"]);
const STATIC_EXTENSIONS = /\.(?:js|mjs|css|woff2?|ttf|otf|svg|png|jpe?g|webp|avif)$/i;

self.addEventListener("message", (event) => {
  if (event.data?.type === "AVERIDI_SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const response = await fetch(OFFLINE_URL, {
      credentials: "omit",
      cache: "reload",
    });
    if (!response.ok || response.type === "opaque") {
      throw new Error("Unable to install the Dashboard offline fallback.");
    }
    const cache = await caches.open(CACHE_NAME);
    await cache.put(OFFLINE_URL, response);
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

function isDashboardNavigation(request, url) {
  return request.mode === "navigate"
    && url.origin === self.location.origin
    && (url.pathname === APP_SCOPE.slice(0, -1) || url.pathname.startsWith(APP_SCOPE));
}

function isAllowlistedStaticAsset(request, url) {
  return request.method === "GET"
    && STATIC_DESTINATIONS.has(request.destination)
    && url.origin === self.location.origin
    && url.pathname.startsWith(APP_SCOPE + "_next/static/")
    && STATIC_EXTENSIONS.test(url.pathname);
}

function isPublicImmutableResponse(response) {
  if (!response || response.status !== 200 || response.type === "opaque") return false;
  if (response.headers.has("set-cookie")) return false;
  const cacheControl = response.headers.get("cache-control") || "";
  if (!/\bpublic\b/i.test(cacheControl) || !/\bimmutable\b/i.test(cacheControl)) return false;
  if (/\b(?:private|no-store|no-cache)\b/i.test(cacheControl)) return false;
  if ((response.headers.get("vary") || "").trim() === "*") return false;
  const contentType = response.headers.get("content-type") || "";
  return /^(?:application\/(?:javascript|x-javascript)|text\/(?:javascript|css)|font\/|image\/)/i.test(contentType);
}

async function cacheStaticAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request.url);
  if (cached) return cached;

  // Public immutable chunks do not need the user's session cookie. Fetching
  // with credentials omitted prevents private request credentials entering
  // the cache path.
  const anonymousRequest = new Request(request, { credentials: "omit" });
  const response = await fetch(anonymousRequest);
  if (isPublicImmutableResponse(response)) {
    await cache.put(request.url, response.clone());
    const keys = await cache.keys();
    const assetKeys = keys.filter((key) => {
      const url = new URL(key.url);
      return url.pathname.startsWith(APP_SCOPE + "_next/static/");
    });
    if (assetKeys.length > MAX_STATIC_ENTRIES) {
      await Promise.all(assetKeys.slice(0, assetKeys.length - MAX_STATIC_ENTRIES)
        .map((key) => cache.delete(key)));
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // All APIs, authenticated/dynamic documents, customer data and mutations
  // remain network-only. No request is queued or replayed while offline.
  if (isDashboardNavigation(request, url)) {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        const cache = await caches.open(CACHE_NAME);
        const fallback = await cache.match(OFFLINE_URL);
        return fallback || new Response("Averidi Dashboard is unavailable offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    })());
    return;
  }

  if (!isAllowlistedStaticAsset(request, url)) return;

  event.respondWith((async () => {
    try {
      return await cacheStaticAsset(request);
    } catch {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request.url)) || new Response("Static resource unavailable.", {
        status: 504,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  })());
});
