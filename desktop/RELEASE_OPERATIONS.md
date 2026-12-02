# Averidi Desktop release operations

## Ownership and boundaries

Averidi owns desktop builds, signing credentials, release approval and customer distribution. GitHub is used for source control only. The desktop customer download page and updater use isolated Averidi-controlled feeds: production retains `https://downloads.averidi.com/desktop`, preview uses `https://downloads.averidi.com/desktop/preview`, and development uses `https://downloads.averidi.com/desktop/development`. No GitHub Releases URL is used for customers.

The release builder runs on Averidi-controlled native build machines:
- Windows 11 x64 for the Windows NSIS installer.
- macOS Apple Silicon for the arm64 installer.
- macOS Intel for the x64 installer.

Each host must use Node.js 22 and the checked-in lockfiles. Do not cross-build macOS releases from Windows or Linux. Use the same exact semantic version on all three hosts.

## GitHub environment protection

The signed-release workflow targets the GitHub environment matching the selected channel. Before using it, create/configure the `development`, `preview` and `production` repository environments, assign only the corresponding channel secrets and variables, and restrict deployment branches. Configure required reviewers for the `production` environment so a production signing/publish job cannot proceed without explicit approval. Referencing an environment in workflow YAML does not create reviewer protection by itself.

## Build and sign

Set the following values in the host's protected secret manager or process environment. Do not commit them, put them in a checked-in .env file, or paste private keys into source control.

All hosts:
- `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY`: PEM-encoded Ed25519 public key only.
- `AVERIDI_DESKTOP_VERSION`: exact release version, e.g. 1.0.0.
- `AVERIDI_DESKTOP_CHANNEL`: `production`, `preview` or `development`. Use the same channel on all native build hosts and the release coordinator. Production uses stable versions (for example `1.2.3`); preview uses prerelease versions (for example `1.2.3-rc.1`); development uses prerelease versions (for example `1.2.3-dev.4`).
- `AVERIDI_DESKTOP_UPDATE_URL`: channel-specific HTTPS feed URL. Production: `https://downloads.averidi.com/desktop`; preview: `https://downloads.averidi.com/desktop/preview`; development: `https://downloads.averidi.com/desktop/development`.

Windows:
- `WIN_CSC_LINK`: path or supported encoded reference to Averidi's Authenticode signing certificate.
- `WIN_CSC_KEY_PASSWORD`: certificate password.
- `AVERIDI_WINDOWS_PUBLISHER_NAME`: exact verified publisher identity.

Each macOS host:
- `CSC_LINK`: path or supported encoded reference to Averidi's Developer ID Application certificate.
- `CSC_KEY_PASSWORD`: certificate password.
- `AVERIDI_APPLE_TEAM_ID`: Averidi's exact 10-character Apple Developer Team ID; the native builder verifies it against the signed app bundle.
- `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, and either `APPLE_API_KEY` (protected path to the .p8 file) or `APPLE_API_KEY_CONTENT` (secret-manager injected content). The latter is written to a temporary mode-0600 file and removed after the build.
- Apple Developer ID signing and Apple notarization access must be active for Averidi's developer account.

Run from the repository root on each native machine:

```sh
npm run desktop:build:release -- 1.0.0
```

The script installs from lockfiles, builds the existing Dashboard runtime, packages the Electron app, and verifies the platform signature/notarization. Output is in `desktop/app/artifacts`. Copy each host's output into a separate staging subdirectory; do not overwrite the two architecture-specific `latest-mac.yml` inputs.

## Assemble the release

On the Averidi release coordinator, place the three native build outputs under one input directory, for example:

```text
.averidi-release-input/
  windows/
  macos-arm64/
  macos-x64/
```

Then run:

```sh
npm run desktop:assemble-release -- .averidi-release-input release-assets 1.0.0
```

This produces `release-assets/`, validates all required platform artifacts and updater manifests, combines the two macOS update manifests, and generates SHA-256 checksums.

## Publish through Averidi storage

Provision an Averidi-controlled S3-compatible private bucket with a public custom-domain mapping for `downloads.averidi.com`. The bucket must not be anonymously writable. The publishing identity should have write access only to the desktop download prefix. Configure CORS only if the updater/CDN requires it; Electron's generic updater downloads over HTTPS and normally does not require browser CORS.

On the controlled publisher host set:
- `AVERIDI_DESKTOP_STORAGE_ENDPOINT`: S3-compatible API endpoint (for Cloudflare R2, the account-specific R2 endpoint).
- `AVERIDI_DESKTOP_STORAGE_BUCKET`: bucket name.
- `AVERIDI_DESKTOP_STORAGE_PREFIX`: `desktop` for production, `desktop/preview` for preview, or `desktop/development` for development.
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_REGION` (use the provider-required region, often `auto` for R2).
- `AVERIDI_DESKTOP_CHANNEL` and matching `AVERIDI_DESKTOP_PUBLIC_DOWNLOAD_URL` for the same release channel.

