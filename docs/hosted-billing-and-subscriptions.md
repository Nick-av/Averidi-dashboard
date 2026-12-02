# Hosted billing and subscriptions — implementation-plan item 12

**Repository:** `Nick-av/Averidi-dashboard`  
**Branch:** `app-creation`  
**Purpose:** prepare the existing Dashboard-owned Stripe and PayPal billing system for hosted staging and eventual production configuration, while preserving all current commercial rules and customer behaviour.

## 1. Implementation decision and current state

The billing system is already implemented in the development branch. It is not necessary to add another payment framework, subscription model, entitlement engine or provider integration.

The existing implementation includes:

- Dashboard-owned plans, subscription records, provider/customer bindings, checkout reservations, invoice copies, webhook receipts, discounts and audit records.
- Separate Stripe and PayPal provider adapters and customer checkout flows.
- Signed provider webhooks and authoritative provider-state reconciliation.
- Owner-only billing access and a hosted Stripe customer portal.
- Server-side plan entitlements and quota enforcement.
- Durable pending-checkout handling, duplicate protection and operator recovery for ambiguous Stripe checkout attempts.
- Development tests using isolated PostgreSQL and verified HTTPS provider fixtures.

This item adds this hosted billing configuration and acceptance record only. It does not change application source, Prisma schema, dependencies, prices, entitlements, checkout behaviour or customer-facing workflows.

**No live Stripe or PayPal account is connected or verified by this document.** Provider credentials, price/plan IDs, webhook registration and real payment acceptance are created and verified in the isolated hosted staging/hosting process.

## 2. Commercial plan baseline — do not change

The existing Dashboard plan catalogue and quota policy are the source of truth.

| Plan | Price | Billing | Included capacity |
|---|---:|---|---|
| Trial | Free | One calendar month | 1 saved dashboard, 1 team, 2 workspace members including Owner |
| Basic Monthly | USD 11.72 | Monthly | 4 saved dashboards, 3 teams, 5 workspace members including Owner |
| Basic Annual | USD 140.64 | Annual | Same Basic entitlements |

The annual base price is twelve times the monthly price. Any discount is a separately administered percentage discount; do not bake an unapproved discount into either plan price.

Important existing rules:

- A new workspace receives the one-calendar-month Trial entitlement.
- The Trial limit of one dashboard is enforced at final dashboard generation. Data upload and preparation are still permitted; reaching the limit must not block those earlier steps.
- Trial capacity is not a PayPal or Stripe trial cycle. The Dashboard owns the Trial period.
- Basic Monthly and Basic Annual are separate plan records. Both carry identical Basic entitlements and their own provider price mappings.
- Seats count workspace memberships, including the Owner. Team assignment does not create another seat.
- Plan quotas are workspace-scoped and enforced server-side. Missing quota values mean no plan ceiling; zero means no additional capacity.
- Plan codes and financial terms are immutable after a provider mapping is established. Retire a plan code and create a new one to introduce different financial terms.
- Existing legacy unlinked subscriptions remain compatible; do not silently map them to a commercial plan.

Full quota definitions and counting rules remain in `docs/subscription-plan-quotas.md`. Do not duplicate or redefine those rules in provider configuration.

## 3. Provider ownership and isolation

Stripe and PayPal must each use a dedicated Averidi Dashboard merchant/provider account or application.

- Do not reuse the Averidi website, Analyst or data-connector payment credentials.
- Dashboard owns its plan catalogue, customer/provider bindings, subscription state, invoice history, webhook receipts and entitlement decisions.
- The provider's payment state is authoritative only after the Dashboard validates and reconciles it against the registered workspace, customer, subscription and plan.
- No customer-provided request can set a provider price ID, amount, currency, customer identity, subscription ID, return URL or entitlement.
- Card details are collected by the hosted provider checkout/portal. The Dashboard does not collect or persist card numbers or security codes.
- Provider credentials and webhook secrets are server-side only. Never place them in browser bundles, public environment variables, source control, release artifacts or logs.

## 4. Stripe hosted configuration

### 4.1 Dedicated account and keys

Create or select a dedicated Stripe account for Dashboard billing. Configure the following in the hosted runtime secret store, not in the repository:

