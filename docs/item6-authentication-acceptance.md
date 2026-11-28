# Item 6 — local authentication acceptance

Dashboard customer authentication is fully owned by Averidi Dashboard. There is no external identity provider or redirect-based customer sign-in.

| Requirement | Implementation |
| --- | --- |
| Registration | Local account record, normalized unique email and scrypt password hash |
| Verification | Random, hashed, expiring, single-use email token |
| Login | Local password verification and Dashboard-only browser session |
| Recovery | Hashed, expiring, single-use reset token; password update revokes all sessions |
| Session lifecycle | Signed 30-minute token, persisted revocable session, atomic refresh rotation, individual logout and logout-all |
| Browser isolation | Secure, HttpOnly, SameSite=Lax, host-only cookie scoped to `/dashboard/app` |
| Request boundary | Same-origin cookie mutations; malformed/duplicate cookies fail closed |
| Identity boundary | Only a verified local browser session authenticates a customer request; bearer tokens and request-supplied identities are not accepted |
| Administration | Separate purpose-bound authority; customer sessions and workspace roles do not grant administrator access |
| Operations | Local readiness check, expiry cleanup, secret/version rotation |

The local account identity is stored in the dedicated Dashboard database. Email is used for verification and recovery, not as a cross-product identity token. Customer login does not create workspace membership or grant a subscription.

Run the focused local suites with `npm run test:auth-lifecycle`, `npm run test:auth-integration`, `npm run test:account-onboarding` and `npm run test:auth-browser`. The complete `npm run verify:authentication` gate also checks schema, migrations, session-cookie behavior, types, build and actual Chromium local login against disposable resources.

No claim of test execution is made by this architecture record; the branch verification report must record the actual command results. The production release flag remains OFF unless separately approved.
