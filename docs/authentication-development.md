# Local Dashboard authentication

Averidi Dashboard owns its customer identities and authentication. Registration, email verification, password login, password recovery, browser sessions and sign-out are handled by this application and its dedicated Dashboard database. There is no external login provider, redirect-based sign-in, shared identity service or cross-product customer session.

## Customer authentication

1. A customer creates an account with a name, email address and password.
2. The application stores a memory-hard scrypt password hash and sends a single-use email verification link.
3. The customer verifies the address before signing in.
4. Password login verifies the local password and issues a signed, Dashboard-only browser session.
5. Password recovery sends a short-lived, single-use token. Successful reset changes the password and revokes every active session for that account.
6. Logout revokes the current session; logout-all revokes all sessions.

Email is used only for verification and recovery. Customer identity records, password hashes, verification state and session records remain in `DASHBOARD_DATABASE_URL`. Email addresses are not authentication tokens or identity joins.

## Session security

- New passwords use scrypt with N=65,536, r=8, p=1 and a 64-byte derived key; salts are random and unique. Existing scrypt hashes remain verifiable and are upgraded after the next successful login.
- Password comparisons use constant-time comparison. Plaintext passwords are never persisted.
- Verification and reset tokens contain 256 bits of randomness, are stored only as SHA-256 hashes, expire and are consumed once. Verification links expire after 24 hours; reset links expire after 30 minutes. Issuing a replacement invalidates older outstanding links.
- Login, registration, verification resend, password-reset request and reset confirmation have database-backed rate limits. Client IP attribution is accepted only from a configured trusted ingress header; never trust client-supplied forwarding headers.
- Session tokens are signed with a Dashboard-only secret of at least 32 bytes, have a 30-minute lifetime and are backed by revocable database records.
- Refresh atomically consumes the old session before creating one successor; concurrent refreshes cannot fork a session.
- Cookies are Secure, HttpOnly, SameSite=Lax, host-only and scoped to `/dashboard/app`.
- Cookies are Secure, HttpOnly, SameSite=Lax, host-only and scoped to `/dashboard/app`.
- Every unsafe request carrying the browser session cookie is checked against the Dashboard origin at the proxy boundary; authentication endpoints also enforce origin checks. Malformed or duplicate local session cookies fail closed.
- Browser identity is derived only from a verified local session. Bearer tokens, external identity claims, request JSON and customer workspace roles cannot authenticate a browser user.
- The admin API is a separate authority and does not accept customer sessions, cookies or workspace-owner roles.
- Session signing secrets and the database are Dashboard-only. Rotating `DASHBOARD_SESSION_SECRET` or incrementing `DASHBOARD_SESSION_VERSION` invalidates existing sessions.

For production rate limiting, configure `DASHBOARD_RATE_LIMIT_TRUST_PROXY=true` and `DASHBOARD_RATE_LIMIT_IP_HEADER` to a dedicated header that the exclusive ingress overwrites with the verified client IP. The ingress must prevent direct access to the application and must not pass through a client-supplied value. Without a trusted header, clients are deliberately treated as unattributed and share the fallback request budget.

## Development setup

Run from the repository root with Node 22 and the dedicated Dashboard development database:

```sh
npm ci
cp .env.example .env.local
npm run averidi:start
```

The standalone start command provisions the local database and prepares a secure development session secret. If no email provider is configured, development mode prints verification and password-reset links in the terminal only when the isolated development email console is explicitly enabled. Deployed environments require a configured email sender; they never print account links to logs.

To send real verification and recovery emails, configure these Dashboard-only values:

- `DASHBOARD_PUBLIC_URL` and `DASHBOARD_PUBLIC_ORIGIN`: the same HTTPS Dashboard origin.
- `DASHBOARD_EMAIL_API_KEY`: the email delivery API key.
- `DASHBOARD_EMAIL_FROM`: a sender address on the verified domain.

Do not reuse website/Analyst databases, email credentials, session secrets or cookies.

## Verification

- `npm run test:auth-lifecycle`: local session issuance, one-time rotation, revocation and expiry.
- `npm run test:auth-integration`: persisted session revocation.
- `npm run test:account-onboarding`: local registration, verification, login, workspace creation and password recovery against a disposable database.
- `npm run test:auth-browser`: actual Chromium sign-in using a locally stored password and scoped session cookie.
- `npm run auth:check`: validates the local session secret and database readiness without printing secrets.
- `npm run auth:cleanup`: removes expired local sessions and transient authentication/connector records.

Run `npm run verify:authentication` against a disposable Dashboard test database. This repository's development and production authentication do not depend on an external identity provider.
