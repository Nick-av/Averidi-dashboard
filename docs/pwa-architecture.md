# PWA architecture — implementation-plan item 15

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Plan item:** 15 — Define PWA architecture  
**Decision:** The installable PWA is the existing hosted Averidi Dashboard, made installable and launched in a browser-managed application window. It continues to use the same hosted application, APIs, identity, database, storage, worker, billing and business logic.

## 1. Architecture decision

**Use one hosted application and one customer-data authority. Add a browser installation layer; do not create a second application backend.**

The PWA is not a second Next.js deployment, a separate frontend product, a client-side rewrite, a local database application or the offline desktop product.

The existing Next.js application remains responsible for rendering and server-side execution. The browser-installed PWA loads that application from the same HTTPS origin and application path as the hosted web version. It makes same-origin requests to the existing Dashboard API routes. Those routes continue to call the existing server services and enforce the existing authorization, validation, quotas, subscriptions and release gates.

The PWA must not create an alternative implementation of ingestion, data interpretation, KPI calculations, dashboard generation, editing, reporting, permissions or billing. There remains one implementation of each business rule.

## 2. Existing repository facts used for this decision

The architecture is based on the inspected `app-creation` source:

- `next.config.ts` already sets `basePath: "/dashboard/app"`.
- The hosted application uses the existing Next.js App Router and server API routes.
- `src/proxy.ts` applies release gating, cookie-backed same-origin mutation protection and shared request rate limiting.
- `src/server/auth-boundary.ts` accepts the Dashboard session cookie and verifies the session through the Dashboard session service. It does not accept a bearer-token fallback.
- `src/server/browser-session.ts` signs Dashboard sessions, persists them in the Dashboard database, enforces a 30-minute maximum age, checks revocation/expiry and supports atomic rotation.
- `src/server/session-cookie.ts` defines the `__Secure-averidi-dashboard` cookie as Secure, HttpOnly, SameSite=Lax and scoped to `/dashboard/app`.
- `src/lib/dashboard-authenticated-fetch.ts` already sends same-origin credentials, uses `cache: "no-store"`, refreshes expired sessions through the existing endpoint and avoids replaying unsafe mutations.
- `src/components/auth/DashboardSessionRenewal.tsx` already renews an active session while the page is visible.
- Workspace authorization, subscription entitlements, data storage and asynchronous processing are server-owned and backed by the existing Dashboard database and worker.
- `src/server/security-headers.ts` supplies the existing security headers. `next.config.ts` applies them to Dashboard routes and static responses.
- The inspected conventional PWA locations do not contain a manifest or service worker. `src/app/layout.tsx` currently exports the application title/robots metadata but no PWA manifest metadata or PWA-specific registration.
- The inspected `package.json` has no PWA/service-worker framework dependency. No additional dependency is justified by this architecture decision.
- `public/brand/averidi-logo.png` exists, but its presence alone does not establish that it is a correctly sized install icon or a complete icon set.

These findings are source inspection, not a claim that an installable PWA already exists or that any browser installation has been tested.

## 3. Application origin, routing and ownership

### Canonical location

The PWA must use the same HTTPS origin as the hosted Dashboard and the existing base path:

- Application root: `https://<configured-dashboard-origin>/dashboard/app/`
- Manifest location: within the Dashboard base path.
- Manifest `start_url`: `/dashboard/app/` (with any required launch query parameters only if separately justified).
- Manifest `scope`: `/dashboard/app/`.
- Service-worker script and registration scope: confined to `/dashboard/app/`.

The actual production origin remains the value supplied by the hosting configuration; this architecture does not introduce a new PWA subdomain. The PWA must not require cross-origin API calls.

The PWA must not register a service worker at the website root or claim control over pages outside `/dashboard/app/`. The Averidi website and its routing remain separately owned. The existing reverse proxy must preserve the base path and serve the manifest, worker script, icons and Next.js assets from the expected same-origin paths.

All generated manifest, worker and icon URLs must be checked against the real Next.js `basePath` output. Do not assume that a leading-slash asset URL is automatically prefixed correctly.

### One application, two launch modes

- Browser mode: user opens the hosted Dashboard in a normal browser tab.
- Installed mode: user launches the installed PWA, which opens the same hosted Dashboard URL in a browser-managed standalone window where supported.

Both modes must reach the same routes and use the same customer interface. No separate PWA route tree or duplicate UI is planned.

## 4. Backend and API relationship

The PWA uses the existing hosted services without introducing a PWA-specific backend:

