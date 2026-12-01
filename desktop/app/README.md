# Averidi Dashboard desktop application shell — Item 29

## What this implements

This is the Electron application shell for the existing Averidi Dashboard. It does not recreate the Dashboard UI or business logic. The trusted Electron main process prepares the per-user data layout and supervises the existing Node.js 22 Dashboard worker and Next.js application server. The renderer loads the existing application through a private, secure `averidi://app` origin.

The application shell:
- Uses a single-instance Electron application with a sandboxed, context-isolated renderer and no Node integration.
- Starts the existing worker before the web server, so the existing readiness check sees the local worker heartbeat.
- Uses the existing PostgreSQL Prisma data model and local filesystem storage adapter.
- Binds the Next.js server and worker health endpoint to loopback only.
- Stops supervised services when the desktop application exits.
- Keeps database credentials, session signing material, local file paths and process controls in the main process; no preload API or renderer filesystem bridge is exposed.
- Uses a fixed loopback protocol bridge. Renderer-controlled URLs cannot select a destination host. Same-origin mutation headers are translated only inside the trusted main process to the local HTTPS public-origin expected by the existing production CSRF boundary.
- Rejects external navigation and all permission requests by default.

## Runtime configuration currently required

The shell expects the following values to be supplied by a trusted local runtime bootstrap:

- `AVERIDI_DASHBOARD_RUNTIME_ROOT`: absolute path to the existing built Dashboard application and its Node dependencies.
- `AVERIDI_NODE_EXECUTABLE`: absolute path to the separately bundled Node.js 22 executable.
- `DASHBOARD_DATABASE_URL`: authenticated PostgreSQL URL whose host is loopback and whose database is dedicated to the desktop Dashboard.
- `DASHBOARD_SESSION_SECRET`: local session-signing secret, minimum 32 characters.
- `DASHBOARD_RELEASE_MODE`: explicit existing release policy (`OFF`, `BETA` or `GENERAL`).

The Electron main process passes these values only to the trusted local services. They are not exposed to the renderer. The application sets the local filesystem storage root below Electron's per-user `userData` directory and disables hosted billing flags; it does not enable a remote storage backend.

## Important integration boundary

This item implements the shell and orchestration boundary, but it does **not** yet start the PostgreSQL cluster or provision the persistent session secret itself. Those require a production-approved local database lifecycle and local key-management implementation. The selected PostgreSQL wrapper remains beta-labelled and has a documented Windows shutdown/process-cleanup defect (Item 25); the Windows storage ACL acceptance check from Item 26 is also still open. The shell therefore fails closed if its local dependencies are absent or invalid; it must not silently connect to a hosted database or fall back to hosted services.

The existing runtime launchers are integrated, but a fully self-contained installed build still needs the bundled Node/application/database runtime and secure key provisioning. Packaging, signing, installers and upgrades remain Item 34; local authentication and persistent key management remain Item 30. This code does not claim that those later deliverables are already complete.

## Development and tests

Run from this directory:

```sh
npm install
npm test
```

The tests cover the fixed loopback protocol boundary, origin translation, redirect and cookie handling, local-only configuration, worker-before-server startup order, reverse shutdown and cleanup after startup failure. Cross-platform CI runs on Windows x64, macOS Intel and macOS Apple Silicon.

No production server, staging environment, hosted database, customer data or production credentials are used.