Install and authenticate the AWS CLI in the publisher environment, then run:

```sh
npm run desktop:publish:averidi
```

The publisher accepts only the fixed installer names and known optional blockmaps, verifies SHA-256 for every staged file, uploads packages first, then checksums and update manifests last, disables caching on the channel-specific latest-version URLs, and checks public file sizes. Each channel uses a separate object-storage prefix so preview/development builds cannot replace production manifests. It does not create GitHub Releases or expose storage credentials to clients. Configure `downloads.averidi.com` as the bucket's custom domain; the `/desktop/` URL path maps to the `desktop/` object prefix and must be served over HTTPS.

## Customer URLs

- Windows: `https://downloads.averidi.com/desktop/Averidi-Dashboard-Windows-x64.exe`
- macOS Apple Silicon: `https://downloads.averidi.com/desktop/Averidi-Dashboard-macOS-arm64.dmg`
- macOS Intel: `https://downloads.averidi.com/desktop/Averidi-Dashboard-macOS-x64.dmg`
- Checksums: `https://downloads.averidi.com/desktop/SHA256SUMS.txt`

The download page links to these permanent Averidi URLs. The desktop auto-updater reads only the feed embedded for that build's channel. Preview/development builds opt into prerelease versions; production builds do not. Keep the file names and metadata format stable within each channel; publish installer files before publishing `latest.yml` and `latest-mac.yml`.

## Automated signed release workflow

The repository includes `.github/workflows/desktop-release.yml`. After this workflow is integrated into the destination repository's default branch, run it manually with the exact semantic version and one channel. It builds the Windows x64 installer and both macOS architectures on native runners, verifies signing/notarization, assembles the platform manifests and checksums, and stores the assembled release as a workflow artifact.

The `publish` input defaults to **false**. A build-only run never uploads customer update files. Set it to true only after the selected channel's protected GitHub Environment is configured and the release is approved. Create separate `development`, `preview` and `production` environments. Configure required reviewers and branch restrictions on production.

Environment variables and secrets used by the workflow:

- All channels: `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY` (secret).
- Windows: `AVERIDI_WINDOWS_CERTIFICATE`, `AVERIDI_WINDOWS_CERTIFICATE_PASSWORD` (secrets), `AVERIDI_WINDOWS_PUBLISHER_NAME` (variable).
- macOS: `AVERIDI_APPLE_DEVELOPER_ID_CERTIFICATE`, `AVERIDI_APPLE_DEVELOPER_ID_CERTIFICATE_PASSWORD`, `AVERIDI_APPLE_NOTARIZATION_KEY_CONTENT` (secrets); `AVERIDI_APPLE_TEAM_ID`, `AVERIDI_APPLE_API_KEY_ID`, `AVERIDI_APPLE_API_ISSUER` (variables).
- Publishing: `AVERIDI_DESKTOP_STORAGE_ACCESS_KEY_ID`, `AVERIDI_DESKTOP_STORAGE_SECRET_ACCESS_KEY` (secrets); `AVERIDI_DESKTOP_STORAGE_BUCKET`, `AVERIDI_DESKTOP_STORAGE_ENDPOINT`, `AVERIDI_DESKTOP_STORAGE_REGION`, and optional `AVERIDI_DESKTOP_PUBLIC_DOWNLOAD_URL` / `AVERIDI_DESKTOP_STORAGE_PREFIX` (variables).

Use separate, least-privilege storage credentials and prefixes for each channel. The publishing job is skipped unless `publish=true`; it uploads installers first, checksums next and update manifests last. Do not configure production publishing until Averidi has provisioned and reviewed the signing identities, licence key, custom download domain and storage credentials.

## Local development and test builds

For an unsigned local development build, use the existing `npm run pack:dir` from `desktop/app` after building the Dashboard and setting `AVERIDI_NODE_EXECUTABLE` to the local Node 22 executable. Do not use unsigned builds for customer distribution. Local builds do not upload anything.

## External provisioning still required

Code cannot create Averidi's legal signing identity or production credentials. Before production release, Averidi must provision and securely store the Windows Authenticode certificate, Apple Developer ID certificate and notarization API key, Ed25519 licence key pair, and narrowly scoped object-storage credentials. Only the public Ed25519 key is embedded in the app. Keep the private licence-signing key separate from desktop code-signing certificates.