| Variable | Staging value | Purpose |
|---|---|---|
| `DASHBOARD_BILLING_ENABLED` | `true` only in approved billing staging | Enables the Dashboard billing service |
| `DASHBOARD_BILLING_STRIPE_MODE` | `test` | Must match the Stripe test account |
| `DASHBOARD_BILLING_STRIPE_SECRET_KEY` | Dedicated test secret key | Server-side Stripe API access |
| `DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET` | Test endpoint signing secret | Verifies Stripe webhook signatures |
| `DASHBOARD_BILLING_SELF_SERVICE_ENABLED` | `true` only after checkout acceptance | Enables customer purchase and management |
| `DASHBOARD_BILLING_PORTAL_CONFIGURATION` | Explicit `bpc_…` ID | Approved Stripe customer-portal configuration |
| `DASHBOARD_PUBLIC_ORIGIN` | `https://www.averidi.com` | Exact HTTPS origin; no path suffix |

The billing configuration validates the Stripe mode and matching `sk_test_`/`rk_test_` or `sk_live_`/`rk_live_` key format, plus the `whsec_` webhook secret. Test and live values must never be mixed.

The provider adapter pins `Stripe-Version: 2025-06-30.basil`, calls only the fixed Stripe API host, refuses redirects, verifies TLS, applies a five-second deadline and limits response bodies. It does not send a Stripe Connect account header. The supported subscription shape is one licensed recurring item, quantity one, month/year interval count one. Unsupported multi-item, metered, transformed-quantity and custom-amount products are refused.

### 4.2 Stripe product and Price configuration

Create recurring Stripe Prices for the Basic monthly and annual products in the dedicated account. Configure the resulting Price IDs in the Dashboard plan catalogue through the existing protected administrative plan API.

For each mapping, verify all of the following against the actual Stripe Price retrieved by the application:

- Exact Price ID.
- Active recurring Price.
- Correct test/live mode.
- USD currency.
- Amount in minor units: 1172 for monthly, 14064 for annual.
- Recurring interval: month or year respectively.
- No unsupported quantity, metered or transformed pricing.

Do not seed or invent real Stripe Price IDs in source code. Trial has no provider Price.

### 4.3 Stripe customer portal

Set `DASHBOARD_BILLING_PORTAL_CONFIGURATION` to an explicitly configured portal configuration in the same Stripe account and mode.

Configure only the intended customer operations:

- Invoice history.
- Payment-method updates.
- Cancellation at period end.
- Subscription updates limited to approved `price` changes.
- No quantity changes.
- Only active Dashboard-approved prices, with no more than ten distinct prices.

Choose and record the intended proration behaviour in the Stripe portal configuration (`none`, `create_prorations` or `always_invoice`). The application deliberately does not invent a commercial proration policy.

### 4.4 Stripe webhook

Register the HTTPS endpoint:

`https://www.averidi.com/dashboard/app/api/billing/stripe/webhook`

Register the subscription and invoice events supported by the existing adapter, plus these Checkout events:

- `checkout.session.completed`
- `checkout.session.expired`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`

The endpoint verifies the exact bounded raw request body, HMAC signature in constant time, a single timestamp within five minutes, configured test/live mode and absence of Connect account scope. Multiple valid v1 signatures support signing-secret rotation. The event payload itself is not treated as entitlement authority; the application retrieves current provider state.

## 5. PayPal hosted configuration

### 5.1 Dedicated REST application and plans

Create a dedicated PayPal Business account REST application for Dashboard billing. Create one product and two active Subscriptions plans:

| Dashboard plan | PayPal recurring cycle | Fixed base price |
|---|---|---:|
| Basic Monthly | One regular cycle every month | USD 11.72 |
| Basic Annual | One regular cycle every year | USD 140.64 |

Each PayPal plan must have exactly one regular fixed-price cycle, interval count one, and no additional PayPal trial cycle. The Dashboard owns the Trial entitlement.

Configure the corresponding PayPal Plan IDs on BASIC_MONTHLY and BASIC_ANNUAL in the Dashboard plan catalogue. The application retrieves each PayPal plan and checks its ID, active status, cycle shape, currency, interval and amount against the Dashboard catalogue before checkout/reconciliation.

### 5.2 PayPal server-side credentials

| Variable | Staging value | Purpose |
|---|---|---|
| `DASHBOARD_BILLING_PAYPAL_MODE` | `sandbox` | PayPal environment |
| `DASHBOARD_BILLING_PAYPAL_CLIENT_ID` | Dedicated sandbox app ID | OAuth client |
| `DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET` | Dedicated sandbox secret | OAuth credential |
| `DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID` | Webhook ID for that same app | Signature verification |

PayPal uses the environment-specific fixed API host and OAuth client credentials. The application refuses arbitrary provider hosts and redirects, limits request time and response size, and validates provider response schemas. Use `live` credentials only after sandbox acceptance and explicit hosting approval.

### 5.3 PayPal webhook

Register:

`https://www.averidi.com/dashboard/app/api/billing/paypal/webhook`

