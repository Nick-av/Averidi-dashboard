# Averidi Dashboard application integration handoff

## Source of truth

- Repository: `Nick-av/Averidi-dashboard`
- Consolidation branch: `dashboard_apps`
- Do not merge this work into this repository's `main`.
- The destination is a separate Averidi Git repository and must be identified before integration.
- Keep this repository and its commit history as the application source until the destination integration is reviewed and accepted.

## Applications to transfer

### Hosted application and installable PWA

The hosted Dashboard is the web application. The PWA is its installable browser delivery mode, not a separate backend or independently hosted copy.

Key boundaries:
- Next.js application route base path: `/dashboard/app`.
- PWA manifest: `src/app/manifest.ts`.
- Service worker: `public/dashboard/app/sw.js`.
- Service-worker registration/update experience: `src/components/pwa/PwaServiceWorkerRegistration.tsx`.
- Installation experience: `src/components/pwa/PwaInstallationExperience.tsx`.
- The service worker is scoped to the Dashboard route. APIs, authenticated documents, customer data and mutations remain network-only.
- PWA updates are delivered by the hosted application deployment and the existing user-controlled service-worker update/reload experience.

The website repository must add an approved route/proxy integration for the Dashboard path without widening the service-worker scope or allowing the worker to control the public website. The route, manifest and worker-scope invariant is guarded by `npm run test:app-integration-boundary`.

### Offline desktop application

The Electron application packages the existing Dashboard runtime for local execution. It has its own local runtime, embedded PostgreSQL, storage, backup, licence and updater components.

Preserve these directories and their relationships:
- `desktop/app`
- `desktop/runtime`
- `desktop/storage`
- `desktop/database`
- `desktop/backup`
- `desktop/licensing`

The desktop app must keep customer data on the customer's device. Application updates replace application binaries and must preserve local database files, uploaded data, settings and licence state.

## Authentication and website integration boundary

The current Dashboard's login, registration, identity/session and workspace-role authorization modules are the source of truth for Dashboard access. The destination website integration should route customers into these existing Dashboard flows rather than building a second Dashboard account and role system.

Do not assume the website's user database or session cookie is already shared with the Dashboard. If website identity is to be federated, implement a narrow, signed server-to-server identity exchange in the destination repository, map the verified identity to the existing Dashboard account, and continue to enforce the existing workspace membership and role checks on every Dashboard request. Do not trust client-supplied workspace roles or copy website session cookies into the Dashboard. Do not weaken the current authentication boundary or modify dashboard processing logic as part of route integration.

## Engine protection

The dashboard calculation, interpretation, metric, ingestion and generation engine is outside the scope of app packaging and website integration. Preserve its files and behavior. App integration must call the existing supported application interfaces; it must not duplicate or rewrite engine logic.

## Independent application releases

Application releases must remain independent from marketing website releases. Hosted release artifacts and private host roots carry an immutable `development`, `preview` or `production` channel; the host rejects cross-channel installs and non-production runtime templates require matching database and storage identifiers. Desktop releases use separate channel URLs and publishing prefixes.

Application releases must remain independent from marketing website releases:
- Hosted/PWA: development, preview and production deployment environments; the installed PWA receives hosted updates through the service worker.
- Offline desktop: separate development, preview and production update feeds, with native signed Windows/macOS builds and channel-specific manifests.
- Website changes must not be required to publish an application patch.
- Do not send development or preview builds to production customers.

The desktop feed/channel implementation and detailed operating instructions are in `desktop/RELEASE_OPERATIONS.md` and `docs/app-release-channels.md`.

## Integration sequence

1. Complete the application verification and release-readiness gates in `docs/complete-verification.md`.
2. Confirm the final source branch SHA and record it in the destination integration change.
3. Transfer the application directories, route configuration, required assets, runtime dependencies, migrations, workflows and release scripts as a coherent set. Do not select files by name alone.
4. Integrate the Dashboard route and website identity contract in the separate destination repository.
5. Run the Dashboard and website test suites independently, then run cross-application authentication, routing, PWA-scope, data-isolation and desktop packaging acceptance.
6. Configure independent development/preview/production deployment and update channels.
7. Obtain final acceptance before production deployment.

## External inputs still required

The destination repository and its owner must be identified before code can be transferred. Hosted deployment also requires Averidi's selected hosting provider, environment domains, isolated databases/storage and protected deployment credentials. Desktop production release requires Averidi's Windows/macOS signing identities, licence-signing key pair and scoped update-feed storage credentials.

Never commit private credentials or production customer data to either repository.
