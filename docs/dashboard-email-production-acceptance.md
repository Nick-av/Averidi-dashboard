# Dashboard production email acceptance — item 33

## Current implementation boundary

The Dashboard uses its own Resend API key, sender identity and HTTPS public origin. It sends:
- account verification links (24-hour expiry);
- password-reset links (30-minute expiry);
- workspace invitations (7-day expiry, bound to the invited email and a verified account).

Verification resend invalidates earlier unused verification tokens and is rate-limited. Password-reset requests invalidate earlier unused reset tokens, return a non-enumerating success response for unknown/already-verified accounts, and are rate-limited. Reset confirmation consumes the token once and revokes existing sessions. Failed signup delivery removes the unverified account; failed invitation delivery revokes the invitation.

The current billing implementation does **not** yet send subscription lifecycle notification emails. Stripe and PayPal webhooks reconcile subscription state, but that is not equivalent to notifying the customer. Do not mark the subscription-notification part of item 33 complete until a separately reviewed notification/outbox implementation and provider acceptance test exist.

## Required production configuration

Configure these values only in the independent Dashboard production runtime, never in the website process or source control:

- `DASHBOARD_EMAIL_API_KEY`: dedicated Resend API key authorized for the production sending domain.
- `DASHBOARD_EMAIL_FROM`: approved sender mailbox on that verified domain, e.g. `Averidi Dashboard <support@averidi.com>`.
- `DASHBOARD_PUBLIC_URL` and `DASHBOARD_PUBLIC_ORIGIN`: identical HTTPS origin, without a path; currently the intended host is `https://app.averidi.com`.

Use a distinct API key and sender identity for staging. Do not put real credentials in this repository, logs, issue comments or chat.

## DNS and sender-domain acceptance

Obtain the exact DNS record names and values from the Resend domain configuration screen for the chosen sending domain. Publish those exact values at the authoritative DNS provider; do not copy example SPF/DKIM values from generic documentation.

- **SPF:** publish the provider-supplied SPF authorization. If an SPF record already exists, merge the authorized sender mechanism into the existing record; never publish multiple SPF records for one hostname.
- **DKIM:** publish every provider-supplied DKIM record exactly, including selector and target/value.
- **DMARC:** publish a DMARC TXT policy at `_dmarc.<sending-domain>`. Begin with a monitored policy appropriate to the organization's rollout, review aggregate reports, then tighten enforcement under the domain owner's change process. Do not silently overwrite an existing DMARC policy.
- Confirm the provider reports the domain and required sending records as verified. Also confirm the visible From address is authorized for that domain.
- Confirm MX/return-path or other provider-required records where Resend explicitly requires them. SPF, DKIM and DMARC alone do not prove inbox placement.

The repository cannot publish DNS, access the Resend account, verify domain ownership, or observe mailbox receipt. Those actions require the authorized domain/provider operator.

## Production acceptance procedure

Perform this on the deployed staging environment first, then repeat on production with a controlled internal recipient:

1. Record the provider domain status and the actual SPF, DKIM and DMARC DNS results; retain evidence without exposing API keys.
2. Send a real signup verification email. Confirm the From identity, inbox delivery, HTTPS link, successful verification, expired-token rejection and resend behavior.
3. Request password recovery. Confirm delivery, 30-minute expiry, single-use behavior, rejection of a reused/expired link, and revocation of existing sessions after successful reset.
4. Send a workspace invitation to an address controlled by the tester. Confirm delivery, role and workspace are correct, link expiry is seven days, a mismatched account cannot accept it, and revoked/accepted/expired links cannot be reused.
5. Verify the provider's delivery event for each message and inspect the received message headers for SPF=pass, DKIM=pass and DMARC=pass/aligned. A provider API success alone is not proof of inbox delivery.
6. Verify failures: invalid provider key, unverified sender, provider rejection and timeout must not report a successful signup/invitation. Confirm safe retry/resend behavior and no token is written to application logs.
7. Test subscription lifecycle email separately when implemented: trial start/expiry, checkout/payment confirmation, payment failure/past due, renewal, cancellation and plan change. Currently this is an identified implementation gap, not an accepted capability.

## Evidence record

For each environment, record date/time, environment, sending domain, provider domain status, SPF result, DKIM result, DMARC result, test recipient (masked), message type, provider message ID, mailbox result, authentication-header result and operator. Never record the API key, full verification/reset/invitation URL, token, or message body containing a secret.

## Safe status

Until the operator completes DNS/provider verification and real mailbox tests, the application code and example configuration are only source-level preparation. Do not claim production email delivery is verified or enable customer production traffic on that basis.

## Mailbox delivery acceptance

Verify **mailbox delivery** by confirming each test message reaches the real recipient inbox (including spam-folder checks); a successful provider API response alone is not proof of delivery. Cover account verification, password recovery, workspace invitations and desktop licence notices. Dashboard does not currently send its own subscription lifecycle email series, so confirm the relevant Stripe/PayPal customer-notification settings separately before production launch.
