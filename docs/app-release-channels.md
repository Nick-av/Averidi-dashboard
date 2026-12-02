# Averidi Dashboard application release channels

## Purpose

Keep application development and customer releases independent from the Averidi marketing website. The hosted application/PWA and offline desktop application share source code where appropriate, but each delivery mode has its own release mechanism.

## Channel model

| Channel | Purpose | Customer data | Release policy |
| --- | --- | --- | --- |
| Development | Developer integration and automated testing | Isolated development database and storage only | Frequent builds; never customer-facing |
| Preview | Acceptance testing before production | Isolated preview database and storage; use synthetic or explicitly approved test data | Candidate builds; explicit acceptance required |
| Production | Customer application | Production database and customer storage | Approved, versioned releases only |

A commit is promoted through the channels only after the relevant verification gate passes. A failed development or preview release must never update production.

**GitHub environment protection is a separate required setup.** The workflow's `environment: development|preview|production` declaration selects an environment but does not automatically create approval rules. Before enabling releases, configure the three repository environments with channel-specific variables/secrets and deployment branch restrictions. Configure required reviewers for `production` (and preview if desired); do not rely on the workflow YAML alone to provide an approval gate.

## Hosted web application and PWA

The hosted app and installed PWA are the same hosted application. A PWA installation is not a separately packaged copy of the application: it loads the application from its deployment origin and receives updates when that deployment is updated.

Use three distinct deployment environments and distinct origins. The customer-facing production origin is the existing canonical `https://www.averidi.com`, with the Dashboard served under `/dashboard/app/`. Development and preview origins must be separately provisioned with DNS and TLS before use:

- Development origin: reserved for developer builds.
- Preview origin: reserved for acceptance testing.
- Production origin: `https://www.averidi.com`.

Separate origins are required, not merely different URL paths. Browser service-worker registrations and Cache Storage are origin-scoped; separate origins prevent a development or preview worker/cache from controlling or replacing the production PWA. Keep the existing Dashboard service-worker scope restricted to `/dashboard/app/`.

Each environment must have independent:
- Database and migration credentials.
- Customer file-storage bucket and backup destination. The runtime examples use distinct S3-compatible object-storage buckets for development, preview and production; the provider endpoint and access keys remain placeholders until Averidi selects/provisions the storage provider.
- Session, encryption, email and integration secrets.
- Billing mode and provider credentials (test/sandbox outside production).
- Environment-specific public URL/origin and operational monitoring.

Never point development or preview at production customer data or production storage. Do not put secrets in `NEXT_PUBLIC_*` variables or source control.

The current repository contains the hosted/PWA build, manifest, service-worker registration and user-controlled update prompt. It does not yet contain a provider-specific deployment workflow because the Averidi hosting provider, domains and deployment credentials have not been selected. Once those are provisioned, the deployment workflow should build and deploy to the selected GitHub Environment (Development, Preview or Production), with production requiring approval. This is an infrastructure connection, not a reason to change the dashboard engine.

### Hosted release artifact and runtime channel isolation

The repository's release artifact workflow accepts a channel input and seals the selected channel into the release manifest. The host supervisor binds each host root to one immutable channel in `host.json`; a release artifact from another channel is rejected during verification and installation.

Initialize three different private host roots:

```sh
node scripts/dashboard-release.mjs init /var/lib/averidi-dashboard-development development
node scripts/dashboard-release.mjs init /var/lib/averidi-dashboard-preview preview
node scripts/dashboard-release.mjs init /var/lib/averidi-dashboard-production production
```

Each root has its own `runtime.json`, migration credentials, state, release directory and supervisor. Development and preview runtime configuration is rejected unless both the database name and storage location identify the matching channel. The example templates are `infrastructure/releases/development.runtime.example.json`, `staging.runtime.example.json` (preview), and `runtime.example.json` (production).

Build a sealed hosted artifact by selecting the same channel in the manual GitHub Actions release workflow. Verify an artifact against its expected channel before installation:

