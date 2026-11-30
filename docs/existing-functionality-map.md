# Existing Averidi Dashboard functionality map

**Purpose:** establish the product-behaviour baseline for implementation-plan item 3. This document maps functionality already represented in the `app-creation` source tree. It is a reference for checking the hosted, PWA and offline desktop delivery methods against the same product.

**Source baseline reviewed:** `app-creation`, commit `136ae08d72052cf9fb48914422c6ac60580f5b0e` (30 November 2026).

**Scope and evidence rule:** this is a source-level functionality map, not a claim that every provider, deployment, browser workflow or live payment has passed acceptance. A source file or test existing does not by itself prove live-environment operation. Where the repository's documentation explicitly limits a feature or acceptance claim, that limitation is retained below.

## 1. Product boundary and delivery-method invariants

Averidi Dashboard is an independent Next.js application with its own PostgreSQL/Prisma schema, authentication, workspace data, storage, worker, billing records and customer-facing routes. It is not the Averidi website or Analyst application.

The three intended delivery methods are different execution/access modes for this same product:

1. Hosted web application: customers use the application hosted on Averidi infrastructure.
2. Installable PWA: customers install the web application through a supported browser; it continues to use hosted application services.
3. Offline desktop: customers install a Windows/macOS application that can operate on customer-local data without an internet connection. This is a target capability, not a capability certified by this source baseline.

The following product behaviour is invariant across delivery methods: data interpretation and confirmation, KPI definitions and calculations, dashboard generation, saved dashboard content and editing, reporting, workspace permissions, tenant isolation, and subscription/entitlement decisions. Delivery-specific infrastructure must not create alternate KPI or business-rule implementations.

## 2. Customer account and workspace lifecycle

### 2.1 Account access

The source tree provides:
- Account registration and email verification.
- Password login and password reset.
- Session refresh, current-session lookup, logout and logout-all.
- Signed browser sessions with server-side persisted session records, expiry, rotation and revocation.
- Account activity and account-erasure workflows.
- Protected administrative and support APIs.

Relevant areas: `src/app/signup`, `src/app/login`, `src/app/verify`, `src/app/forgot-password`, `src/app/reset-password`, `src/app/api/auth`, `src/server/browser-session.ts`, `src/features/account`, `src/features/account-erasure`.

**Delivery dependency:** the current browser-session implementation verifies sessions through the central Dashboard database. It is not evidence of an already implemented offline desktop identity store or offline licence.

### 2.2 Workspace creation and membership

- A signed-in user can create and list their workspaces.
- New workspace creation links the creator as Owner and provisions a Trial subscription linked to the Trial plan.
- Workspace names can be changed by an Owner.
- Membership roles in the source include Owner, Administrator, Editor and Viewer.
- Workspace members can be managed by authorized administrators/owners; invitations are separate, expiring, single-use workflows.
- Organizations and workspaces are distinct records. Organization membership does not replace workspace authorization.
- Team creation, rename, deletion and membership assignment are Owner-managed.
- Custom workspace roles and permission assignments are Owner-managed, validated against the member's base-role ceiling and audited.

Relevant areas: `src/features/workspaces`, `src/features/organizations`, `src/features/teams`, `src/features/permissions`, `src/app/workspaces`, `src/app/api/workspaces`.

### 2.3 Workspace navigation and customer pages

The workspace route tree includes:
- Overview
- Studio
- Data management
- Relationships
- Metrics
- Views/dashboards
- Connectors and custom sources
- Jobs
- Reports
- Monitoring
- Teams and members
- Roles/permissions
- Sharing
- Billing
- Usage
- Activity
- Support
- Settings

The corresponding route directories are under `src/app/workspaces/[workspaceId]`. The API surface is grouped under `src/app/api/workspaces/[workspaceId]`.

## 3. Main data-to-dashboard customer workflow

The shared Studio workflow is:

**Choose objective → Add data → Review data → Confirm data meaning and business rules → Calculate analysis → Generate dashboard → View dashboard.**

The workflow is shared across dashboard objectives, with a dedicated Sales setup path for Sales-specific preparation.

### 3.1 Choose objective

The user chooses a dashboard objective/template. The system recommends templates based on calculated metric outcomes and required domain-specific readiness; the customer cannot force a template whose prerequisites are unavailable.

### 3.2 Add data

Available source types in the source catalog:
- File upload.
- Google Sheets.
- Shopify.
- Stripe.
- QuickBooks.
- WooCommerce.
- HubSpot.
- Square.
- Xero.