Subscribe the same PayPal REST app to:

- `BILLING.SUBSCRIPTION.CREATED`
- `BILLING.SUBSCRIPTION.ACTIVATED`
- `BILLING.SUBSCRIPTION.UPDATED`
- `BILLING.SUBSCRIPTION.CANCELLED`
- `BILLING.SUBSCRIPTION.SUSPENDED`
- `BILLING.SUBSCRIPTION.EXPIRED`
- `BILLING.SUBSCRIPTION.PAYMENT.FAILED`
- `PAYMENT.SALE.COMPLETED`
- `PAYMENT.SALE.REFUNDED`
- `PAYMENT.SALE.REVERSED`

The listener verifies PayPal's RSA signature over the original request bytes. The certificate URL must use the correct PayPal environment's approved certificate host and path. A signature failure must not update subscriptions, invoices or entitlements.

## 6. Discounts

Discount codes are created through the existing protected Dashboard Admin → Billing workflow.

- Percentage discounts are 1–99%.
- The code and percentage are immutable once created; create a new code to change terms.
- Stripe uses a corresponding coupon and promotion code in the dedicated Stripe account.
- PayPal uses the same Dashboard discount record and applies the percentage through a per-subscription billing-cycle price override. Do not create or accept an independent PayPal discount code.
- The application validates discount eligibility before checkout and records the exact server-generated checkout request.
- Deactivating a code prevents it from being used for new purchases. It does not rewrite historic invoices or an existing subscription's terms.

Stripe credentials remain required for the shared discount-management workflow, even when a customer chooses PayPal. Do not configure a discount percentage or promotional campaign unless it has been commercially approved.

## 7. Subscription entitlement and payment-state rules

The existing entitlement evaluator remains the sole authority for access.

A catalog-linked subscription grants access only when all required conditions hold:

1. Status is `ACTIVE`.
2. Current period end is in the future.
3. No administrative access hold is active.
4. The linked plan still exists, is active and grants `dashboardAccess`.

The existing rules deny access for trialing, incomplete, unpaid/past-due, paused, canceled, expired, unmapped or retired-plan subscriptions. A provider's scheduled end-of-period cancellation retains access through the valid paid period; access ends when the period expires or cancellation takes effect. An administrative hold remains effective after provider reconciliation.

A successful browser redirect is not payment evidence. An incomplete checkout cannot grant access. Only a verified provider event or a refresh that retrieves and validates authoritative provider state can update the binding and subscription.

Plan quota enforcement remains server-side across application requests, resource creation and worker execution. The UI is not the security boundary. Do not modify the existing Trial second-dashboard flow or any KPI, ingestion, analysis or generation logic as part of billing setup.

## 8. Checkout, invoice and failure handling

The existing implementation has the following safeguards; preserve them during provider setup and acceptance.