| Concern | PWA architecture |
|---|---|
| UI and navigation | Existing Next.js App Router application |
| API | Existing same-origin `/dashboard/app/api/...` routes |
| Authentication | Existing Dashboard browser session and cookie |
| Session persistence/rotation | Existing PostgreSQL-backed session service and refresh endpoint |
| Workspace access | Existing server-side membership and role checks |
| Customer data | Existing dedicated Dashboard PostgreSQL database |
| Uploaded files and exports | Existing private Dashboard storage abstraction |
| Analysis/dashboard generation | Existing server-side services and hosted worker |
| Jobs and schedules | Existing durable queue and hosted worker |
| Billing/entitlements | Existing server-side subscription and entitlement services |
| Connectors | Existing hosted connector adapters and their existing release/credential gates |
| Release availability | Existing `OFF`, `BETA` and `GENERAL` release gate |

The PWA does not receive database credentials, storage credentials, provider secrets, signing secrets or direct database access.

The PWA must not bypass server-side authorization by trusting cached UI state, a client-supplied workspace ID, an offline role claim or a locally stored entitlement. The server remains authoritative for every protected operation.

## 5. Authentication and session behaviour

The installed PWA is a same-origin browser client, not a separate identity system.

1. Registration, email verification, password login and password reset continue through the existing Dashboard pages and API routes.
2. The browser receives the existing Dashboard session cookie. It remains HttpOnly; client JavaScript and the service worker must not read, copy, persist or expose its value.
3. The existing server verifies the signed token and its persisted session record on protected requests.
4. The existing session refresh and rotation mechanism remains authoritative. The existing authenticated-fetch helper and session-renewal component are reused.
5. Logout and logout-all continue to revoke server-side sessions. The service worker must not intercept, cache or delay these operations.
6. When a session expires while offline, the PWA must not claim that the user is still authenticated or permit protected actions using stale client state. After connectivity returns, the existing server decides whether the session remains valid.
7. The PWA must not store credentials, session tokens, refresh tokens, provider secrets or authentication responses in Cache Storage, IndexedDB, localStorage or sessionStorage.

No new authentication mechanism, offline identity cache or offline licence is introduced by the PWA.

## 6. Network and caching architecture

The PWA remains online-dependent for customer data and business operations. Caching is a performance and launch aid for explicitly safe static resources, not an offline data layer.

### Allowed cache scope

The future service worker may cache only explicitly allowlisted, non-sensitive, same-origin resources, such as:

- Versioned, content-hashed Next.js static assets that are safe to reuse.
- Explicitly approved public icons and install metadata.
- A generic, non-personalized offline fallback page.
- Other static resources only after their content, response headers and cache lifetime are reviewed.

Static asset caching must be versioned and bounded. Cache names must identify the application/release version. Old cache cleanup and update compatibility are defined in item 19.

### Network-only resources

Do not put these resources or responses into a generic service-worker cache:

- Authenticated HTML, React Server Component (RSC) payloads or personalized navigation responses.
- Any `/dashboard/app/api/**` response, including account, workspace, billing, upload, dashboard, report, job and connector data.
- Login, registration, verification, password-reset, refresh, logout or session endpoints.
- Customer uploads, source data, dashboard results, exports, generated reports or private files.
- Payment-provider checkout/portal responses and webhook traffic.
- Any response containing private workspace, account, billing or other customer-specific data.
- Requests or responses carrying credentials, cookies, authorization data or other private state.

Do not cache a response merely because it returned HTTP 200. Do not cache an API response unless a later separately reviewed design proves it is public, non-sensitive and safe; this architecture defaults to no API caching.

### Request behaviour

- Protected pages and dynamic navigation require a live network connection and the hosted server.
- API requests use the existing same-origin authenticated transport and its `no-store` behaviour.
- Uploads, dashboard generation, edits, billing, reports, connector operations and other mutations require connectivity.
- Do not queue offline mutations for automatic replay. In particular, never replay a payment, upload, delete, invitation, workspace mutation or dashboard-generation request after reconnection.
- Do not add automatic retries for non-idempotent requests. Preserve the existing authenticated-fetch rule that only approved safe requests may be replayed after session refresh.
- On loss of connectivity, show a clear offline/unavailable state. A generic offline fallback may explain that the hosted service is unavailable and that customer data and operations require a connection.
- Do not render stale cached customer data as though it were current, and do not report a save/upload/generation/payment as successful unless the server confirms it.

The future service worker must use an explicit route/resource allowlist and a deny-by-default policy for dynamic and API requests. It must not use a broad cache-all or cache-first strategy for navigations.

## 7. Service-worker and Next.js integration boundary

The PWA integration must be additive and narrowly scoped.