```sh
node scripts/dashboard-release.mjs verify /path/to/release <release-digest> development
node scripts/dashboard-release.mjs install /var/lib/averidi-dashboard-development /path/to/release <release-digest>
```

The `install` command derives the expected channel from the host root, so a development artifact cannot be installed into a preview or production host. Run each host supervisor separately against its own root. The provider-specific DNS, reverse proxy, TLS and deployment credentials remain external provisioning tasks.

### Hosted/PWA update behaviour

1. Developers merge tested code into the development release branch.
2. The development environment deploys the new build; its PWA receives the new service worker and offers the user-controlled update/reload flow.
3. The accepted candidate is deployed to preview and tested there.
4. An approved release is deployed to production. Existing customer PWA installations receive the update through the service worker; no website release is required.
5. Keep the hosted app version and website version/release process independent.

## Offline desktop application

Desktop builds now support three isolated generic update feeds:

| Channel | Version format | Update feed | Storage prefix |
| --- | --- | --- | --- |
| Development | `1.2.3-dev.4` | `https://downloads.averidi.com/desktop/development` | `desktop/development` |
| Preview | `1.2.3-rc.1` | `https://downloads.averidi.com/desktop/preview` | `desktop/preview` |
| Production | `1.2.3` | `https://downloads.averidi.com/desktop` | `desktop` |

The production feed path remains unchanged so already-installed production clients retain their update source. Each channel has its own manifests and artifacts; a preview or development publish cannot overwrite production's `latest.yml` or `latest-mac.yml`. Production retains its existing application identifier, display name, protocol scheme and local data directory. Preview and development use distinct app identifiers, names, protocol schemes and local data directories, so installing them side by side cannot replace the production installation or share its customer database, files, settings or licence state. Version suffixes are enforced: stable versions for production, `-rc.N` for preview and `-dev.N` for development.

Build all native platforms for the same version and channel:

```sh
AVERIDI_DESKTOP_CHANNEL=preview npm run desktop:build:release -- 1.2.3-rc.1
```

Set the corresponding protected signing and licence-public-key variables on the native build host. The build script derives the channel URL unless `AVERIDI_DESKTOP_UPDATE_URL` is explicitly supplied; if supplied, the URL must match the selected channel.

Publish with the same channel selected and with the corresponding storage prefix:

```sh
AVERIDI_DESKTOP_CHANNEL=preview npm run desktop:publish:averidi
```

The publisher validates the channel URL and storage prefix, verifies checksums, uploads installer packages first, then publishes the channel manifests last. Preview and development versions are prereleases and the desktop updater permits prerelease updates only when the installed app version itself has a prerelease suffix. Stable production versions do not opt into prerelease updates.

Development and preview installers use distinct application identifiers, display names, protocol schemes and local user-data directories. Production retains its existing application identifier, protocol scheme and user-data location, preserving installed customers' existing data. A development or preview install therefore cannot replace the production app or open its local database, uploads, settings or licence state.

Desktop customer data, local database, settings and licence state remain on the customer's device during an update. The updater must not migrate or remove customer data as part of replacing application binaries.

## Promotion, rollback and release safety

- Never publish a development or preview artifact into the production storage prefix.
- Never reuse a version number for different bits within a channel.
- Keep release manifests uncached and publish them only after all referenced artifacts are available.
- Verify signatures, hashes and platform install/launch behaviour before promoting.
- Preserve the previous production installer and release manifest for recovery.
- Database migrations must be backward-compatible with the immediately previous application version, or use an explicitly tested maintenance/rollback procedure.
- Production deployment and publication remain disabled until Averidi provisions the required hosting, signing, licensing and object-storage credentials and signs off final acceptance.

## Outstanding external setup

The repository code cannot provision Averidi-owned infrastructure. Before production use, Averidi must choose the hosting provider and distinct origins, create isolated environments/databases/storage, configure protected deployment environments, and provision Windows/macOS signing identities, the desktop licence key pair and narrowly scoped update-feed storage credentials.