| Scenario | Existing expected handling |
|---|---|
| Customer is not the current workspace Owner | Checkout and management are denied |
| Billing or self-service flag is disabled | New customer purchase/management is unavailable |
| Inactive plan, missing provider mapping or provider price mismatch | Plan is not offered or checkout is refused |
| Invalid/inactive discount | Checkout is rejected |
| Provider mode, customer, price, plan or workspace mismatch | Reconciliation fails closed; no entitlement is granted |
| Invalid signature, wrong mode, wrong PayPal certificate host or Connect-scoped Stripe event | Webhook is rejected without applying billing changes |
| Duplicate event with identical digest | Idempotent receipt; no duplicate application |
| Reused event ID with a different payload | Conflict; no silent overwrite |
| Provider outage or malformed provider response | Reconciliation transaction rolls back; webhook failure can be retried |
| Payment fails or subscription becomes past-due/suspended | Current provider state is reconciled; entitlement policy denies access |
| Subscription is canceled or expires | Access follows the existing paid-period rule, then ends |
| Provider plan is retired or dashboard access removed | Access is denied immediately on subsequent entitlement evaluation |
| Operator places an access hold | Hold persists across provider reconciliation |
| Simultaneous checkout requests | One durable active reservation per workspace; requests resume the same attempt |
| Stripe checkout response is ambiguous | Reuse the same reservation/idempotency key only within the 23-hour safe recovery window; older attempts require verified operator recovery |
| PayPal subscription-create response is ambiguous | Preserve the reservation; automatic retries stop before the provider's 72-hour idempotency window, with operator investigation after the 68-hour recovery boundary |
| Delayed event from an older checkout | It cannot rebind a newer subscription |
| Refund/reversal or invoice status update | Provider event is verified and invoice state reconciled; no client-side status claim is trusted |

The Stripe event processor records durable event IDs and payload digests, locks the event and workspace, retrieves current provider state after acquiring the workspace lock, and commits subscription, invoice, receipt and audit changes atomically. This avoids trusting event delivery order.

The PayPal handler verifies provider signatures and retrieves current subscription state before applying a validated transition. PayPal sale completion, refund and reversal events update the Dashboard invoice records according to the existing adapter.

Invoice money is stored as exact Decimal major currency units using explicit currency exponents. Do not introduce floating-point calculations or persist card/payment-method secrets. Raw provider payloads and webhook secrets must not be logged.

## 9. Customer billing experience

- Only the current workspace Owner can purchase, cancel or open billing management.
- Billing status and invoice history remain accessible after expiry so the Owner can recover the account.
- Stripe purchases use hosted Checkout. Subscription changes, cancellation, invoices and payment-method updates use the explicitly configured Stripe customer portal.
- PayPal purchases use the PayPal subscription approval flow; cancellation and refresh use the existing PayPal subscription endpoints.
- Customer input cannot choose the provider amount, currency, provider object IDs, return addresses or customer identity.
- A workspace cannot create competing active checkouts or replace a nonterminal subscription.
- Customer cancellation and provider updates are reconciled against current provider state; the return page itself cannot activate a plan.

The Dashboard billing page remains part of the existing application. No separate website billing implementation or second subscription authority is introduced by this item.

## 10. Hosted production runtime configuration

The release supervisor accepts billing only when `DASHBOARD_BILLING_ENABLED=true` is accompanied by a valid Stripe mode (`test` or `live`), matching `sk_`/`rk_` secret key and `whsec_` webhook secret. Set `DASHBOARD_BILLING_SELF_SERVICE_ENABLED=true` only when billing is enabled. PayPal can be activated by supplying its mode, client ID, client secret and webhook ID together; partial PayPal configuration is rejected. Credentials belong only in the protected host `runtime.json` or approved secret injection mechanism, never in source control or browser-visible variables. Use test credentials for staging; live credentials require separately authorized production provisioning.

The release validator does not create Stripe products/prices, PayPal plans, webhook registrations or merchant accounts. Those provider-side resources must be created and their IDs configured through the existing protected Dashboard workflows. Passing configuration validation does not certify a live provider account.

## 11. Development and hosted-staging verification

### Existing development verification commands

Run these only in the established isolated development/test environment with the dedicated disposable PostgreSQL database and required private fixture storage. The verification harness refuses customer/development database targets before fixture writes.

| Command | Coverage |
|---|---|
| `npm run verify:subscriptions` | Billing core, Stripe webhook/reconciliation, entitlement and subscription lifecycle tests, typecheck |
| `npm run test:customer-billing` | Stripe customer checkout, cancellation, portal, refresh, reservation/recovery and related PostgreSQL scenarios |
| `npm run verify:customer-billing` | Customer billing verification pipeline, clean build and HTTPS browser acceptance for its documented stages |
| `node scripts/test-auth-worker.mjs tests/paypal-billing.test.ts tests/paypal-signature.test.ts` | PayPal subscription, discount, provider-state and raw-byte RSA webhook signature tests |
| `npm run billing:check` | Operational Stripe billing-state check: unreconciled/stale bindings, unmapped subscriptions and unresolved/expired Stripe checkout attempts |
| `npm run billing:reconcile -- [workspaceId]` | Bounded Stripe provider reconciliation for all bindings or one workspace |

