# PayPal subscription billing setup

PayPal is an independent subscription provider for the Dashboard. It uses the Subscriptions REST API, verified webhooks, and the same Dashboard plan catalog and discount-code records as Stripe.

## 1. Create PayPal subscription plans

In the dedicated PayPal Business account, create a product and two active subscription plans in USD:

- Basic Monthly: one regular billing cycle every month, fixed price USD 11.72.
- Basic Annual: one regular billing cycle every year, fixed price USD 140.64.

Do not add a second PayPal trial cycle. The Dashboard owns the one-calendar-month Trial entitlement; a PayPal trial would create a second and potentially conflicting trial period.

Copy each PayPal Plan ID. In Dashboard Admin → Billing, enter the corresponding Plan ID for BASIC_MONTHLY and BASIC_ANNUAL. The PayPal plan's active regular cycle, currency, interval and base amount must exactly match the catalog entry. A plan becomes available to customers only after an administrator enables it and at least one provider mapping is configured.

## 2. Configure the PayPal REST application

Create a dedicated REST app for the Dashboard. Use its client ID and secret; do not reuse website, Analyst, or data-connector credentials.

Set these server-side environment variables:

- DASHBOARD_BILLING_PAYPAL_MODE=sandbox for acceptance, then live for production.
- DASHBOARD_BILLING_PAYPAL_CLIENT_ID
- DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET
- DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID

Also configure DASHBOARD_BILLING_ENABLED=true, DASHBOARD_BILLING_SELF_SERVICE_ENABLED=true, and the Dashboard HTTPS origin in DASHBOARD_PUBLIC_ORIGIN. Stripe's separate credentials remain required for Stripe checkout and for synchronizing admin-created discount codes with Stripe.

## 3. Register the webhook

Register this HTTPS listener URL on the same PayPal REST app:

https://<dashboard-host>/dashboard/app/api/billing/paypal/webhook

Subscribe it to these events:

- BILLING.SUBSCRIPTION.CREATED
- BILLING.SUBSCRIPTION.ACTIVATED
- BILLING.SUBSCRIPTION.UPDATED
- BILLING.SUBSCRIPTION.CANCELLED
- BILLING.SUBSCRIPTION.SUSPENDED
- BILLING.SUBSCRIPTION.EXPIRED
- BILLING.SUBSCRIPTION.PAYMENT.FAILED
- PAYMENT.SALE.COMPLETED
- PAYMENT.SALE.REFUNDED
- PAYMENT.SALE.REVERSED

Copy the webhook ID into DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID. The listener validates PayPal's RSA signature against the original raw request bytes and a certificate fetched only from PayPal's environment-specific certificate host. Do not put the webhook ID or credentials in client-side code.

## 4. Discounts

Create and activate discount codes in Dashboard Admin → Billing. The same code and percentage are used for both providers. Stripe uses the corresponding Stripe coupon/promotion code. PayPal applies the percentage to the selected recurring cycle through a subscription-level billing-cycle price override. The Dashboard validates the code before creating either checkout.

Discounts are percentage-based, 1–99%, and their terms are immutable after creation. To change a percentage, create a new code. Deactivate old codes to stop future checkouts from accepting them.

## 5. Sandbox acceptance before production

Before enabling live billing, verify all of the following in PayPal sandbox:

1. Monthly and annual plan IDs match the catalog and their recurring intervals/prices.
2. An owner can create a PayPal subscription and approve it.
3. A verified BILLING.SUBSCRIPTION.ACTIVATED event creates the provider binding and activates the mapped plan.
4. A valid discount code reduces the first and recurring billing-cycle amount by the configured percentage; invalid or inactive codes are rejected.
5. PAYMENT.SALE.COMPLETED creates an invoice, and refund/reversal events update its status.
6. Payment-failed, suspended, cancelled and expired events change subscription access appropriately.
7. Duplicate webhook deliveries are idempotent, and invalid signatures do not change billing records.
8. Customer cancellation and billing refresh work from the Dashboard.

If a subscription-create request has an ambiguous network result and no PayPal subscription ID can be recovered within 68 hours, the Dashboard stops automatic retries to avoid creating a duplicate subscription after the provider's 72-hour idempotency window. Support must reconcile the attempt against the PayPal merchant account using the Dashboard checkout reference before another checkout is started.

Live credentials, PayPal Plan IDs, webhook ID and sandbox acceptance are deployment configuration, not values to commit to the repository.
