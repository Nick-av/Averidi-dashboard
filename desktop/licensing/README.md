# Offline desktop licensing — implementation-plan item 31

## Design

Averidi Desktop uses a signed, installation-bound licence document. The desktop runtime verifies it locally with an Ed25519 public key. The corresponding private signing key is kept outside the repository and outside customer installations.

The licence is a compact token with the prefix `AVDL1`. Its signed payload contains:

- Product identifier and schema version.
- Unique licence ID and stable per-installation UUID.
- Plan code and the signed dashboard-access entitlement.
- Issue time, activation start time, licence expiry and optional offline-valid-until time.
- The existing plan quota claim, copied from the selected DashboardBillingPlan entitlements. The issuer must include the quota object; an empty object means the plan is explicitly unlimited under the existing quota contract.

The token is bound to the stable installation UUID stored in the OS-encrypted desktop secrets file. It is not bound to a mutable MAC address, IP address, hostname or hardware serial number. Reinstalling the app while preserving its user-data directory preserves the activation. Moving the licence to a different installation requires an issuer-generated licence for that installation.

## Activation and offline behaviour

1. The customer supplies the signed licence token in the desktop Licence screen.
2. The local application validates its signature, product, installation ID, issue/start times and entitlement claims.
3. A valid token is atomically stored in the per-user application-data directory. On POSIX, the file is mode 0600; on Windows it inherits the protected per-user application-data ACL.
4. The application checks the signed token locally. No network request is needed to launch, authenticate or use an already licensed installation.
5. For every expiring licence, `offlineUntil` is exactly 72 hours after `expiresAt`. The signed token therefore permits local use during a fixed three-day grace period after expiry. Access becomes `EXPIRED` immediately after that 72-hour boundary.
6. A perpetual licence uses null `expiresAt` and null `offlineUntil`; it has no recurring online check-in deadline.
7. Invalid signatures, mismatched installation IDs, not-yet-valid licences and expired licences are rejected. No silent downgrade or fabricated entitlement is applied.
8. The local verifier maintains an HMAC-authenticated last-observed timestamp using the OS-encrypted session secret. A material backward system-clock change or a modified clock ledger fails closed instead of silently extending an expiring licence. This is local tamper evidence, not a claim that software can make a customer-controlled computer tamper-proof.

There is no hard-coded device count, arbitrary check-in interval or forced online heartbeat. The three-day offline grace is a fixed licensing rule and is enforced by the signed `offlineUntil` claim. The licence does not alter the existing dashboard KPI, workflow, role, subscription or quota implementation.

## Key management

Generate an Ed25519 key pair in the controlled licence-issuing environment. For example, using OpenSSL:

```sh
openssl genpkey -algorithm Ed25519 -out /secure/path/averidi-desktop-license-private.pem
openssl pkey -in /secure/path/averidi-desktop-license-private.pem -pubout -out /secure/path/averidi-desktop-license-public.pem
```

The private key remains outside the repository. Set the public PEM contents as `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY` in the release environment and run the public-key preparation script before packaging.

- Keep the private key in an access-controlled secret manager or offline signing workstation. Never commit it, include it in installers, or send it to desktop clients.
- Configure the matching PEM public key as `AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY` in the release environment; the release preparation script embeds only the public key in the installer.
- Keep a controlled backup and rotation procedure for the private key. A future key rotation should introduce a key ID and a verifier key ring before retiring the current key.
- CI uses ephemeral test key pairs and never needs a production signing key.

The issuer also requires `DASHBOARD_DATABASE_URL` to register the customer and schedule notifications against the hosted Dashboard database. The supplied customer email must belong to a verified Dashboard account. The repository contains the issuer utility but no private signing key. This is intentional: a production private key must be generated and protected by the licence operator, not generated during source-control development.

## Issuing a licence

Create a JSON payload with the exact signed claims. Example (replace the installation UUID and dates with the approved customer entitlement):

