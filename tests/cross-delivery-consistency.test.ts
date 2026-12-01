import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { prepareDashboardFile } from "../src/engines/ingestion/ingest";
import { analysisConfirmationSchema, analyzeDashboardData, retainedTextFields } from "../src/engines/analysis/pipeline";
import { buildDashboardWidgets } from "../src/engines/visualization/widgets";
import { addDashboardWidget, generateDashboardConfig } from "../src/engines/generation/dashboard-templates";
import { exportDashboardMetricReport } from "../src/engines/reporting/metric-report";
import { crossDeliveryScenario as scenario } from "./fixtures/cross-delivery-scenario";

test("the shared business scenario has identical governed KPIs, widget values, filters and report output", async () => {
  const confirmation = analysisConfirmationSchema.parse({
    confirmedMappings: scenario.mappings.map(([sourceField, canonicalConcept]) => ({ sourceField, canonicalConcept })),
    metricRules: scenario.metricRules("cross-delivery-version")
  });
  const prepared = await prepareDashboardFile({
    bytes: Buffer.from(scenario.csv),
    fileName: "cross-delivery-orders.csv",
    preserveTextFields: retainedTextFields(confirmation)
  });
  assert.equal(prepared.rows[0].id, "001", "numeric-looking identifiers must remain text");

  const analysis = analyzeDashboardData(prepared, "cross-delivery-version", confirmation);
  assert.equal(analysis.quality.status, "PASS");
  const kpis = Object.fromEntries(analysis.outcomes.map(metric => [metric.key, metric.value]));
  assert.deepEqual(
    Object.fromEntries(Object.keys(scenario.expected.kpis).map(key => [key, kpis[key]])),
    scenario.expected.kpis
  );

  let definition = generateDashboardConfig("SALES", analysis.outcomes, "Cross-delivery sales", false, false, false, analysis.dimensions);
  definition = addDashboardWidget(
    definition,
    scenario.widget.metricKey,
    scenario.widget.kind,
    scenario.widget.dimensionField,
    analysis.outcomes,
    ["channel"]
  );
  const dashboard = buildDashboardWidgets(definition, prepared, "cross-delivery-version", confirmation, { filters: [], compare: false });
  assert.deepEqual(
    Object.fromEntries(dashboard.widgets.at(-1)!.series.map(point => [point.label, point.value])),
    scenario.expected.channelRevenue
  );

  const filtered = buildDashboardWidgets(definition, prepared, "cross-delivery-version", confirmation, {
    filters: [scenario.webFilter],
    compare: false
  });
  assert.equal(
    filtered.widgets[0].outcome.value,
    scenario.expected.webFilteredRevenue
  );

  const report = exportDashboardMetricReport({
    ...filtered,
    analysisId: "cross-delivery-analysis",
    versionId: "cross-delivery-version",
    sourceChecksum: "cross-delivery-fixture"
  });
  assert.match(report, new RegExp(String(scenario.expected.filteredReportRevenue)));
});

test("hosted browser/PWA and offline desktop acceptance use the same immutable scenario fixture", async () => {
  const [hostedPwa, desktop, hostedWorkflow, desktopWorkflow, browserMatrix, packageJson] = await Promise.all([
    readFile(new URL("../scripts/test-bi-browser.mjs", import.meta.url), "utf8"),
    readFile(new URL("./desktop-functionality.test.ts", import.meta.url), "utf8"),
    readFile(new URL("../.github/workflows/verify.yml", import.meta.url), "utf8"),
    readFile(new URL("../.github/workflows/desktop-platform-acceptance.yml", import.meta.url), "utf8"),
    readFile(new URL("../scripts/test-browser-matrix.mjs", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8")
  ]);
  assert.match(hostedPwa, /crossDeliveryScenario/);
  assert.match(desktop, /crossDeliveryScenario/);
  assert.match(hostedWorkflow, /npm run verify:mobile-accessibility/);
  assert.match(browserMatrix, /chromium[\s\S]*desktop[\s\S]*chromium[\s\S]*tablet[\s\S]*chromium[\s\S]*mobile[\s\S]*firefox[\s\S]*webkit/);
  assert.equal(JSON.parse(packageJson).scripts["verify:mobile-accessibility"], "npm run test:browser-matrix");
  assert.match(desktopWorkflow, /test:desktop-functionality/);
});

test("the installed PWA deliberately uses the hosted API and never substitutes offline dashboard processing", async () => {
  const [manifest, connectivity, transport, worker] = await Promise.all([
    readFile(new URL("../src/app/manifest.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/components/pwa/PwaConnectivityStatus.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/dashboard-authenticated-fetch.ts", import.meta.url), "utf8"),
    readFile(new URL("../public/dashboard/app/sw.js", import.meta.url), "utf8")
  ]);
  assert.match(manifest, /display:\s*"standalone"/);
  assert.match(manifest, /start_url:\s*"\.\//);
  assert.match(manifest, /scope:\s*"\.\//);
  assert.match(connectivity, /\/dashboard\/app\/api\/health\/ready/);
  assert.match(transport, /averidi:request-interrupted/);
  assert.match(worker, /All APIs, authenticated\/dynamic documents, customer data and mutations/);
  assert.doesNotMatch(worker, /BackgroundSync|sync\.register|indexedDB|localStorage|sessionStorage/);
});