- Keep the existing Next.js `basePath` unchanged.
- Keep the existing App Router, layouts, page routes and API handlers as the application.
- Add manifest metadata and PWA registration in the later plan items; do not introduce a second app root.
- Serve the worker from a same-origin path whose browser scope is no broader than `/dashboard/app/`.
- The worker must not intercept or rewrite requests outside its scope.
- The worker must not modify authentication headers, cookie handling, CSRF/origin checks, API payloads or business operations.
- Preserve the existing security headers and ensure worker script/manifest responses have correct content types and cache policies.
- Do not weaken CSP, HSTS, frame protections, same-origin controls or proxy security to make installation work.
- Do not cache the worker script indefinitely; the browser must be able to discover updates.
- Do not introduce a PWA package until a concrete implementation need is established and the dependency's maintenance, build compatibility, caching defaults and security behaviour are reviewed.

If a future implementation requires changing an existing application file (for example `src/app/layout.tsx`, `next.config.ts`, authentication transport, proxy, security headers or release scripts), first submit the exact path, reason, dependency, minimum edit, impact, preservation strategy and regression tests for explicit approval. This document grants no permission to make those edits.

## 8. PWA capabilities and explicit non-capabilities

### Intended capabilities

- Install the hosted Dashboard from supported browsers.
- Launch it in a browser-managed standalone window where supported.
- Reuse the existing hosted interface and customer workflows.
- Reuse the existing hosted authentication and API.
- Load explicitly cached static resources where available.
- Display a truthful offline/unavailable message when the hosted service cannot be reached.
- Receive controlled application updates from the hosted origin.

### Not included

- Full offline login or offline identity verification.
- Local customer database or local authoritative customer files.
- Offline dashboard generation, KPI calculation, editing, uploads or report generation.
- Offline background jobs or synchronization queue.
- Automatic replay of operations after reconnection.
- A separate PWA backend, database, storage bucket or subscription system.
- Desktop installers or local desktop runtime.
- A promise that every browser supports identical installation behaviour.

These are important distinctions: the PWA remains connected to Averidi's hosted services. Local database, storage and processing belong to the separate offline desktop project.

## 9. Responsibilities of the following PWA plan items

This architecture establishes the boundaries; subsequent items implement and verify them incrementally.

| Plan item | Responsibility |
|---|---|
| 16 — Implement PWA manifest | Add the web app manifest, names, icons, theme/background, display mode, start URL and scope. Verify every URL respects `/dashboard/app`. |
| 17 — Implement service worker | Add the scoped worker, static-resource allowlist, generic offline fallback and deny-by-default handling for authenticated/dynamic/API traffic. |
| 18 — Implement installation experience | Provide supported browser installation and standalone launch behaviour without duplicating application routes. |
| 19 — Implement update management | Version caches and worker assets, detect updates, coordinate activation/refresh and recover safely from stale/incompatible caches. |
| 20 — Verify authentication and sessions | Verify same-origin cookie scope, login, refresh, expiry, logout, revocation and installed-window behaviour. |
| 21 — Implement connectivity and error handling | Verify offline indication, server outage, interrupted requests and safe recovery without implying offline processing. |
| 22 — PWA acceptance testing | Test installation, launch, navigation, uploads, dashboard generation, editing, billing, updates and supported browsers. |

The hosted staging and acceptance work from item 14 has been explicitly deferred until after coding, as agreed. That deferral changes when hosted acceptance is executed; it does not change this PWA architecture or authorize a production deployment.

## 10. Architecture verification and acceptance criteria

Item 15 is complete when the following architectural decisions are documented and used as constraints for subsequent PWA work:

- [x] PWA reuses the existing hosted Next.js application and API.
- [x] One backend, database, storage authority, worker and business-rule implementation are retained.
- [x] Canonical origin and `/dashboard/app` base-path boundary are defined.
- [x] Authentication and session reuse are defined using the existing HttpOnly cookie and server-side session verification.
- [x] Server-side workspace authorization, release gates and entitlements remain authoritative.
- [x] Static-resource-only caching boundary and no-private-data caching rule are explicit.
- [x] Offline behaviour is limited to safe static resources and a truthful unavailable fallback.
- [x] No offline mutations, local customer database or duplicate processing path is introduced.
- [x] Service-worker scope and future implementation boundaries are defined.
- [x] Later PWA items have clear responsibilities.
- [x] Existing application-file changes remain subject to separate explicit approval.

## 11. Change and verification record

This is an architecture decision/documentation change only.

- No application source file changed.
- No route, layout, API, authentication, cookie, proxy, security-header or business-logic behaviour changed.
- No database schema, migration, dependency or lockfile changed.
- No PWA manifest or service worker was added; those belong to items 16 and 17.
- No production or staging resource was created or changed.
- No build, automated test, browser installation or hosted acceptance test was run for this documentation-only item.

**Completion status:** Item 15 architecture defined. Implementation begins in the following numbered items, subject to the existing approval and change-control rules.