File ingestion supports CSV, JSON and XLSX through the existing ingestion/profile pipeline. The upload flow supports preview, destination selection, import mode and record-identity options. Upload and processing are separate states. A failed transfer retains enough state for retry; a pending replacement does not silently replace the last active source version.

The eight external provider adapters have provider-specific bounded resources, authentication/credential handling and refresh support in source. They remain subject to environment flags, provider credentials, customer consent and live-provider acceptance. Their existence must not be described as proof that production accounts are connected.

Relevant areas: `src/engines/ingestion`, `src/features/data-sources`, `src/features/datasets`, `src/features/connectors`, `src/app/workspaces/[workspaceId]/data`, `src/app/workspaces/[workspaceId]/connectors`, `docs/external-data-connectors.md`.

### 3.3 Review data

The data pipeline includes:
- File parsing, preview, profiling and immutable source versions.
- Data-quality checks and version-bound findings.
- Ordered, explicit transformations that create a new version and reprofile it.
- Dataset version history and source synchronization.
- Advisory row-grain recognition and identity/cardinality evidence.
- Dataset relationships: suggested or manually mapped joins, explicit cardinality/join type, preview and worker execution.
- Dataset archive, retention and deletion review workflows.

Suggestions are advisory. Similar column names, observed uniqueness or matching values do not establish business meaning. Transformations and joins do not silently rewrite the original source data.

Relevant documentation: `docs/data/row-grain.md`, `docs/data/quality-and-relationships.md`, `docs/data/source-quality.md`.

### 3.4 Confirm meanings and business rules

Field mappings and calculation rules are separate, version-bound customer confirmations. A suggested field mapping is not consent.

The user confirms relevant items such as:
- Revenue and cost meaning/basis.
- Currency and whether the dataset is single- or multi-currency.
- Refund, discount, tax and shipping treatment.
- Cancellation and return treatment.
- Row grain and whether monetary amounts are row-level or repeated document totals.
- Business timezone and date interpretation.
- Domain-specific marketing, inventory, operations and Sales assumptions.
- Units and any explicit packaging conversion.

Ambiguous, missing, conflicting or unsupported inputs produce a blocked or unavailable outcome with an explanation. The engine does not invent zero values or infer accounting policy, attribution, business completeness, packaging size or other unconfirmed facts.

Relevant areas: `src/features/datasets/field-confirmation.ts`, `src/features/datasets/metric-rules.ts`, `src/engines/understanding`, `src/engines/metrics`.

### 3.5 Calculate and generate

Analysis runs through the independent worker. Analysis is bound to workspace, dataset, source version, semantic confirmation revision, engine version and source checksum. Changing a confirmation or active source version invalidates the compatibility of previous analysis results. Worker publication checks the current version/revision and live job lease.

Dashboard generation uses server-owned template eligibility and actual READY metric outcomes. The client cannot submit invented KPI values or create arbitrary metric widgets outside the governed generation/validation path.

Relevant areas: `src/engines/analysis/pipeline.ts`, `src/features/analysis`, `src/engines/generation/dashboard-templates.ts`, `src/features/analysis/views.ts`, `src/worker`.

## 4. Dashboard templates and KPI catalogue

The source defines these nine template keys. Availability depends on the confirmed data and the template's required metrics; this is not a promise that every template can be generated from every dataset.

| Template | Purpose / eligibility summary |
|---|---|
| SALES | Sales performance; generated from the governed Sales/core Sales metrics and confirmed dimensions. |
| FINANCIAL | Revenue, cost and profitability; requires sufficient revenue/cost outcomes. |
| EXECUTIVE | Executive summary assembled from supported available metrics. |
| CUSTOMER | Customer activity and history-dependent customer outcomes; some widgets require a selected reporting period and confirmed complete history. |
| PRODUCT | Product performance and product-level revenue/profit contribution where a confirmed product field is available. |
| MARKETING | Requires eligible source-attributed marketing spend/revenue outcomes and confirmed marketing rules. |
| OPERATIONS | Requires eligible completed-work and productivity outcomes with confirmed period and operational bases. |
| INVENTORY | Requires a confirmed current product stock snapshot and eligible stock outcomes. |
| CUSTOM | Uses a limited selection of currently READY governed metrics; customer formulas are separately authored and governed. |

### 4.1 Core Sales metrics

The original governed nine-metric core is:
- Revenue (confirmed net revenue).
- Cost.
- Gross profit.
- Gross margin.
- Orders (distinct confirmed order IDs).
- Customers (distinct confirmed customer IDs).
- Units sold.
- Average order value.
- Average realized unit price.