```json
{
  "version": 1,
  "licenseId": "e8f7c2e0-17c2-4f70-9b40-1c7d6d59a101",
  "product": "averidi-dashboard-desktop",
  "installationId": "d10d7a6e-8baf-4c4e-9c7f-6a4b9a5d0a21",
  "planCode": "BASIC",
  "issuedAt": "2026-12-01T00:00:00.000Z",
  "notBefore": "2026-12-01T00:00:00.000Z",
  "expiresAt": "2027-01-01T00:00:00.000Z",
  "offlineUntil": "2027-01-04T00:00:00.000Z",
  "entitlements": {
    "dashboardAccess": true,
    "quotas": {}
  }
}
```

Sign it with the private key on the controlled issuer machine:

```sh
node desktop/licensing/issue-license.mjs \
  --payload ./customer-license.json \
  --private-key /secure/path/averidi-desktop-license-private.pem \
  --output ./customer-license.lic
```

The sample uses an empty quota object only to illustrate the token structure; an empty object means unlimited quotas. For customer licences, copy the exact quota object from the selected active `DashboardBillingPlan.entitlements.quotas` record. Set `DASHBOARD_DATABASE_URL` to the hosted Dashboard database for the controlled issuer process. The `--customer-email` value must match an existing account with a verified email address. The issuer registers the licence and its reminder schedule before publishing the signed `.lic` file. The resulting `.lic` file contains no private signing material. Deliver it to the intended customer through the approved customer-support or account-delivery channel.

## Operational integration

The Electron orchestrator passes the stable installation ID, licence file path and public verification key to the local Dashboard server. The server's HTTP boundary checks the licence before granting ordinary application routes. The licence screen and local account/session recovery routes remain reachable so a customer can activate or recover access without losing their local data.

The licence is separate from the local PostgreSQL subscription records. Existing hosted Stripe/PayPal subscriptions remain governed by the existing subscription service. No new payment provider, plan price, seat cap or quota policy is introduced by this item.

## Verification

`desktop/licensing/tests/license.test.mjs` covers valid signatures, tampering, installation binding, future activation, expiration, fixed 72-hour offline grace, perpetual offline licences, atomic activation and expired/mismatched rejection. `desktop/licensing/tests/clock.test.mjs` covers authenticated clock persistence, rollback detection and ledger tampering. CI runs both suites on Windows and macOS architectures.

Production key provisioning, signing-key custody and actual customer licence issuance are release-operations tasks. They must be completed before signed desktop installers are distributed; no production key is stored in this repository.


## Licence expiry reminders and customer registration

The issuer requires `--customer-email` and a Dashboard database connection. It registers the licence only against an existing Dashboard account whose email address is verified and whose account is not pending erasure. The hosted database stores the licence ID, installation binding, plan, customer email and lifecycle status; it never stores the signed token or private signing key.

For expiring licences, the issuer creates durable, idempotent reminder records for the 7-day, 3-day and 24-hour points before expiry, plus the expiry event. Reminder times that have already passed when the licence is issued are not sent retroactively. Perpetual licences do not create expiry reminders. Reissuing a licence for an installation supersedes its previous active registration; the worker cancels unsent reminders for superseded licences.

The hosted Dashboard worker delivers due reminders through the existing dedicated Resend configuration. Delivery records use a stable provider idempotency key, bounded exponential retries and a lease so multiple workers do not send the same event concurrently. Reminder delivery requires the hosted runtime's `DASHBOARD_EMAIL_API_KEY`, `DASHBOARD_EMAIL_FROM` and `DASHBOARD_PUBLIC_URL`; these values are not embedded in desktop installers.

Customers receive reminders at 7 days, 3 days and 24 hours before expiry, and at expiry. The desktop application remains usable offline until the exact 72-hour grace boundary. Renewals are issued as a new signed licence for the same installation; the new registration supersedes the previous registration and reminder schedule.
