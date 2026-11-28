# Independent development environment

Use Node 22, Docker Compose v2 and the dedicated Dashboard database:

```sh
npm ci
npm run dev:setup
npm run dev:serve
```

The setup provisions a separate PostgreSQL 17 database named `dashboard_dev`, a restricted runtime role, a Dashboard-only session secret, connector encryption key and private storage. It does not reuse another Averidi application's database, storage or credentials. Native loopback PostgreSQL 17 is also supported using the explicit `--existing-development-database` setup mode.

The default local release mode is OFF. The web app and worker run as separate processes; readiness requires the dedicated database, configured storage and a fresh worker heartbeat. Ctrl+C stops both processes without deleting data.

## Local account authentication

Dashboard registration, email verification, password login, password recovery and browser sessions are handled locally. There is no external login provider, identity container, callback, CA sidecar or shared session. Configure a Dashboard-only email sender for real verification/recovery messages; the Codespaces preview uses a pre-verified local developer account instead.

See `docs/authentication-development.md` for the local authentication model and `docs/complete-verification.md` for the full acceptance gate.

## Codespaces preview

After `dev:setup`, run:

```sh
npm run dev:codespaces:setup
npm run dev:serve -- --codespaces
```

Keep forwarded port **3000 Private**. Setup creates a local Dashboard user and a dedicated preview workspace in the Dashboard development database. It generates a unique password, stores the account settings under the ignored private `.local/codespaces-preview/` directory, and prints the login email/password once in the terminal. The preview launcher allows only that workspace while release mode is BETA.

Open the local login URL printed by setup (the Codespaces HTTPS forwarded port-3000 address plus `/dashboard/app/login`) and sign in using the generated email and password. No second port, identity provider, callback registration, TLS certificate import or network backchannel is required. Re-running setup reuses the same local preview account and workspace.

The preview account and workspace are development-only. Do not share its password or forward port publicly. Normal local mode remains OFF unless explicitly configured; production release settings are not modified.

## Combined acceptance

Install PostgreSQL 17 client tools, OpenSSL and Playwright Chromium:

```sh
npx playwright install --with-deps chromium
npm run verify:development-infrastructure
```

This creates disposable Dashboard-only test resources, runs the complete verification stages and removes only those disposable resources. It does not use or delete the persistent development database. See `docs/complete-verification.md` for exact requirements and evidence boundaries.