### 4.2 Extended Sales, customer and product metrics

The metric catalog also includes extended Sales outcomes such as:
- Month-to-date, quarter-to-date, year-to-date, trailing 30-day, trailing 12-month and cumulative revenue.
- Annualized growth, volatility and selected-segment contribution/rank/concentration.
- Discount, refund and unit-return rates.
- Forecast validation error measures and forecast growth.
- Cohort revenue per active customer and product mix, price and volume effects.
- Sales cycle, opportunity conversion, pipeline coverage and win rate.
- Revenue per representative, target attainment, budget variance and revenue per selling day.
- Revenue per transaction/customer and units per order.
- New customers, repeat customers, repeat purchase rate, retained customers, customer retention rate and observed customer value.
- Product revenue and gross-profit contribution.

These metrics have individual source-field, grain, period, currency, history, target and business-rule requirements. Their presence in the catalog does not mean every dataset can calculate them.

### 4.3 Marketing metrics

The governed marketing catalog includes:
- Marketing spend.
- Source-attributed conversions.
- Source-attributed revenue.
- Lead-to-conversion rate.
- Return on ad spend (ROAS).
- Revenue-based marketing ROI.
- Marketing customer acquisition cost (CAC).

Attribution is never inferred from a channel name. Marketing spend must be confirmed as non-duplicated. CAC additionally requires source-attributed unique new-customer counts. Marketing ROI is revenue-based and does not deduct cost of goods, labour or overhead.

### 4.4 Inventory metrics

The governed inventory catalog includes:
- Stock on hand.
- Stockout products.
- Stockout exposure.
- Current inventory value.
- Inventory turnover.
- Period demand units.
- Products needing replenishment.
- Units to replenish.

Inventory requires one confirmed current snapshot with one unique row per product. Turnover requires period COGS and average inventory value for the same period. Replenishment uses explicitly confirmed demand-period, lead-time and safety-coverage inputs. It is not an automatic purchase order.

### 4.5 Operations metrics

The governed operations catalog includes:
- Completed work.
- Labour hours.
- Completed work per labour hour.
- Average cycle hours.
- Operational errors.
- Defect rate.

The source must confirm a shared observation period. Labour and cycle-time bases require their own confirmation. Defect rate is available only when the source error count is confirmed to mean unique defective units, not incidents.

### 4.6 Metric calculation invariants

Across the governed metric families:
- Confirmed field mappings and compatible row grain are required.
- Required values must be complete, finite and within supported precision; count metrics require valid whole-number counts.
- Mixed or unknown currency blocks monetary results where a single currency is required.
- Ratios and distinct counts are recalculated from the selected records, not averaged from displayed group ratios.
- Empty selections and zero denominators produce unavailable outcomes rather than fabricated values.
- Date-based calculations require valid date interpretation and, where applicable, a confirmed business timezone.
- Results retain dataset/version, source fields, filters and definition/engine lineage.
- Query limits include 50,000 rows, 100 columns, 12 filters and at most 100 distinct chart groups.

Relevant source: `src/engines/metrics/metric-catalog.ts`, `metric-engine.ts`, `marketing-metrics.ts`, `inventory-metrics.ts`, `operations-metrics.ts`, `customer-product-metrics.ts`, `src/engines/analysis/pipeline.ts`.

## 5. Dashboard use, editing and reporting

Existing dashboard/view capabilities include:
- Generated, saved workspace dashboards.
- Governed KPI, bar, horizontal-bar, line, donut and table widgets; Sales has a governed combined trend.
- Dashboard layouts, pages, section titles and widget order/visibility/title.
- View and edit modes with explicit save and conflict handling; the Sales presentation has its approved fixed layout.
- Date/category/missing-value filters, comparison periods and grouped recalculation.
- Saved private filter presets.
- Authorized source-record drilldown from chart groups.
- Dashboard sharing with scoped access grants.
- Dashboard export and calculated metric CSV export.
- Report definition authoring, generation, download and in-app delivery/inbox; scheduled report delivery is represented in the worker/report schedule infrastructure.

A dashboard refresh can attach a compatible current analysis to an existing dashboard without replacing its layout. Stale analysis and optimistic concurrency checks protect customer edits.

Relevant areas: `src/features/views`, `src/features/analysis`, `src/features/sharing`, `src/features/reports`, `src/engines/visualization`, `docs/visual-report-exports.md`.

## 6. Monitoring, jobs and operational customer features