The existing `verify:customer-billing` pipeline does not include the separate PayPal test files. Run the PayPal command explicitly as part of the billing acceptance set. The existing `billing:check` and `billing:reconcile` scripts are Stripe-specific; PayPal state is refreshed through its existing owner billing refresh and verified webhook paths. Do not represent those Stripe scripts as PayPal monitoring.

**No test command above was executed as part of this documentation implementation.** Existing acceptance documents contain historical development results; they are not evidence of a fresh run against the current hosted staging release.

### Hosted staging acceptance checklist

Before enabling customer billing in a hosted staging environment, record the exact application commit, provider account mode, test Price/Plan IDs and webhook endpoint IDs (never the secrets themselves), then verify:

1. Trial creation, one-calendar-month expiry and all Trial quota boundaries.
2. Basic Monthly and Basic Annual mappings, exact amounts, recurring intervals and identical entitlements across Stripe and PayPal.
3. Stripe hosted Checkout approval, successful payment, incomplete/expired checkout, async payment success/failure, portal update, cancellation and invoice history.
4. PayPal sandbox approval, activation, payment completion, failed payment, suspension, cancellation, expiry, refund and reversal.
5. Valid, inactive and invalid discounts for both providers, including exact discounted recurring amounts.
6. Owner-only purchase/management and denial for Administrator, Editor, Viewer, anonymous and wrong-workspace actors.
7. Invalid signatures, duplicate deliveries, changed payload under an existing event ID, wrong environment/mode and provider outage/retry.
8. Checkout concurrency, ambiguous provider responses, reservation expiry and verified operator recovery.
9. Paid-period access, past-due denial, expired-plan denial, plan retirement and access holds that survive reconciliation.
10. Invoice amount/currency/status correctness and absence of card data, provider secrets or raw sensitive payloads in application logs.
11. Entitlement and quota enforcement on server routes and worker execution, including the Trial final-generation restriction.
12. Customer billing recovery and invoice visibility after subscription expiry.

Use only provider sandbox/test accounts and test payment instruments. Confirm no live charge can occur. Keep the production billing flags disabled until this acceptance has passed and the later production activation has been separately approved.

## 11. Production activation boundary

The current hosted release supervisor deliberately requires these flags to remain `false`:

- `DASHBOARD_BILLING_ENABLED`
- `DASHBOARD_BILLING_SELF_SERVICE_ENABLED`

This is enforced in `scripts/releases/host.mjs` by the `RELEASE_FEATURE_MUST_REMAIN_DISABLED` validation. The existing item 8 production configuration template also keeps billing disabled. This item does not weaken or bypass that release safeguard.

Therefore:

- No real provider credentials, production Price/Plan IDs, webhook IDs or live payment settings are created here.
- No customer purchase is enabled by this item.
- No production release configuration is changed.
- Before hosted billing can be enabled in a hosted staging release that uses this supervisor, a separate approved change proposal must identify the exact release-validator and regression-test files, define the safe allowlisted billing activation contract, and preserve disabled-by-default behaviour. That change requires explicit approval before editing existing files.
- Production activation remains a later hosting/release action, after sandbox acceptance and explicit authorization.

## 12. Change boundary and completion status

This item adds only:

- `docs/hosted-billing-and-subscriptions.md` — hosted Stripe/PayPal configuration, commercial invariants, failure handling, verification and activation boundary.

No existing application source, Prisma schema, migration, dependency, price, entitlement, subscription rule, checkout workflow or production resource is modified. No live provider account is accessed and no customer is charged.

**Development preparation:** documented against the existing implementation.  
**Fresh automated verification:** not run in this turn.  
**Real Stripe/PayPal sandbox and hosted staging acceptance:** outstanding.  
**Production billing activation:** deliberately disabled and deferred to the later approved hosting/release stage.