The source includes:
- Workspace jobs list, progress, attempts, safe error codes and cancellation.
- Scheduled source refresh and report jobs.
- Targets with dataset/metric/currency/definition/period bindings.
- Alert rules based on governed metrics or matching targets.
- Worker-triggered alert evaluation and in-app notifications/acknowledgement.
- Source connection health and refresh status.
- Workspace activity/audit history.
- Support case submission and status/history.
- Dataset archive, retention/legal-hold and cleanup review.
- Workspace usage/quota reporting.

External email/SMS alert delivery and external report transport are not established by the documented current in-app delivery scope.

Relevant areas: `src/worker`, `src/features/monitoring`, `src/features/quotas`, `src/features/reports`, `src/features/administration`, `src/features/audit`.

## 7. Roles, permissions and authorization baseline

Workspace base roles in the source are:
- **Owner:** full workspace permission set and owner-only controls.
- **Administrator:** broad application permissions subject to owner-only boundaries.
- **Editor:** data, analysis, dashboard, report, job and other permitted write operations.
- **Viewer:** read access to authorized workspace data and views.

The custom permission catalog includes:
- `workspace.read`
- `datasets.read`, `datasets.write`
- `analysis.read`, `analysis.manage`
- `views.read`, `views.manage`, `views.export`
- `reports.read`, `reports.manage`, `reports.export`
- `jobs.read`, `jobs.manage`
- `monitoring.read`, `monitoring.manage`
- `connectors.read`, `connectors.manage`
- `support.read`, `support.create`
- `teams.read`

Custom role grants cannot exceed the member's base-role ceiling. Permissions have prerequisite relationships (for example, manage/export capabilities require their corresponding read permission). Server-side membership, permission, subscription and tenant checks remain authoritative; hiding a UI control is not the security boundary.

Relevant source: `src/features/permissions/catalog.ts`, `policy.ts`, `service.ts`, `src/server/workspace-access.ts`.

## 8. Subscription, billing and capacity rules

### 8.1 Trial and Basic entitlements

The current plan-capacity documentation defines:
- **Trial:** one saved dashboard, one team and two workspace members including the Owner.
- **Basic monthly and annual:** up to four saved dashboards, three teams and five workspace members including the Owner.

The Basic price mapping in the source billing service is USD 11.72 monthly (1,172 cents) and USD 140.64 annually (14,064 cents). Annual billing is the twelve-month base amount; any coupon discount is separately administrator-configured. Provider price/plan identifiers and activation are configuration tasks, not values assumed to exist.

### 8.2 Capacity enforcement

The quota system supports seats, datasets, dashboards, connectors, reports, schedules, custom metrics, relationships, alerts, targets, teams, custom roles, shares and stored bytes. Capacity is workspace-scoped and enforced at application and database admission boundaries, including concurrent writes. Lowering a plan limit does not delete existing resources or block ordinary reads/removals; new capacity-increasing actions must satisfy the current policy.

### 8.3 Trial dashboard-generation boundary

When a Trial workspace has used its one-dashboard allowance, the customer can still upload data, review it, confirm rules and complete analysis. The restriction is applied at dashboard generation: the analysis is retained and the result requires an upgrade rather than discarding the upload/preparation work. The customer can upgrade and explicitly retry generation. Basic capacity exhaustion is reported as a limit reached rather than a Trial upgrade flow.

### 8.4 Billing state and provider boundary

Dashboard billing is independently owned in this repository and has Stripe and PayPal provider paths, plan catalog, subscriptions, invoices/receipts, webhook/reconciliation and discount infrastructure. Billing and self-service checkout are disabled by default in the environment configuration; Stripe test mode and PayPal sandbox are defaults. Do not treat source support as live payment acceptance.

Relevant documentation: `docs/subscriptions.md`, `docs/subscription-plan-quotas.md`; source: `src/features/billing`, `src/features/subscriptions`, `src/features/quotas`.

## 9. External connectors and scheduled refresh

The source catalog defines file upload and eight provider adapters: Google Sheets, Shopify, Stripe, QuickBooks, WooCommerce, HubSpot, Square and Xero. Provider resources are bounded and explicitly documented; the connectors do not claim to import every resource offered by each provider.

Connection authorization is customer-consented. Credentials/tokens are protected and encrypted in Dashboard-owned storage. Refresh work is dispatched through the durable worker and publishes a new immutable source version only after successful processing and ownership/version checks. Failed refreshes preserve the last good active version. Connector activation depends on dedicated environment settings, provider registrations, credentials and customer consent.

Future Google Workspace/Drive and Microsoft 365/OneDrive/SharePoint product integrations remain outside the current three-delivery-method scope unless separately approved.

## 10. Product limits and non-negotiable behaviour

- Ingestion/analysis bounds: 50,000 rows and 100 columns.
- Analysis query bounds: 12 filters; chart group bound: 100 distinct groups.
- Dashboard widget bound: 30 widgets per generated/validated view.
- Workspace lists, roles, members and provider pagination have additional bounded limits in their respective contracts.
- No cross-workspace data access; records, views, jobs, files and grants are workspace-qualified and authorized.
- No change to KPI formulas, source meaning, row grain, currency, refund/discount/tax/return treatment, customer workflows, role permissions or subscription entitlements merely to support another delivery method.
- Existing customer data and saved views must remain compatible; migrations must be additive/backward-safe and preserve records.

## 11. Regression and acceptance references

The repository contains focused suites for the mapped product areas. Relevant test files include:

| Behaviour | Representative tests |
|---|---|
| Account/authentication/session lifecycle | `tests/auth-integration.test.ts`, `tests/auth-lifecycle.test.ts`, `tests/browser-session.test.ts`, `tests/session-cookie.test.ts` |
| Workspace, teams and collaboration | `tests/workspace-integration.test.ts`, `tests/account-collaboration.test.ts`, `tests/workspace-presentation.test.ts` |
| Permissions and tenant isolation | `tests/custom-permissions.test.ts`, `tests/admin-permissions.test.ts`, `tests/tenant-isolation.test.ts`, `tests/source-isolation.test.ts` |
| Data ingestion, profiling and quality | `tests/ingestion.test.ts`, `tests/ingestion-compatibility.test.ts`, `tests/source-quality.test.ts`, `tests/row-grain.test.ts`, `tests/field-confirmation.test.ts` |
| Governed analysis and dashboard generation | `tests/analysis-engine.test.ts`, `tests/bi-workflow.test.ts`, `tests/dashboard-creation-journey.test.ts`, `tests/dashboard-generation.test.ts`, `tests/dashboard-layout.test.ts` |
| Sales, marketing, inventory and operations metrics | `tests/sales-*.test.ts`, `tests/marketing-metrics.test.ts`, `tests/inventory-metrics.test.ts`, `tests/operations-metrics.test.ts` |
| Views, filters, reports and sharing | `tests/views.test.ts`, `tests/dashboard-exploration.test.ts`, `tests/dashboard-sharing.test.ts`, `tests/visual-reports.test.ts`, `tests/view-export.test.ts` |
| Billing and entitlements | `tests/billing.test.ts`, `tests/billing-integration.test.ts`, `tests/paypal-billing.test.ts`, `tests/entitlements.test.ts`, `tests/plan-quotas.test.ts` |
| Connectors and refresh | `tests/connectors.test.ts`, `tests/connectors-integration.test.ts`, `tests/worker-handlers.test.ts`, `tests/worker-retry.test.ts` |
| Monitoring, jobs and recovery | `tests/monitoring-workflow.test.ts`, `tests/watchdog.test.ts`, `tests/dashboard-backup.test.mjs`, `tests/release-infrastructure.test.ts` |

The complete isolated acceptance entry point is documented in `docs/complete-verification.md` and exposed as `npm run verify:complete`. It requires its documented disposable test resources and browser dependencies. This mapping task did not execute that command. A green result must be obtained from the actual current source before claiming current runtime acceptance.

## 12. Known scope and evidence limitations

1. The README states that the full feature migration from the original sales repository remains incomplete. This map describes functionality found in the independent Dashboard repository; it does not certify that every item from the original 375-point product roadmap has been migrated.
2. The source and documentation include different historical baselines and acceptance dates. Historical test results are not automatically evidence for commit `136ae08`.
3. Provider adapters, billing code, release scripts and environment flags do not prove live provider configuration, production deployment or customer acceptance.
4. This is a source review of the product's major workflows and governing services, not a claim that every file and every route has been exhaustively inspected or that the full verification suite was run.
5. Offline desktop operation, PWA installation/offline cache behaviour and cross-delivery equivalence are not yet certified. This document supplies the existing product behaviour against which those methods must be checked.

## 13. Change-control rule for subsequent delivery work

Use this map and the current source as the baseline. Prefer separate delivery infrastructure and shared existing business logic. Before changing an existing application file, identify the exact dependency, the smallest necessary change, affected workflows and regression tests, then obtain approval. Do not silently alter customer-visible behaviour, metric calculations, permissions, billing or entitlements. Production deployment remains the final stage and requires explicit authorization.
