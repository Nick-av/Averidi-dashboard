import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { startDesktopApplication } from "../desktop/app/orchestrator.mjs";

const root = process.cwd();
const startDesktop = startDesktopApplication as unknown as (options: any) => Promise<any>;

function platformKey() {
  if (process.platform === "win32" && process.arch === "x64") return "windows-x64";
  if (process.platform === "darwin" && process.arch === "x64") return "darwin-x64";
  if (process.platform === "darwin" && process.arch === "arm64") return "darwin-arm64";
  throw new Error("DESKTOP_FUNCTIONALITY_UNSUPPORTED_PLATFORM");
}

function waitFor(description: string, read: () => Promise<unknown>, timeoutMs = 150_000) {
  return (async () => {
    const deadline = Date.now() + timeoutMs;
    let lastError: unknown;
    while (Date.now() < deadline) {
      try {
        const value = await read();
        if (value) return value;
      } catch (error) {
        lastError = error;
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw new Error("DESKTOP_FUNCTIONALITY_TIMEOUT: " + description, { cause: lastError });
  })();
}

test("desktop completes the Dashboard workflow and recovers local data with internet disconnected", {
  timeout: 900_000
}, async () => {
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), "averidi-desktop-functionality-"));
  const previousEnvironment = new Map<string, string | undefined>();
  const rememberAndSet = (name: string, value: string) => {
    if (!previousEnvironment.has(name)) previousEnvironment.set(name, process.env[name]);
    process.env[name] = value;
  };
  let encryptedSecrets: string | undefined;
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString(value: string) {
      encryptedSecrets = value;
      return Buffer.from(value, "utf8");
    },
    decryptString(value: Buffer) {
      const plaintext = value.toString("utf8");
      encryptedSecrets = plaintext;
      return plaintext;
    }
  };
  const key = platformKey();
  const binaryDirectory = path.join(root, "desktop", "app", "node_modules", "@embedded-postgres", key, "native", "bin");
  const backupBinaryDirectory = path.join(root, "desktop", "backup", "tools", key, "bin");
  let runtime: any;
  let databaseUrl = "";
  let backupPath = "";
  let db: typeof import("../src/server/db").dashboardDb | undefined;
  let workspaceId = "";
  let viewId = "";
  let userId = "";
  let viewerId = "";

  const start = async () => {
    runtime = await startDesktop({
      userDataPath: dataRoot,
      runtimeResourceRoot: root,
      applicationRoot: root,
      nodeExecutable: process.execPath,
      binaryDirectory,
      backupBinaryDirectory,
      safeStorage,
      releaseMode: "OFF",
      licensePublicKey: "",
      startDatabase: async (options: any) => {
        const { startLocalPostgres } = await import("../desktop/database/local-postgres.mjs");
        const database = await startLocalPostgres(options);
        databaseUrl = database.databaseUrl;
        return database;
      }
    });
    assert.match(databaseUrl, /^postgres(?:ql)?:\/\/averidi_dashboard:/);
    assert.match(runtime.applicationOrigin, /^averidi:\/\/app\/dashboard\/app\//);
    assert.match(runtime.backendOrigin, /^https:\/\/127\.0\.0\.1:/);
    const localDatabase = new URL(databaseUrl);
    assert.equal(localDatabase.hostname, "127.0.0.1", "offline desktop must use its customer-local database");
    const health = await fetch("http://127.0.0.1:" + runtime.ports.webPort + "/dashboard/app/api/health/ready");
    assert.equal(health.status, 200, await health.clone().text());
    const secrets = encryptedSecrets ? JSON.parse(encryptedSecrets) : null;
    assert.ok(secrets?.sessionSecret, "desktop startup must persist its local session secret through safeStorage");
    rememberAndSet("DASHBOARD_DATABASE_URL", databaseUrl);
    rememberAndSet("DASHBOARD_SESSION_SECRET", secrets.sessionSecret);
    rememberAndSet("DASHBOARD_PUBLIC_ORIGIN", runtime.backendOrigin);
    rememberAndSet("DASHBOARD_STORAGE_BACKEND", "local");
    rememberAndSet("DASHBOARD_STORAGE_ROOT", runtime.directories.storageRoot);
    rememberAndSet("DASHBOARD_DESKTOP_MODE", "true");
    rememberAndSet("DASHBOARD_WORKER_ENABLED", "true");
  };

  try {
    await start();

    // Import application services only after the desktop-owned database URL and
    // local session secret are established. No hosted database is involved.
    const databaseModule = await import("../src/server/db");
    db = databaseModule.dashboardDb;
    const [
      datasets,
      analysisService,
      analysisViews,
      viewService,
      sessions,
      uploadRoute,
      generateRoute,
      dataRoute,
      reportRoute
    ] = await Promise.all([
      import("../src/features/datasets/service"),
      import("../src/features/analysis/service"),
      import("../src/features/analysis/views"),
      import("../src/features/views/service"),
      import("../src/server/browser-session"),
      import("../src/app/api/workspaces/[workspaceId]/datasets/[datasetId]/versions/route"),
      import("../src/app/api/workspaces/[workspaceId]/views/generate/route"),
      import("../src/app/api/workspaces/[workspaceId]/views/[viewId]/data/route"),
      import("../src/app/api/workspaces/[workspaceId]/views/[viewId]/report/route")
    ]);

    const user = await db.dashboardUser.create({
      data: { externalSubject: "desktop-functionality|" + randomUUID() }
    });
    const viewer = await db.dashboardUser.create({
      data: { externalSubject: "desktop-functionality-viewer|" + randomUUID() }
    });
    userId = user.id;
    viewerId = viewer.id;
    await db.dashboardUser.update({
      where: { id: userId },
      data: { externalSubject: "desktop-functionality|" + userId }
    });
    const workspace = await db.dashboardWorkspace.create({ data: { name: "Desktop acceptance workflow" } });
    workspaceId = workspace.id;
    const otherWorkspace = await db.dashboardWorkspace.create({ data: { name: "Isolated other workspace" } });
    const actor = { userId, issuer: "desktop-functionality", subject: userId };
    const reader = { userId: viewerId, issuer: "desktop-functionality", subject: viewerId };

    await db.dashboardMembership.createMany({
      data: [
        { userId, workspaceId, role: "OWNER" },
        { userId: viewerId, workspaceId, role: "VIEWER" }
      ]
    });
    await db.dashboardSubscription.create({
      data: { workspaceId, planCode: "STARTER", status: "ACTIVE", currentPeriodEnd: new Date(Date.now() + 86_400_000) }
    });

    const session = await sessions.issueDashboardBrowserSession(actor);
    const cookie = "__Secure-averidi-dashboard=" + session;
    const apiRequest = (route: string, body: unknown) => new Request(
      runtime!.backendOrigin + "/dashboard/app/api/workspaces/" + workspaceId + route,
      {
        method: "POST",
        headers: { cookie, origin: runtime!.backendOrigin, "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }
    );

    // Upload through the same API route used by the desktop UI.
    const created = await datasets.createWorkspaceDataset(actor, workspaceId, "Desktop orders");
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("DESKTOP_FUNCTIONALITY_DATASET_CREATE_FAILED");
    const datasetId = created.dataset.id;
    const params = { params: Promise.resolve({ workspaceId, datasetId }) };
    const csv = [
      "id,amount,cost,day,channel",
      "001,50,20,2026-01-01,Shop",
      "002,100,40,2026-01-02,Web",
      "003,200,80,2026-01-03,Web",
      ""
    ].join("\n");
    const form = new FormData();
    form.set("file", new File([csv], "orders.csv", { type: "text/csv" }));
    const uploadRequest = new Request(
      runtime.backendOrigin + "/dashboard/app/api/workspaces/" + workspaceId + "/datasets/" + datasetId + "/versions",
      { method: "POST", headers: { cookie, origin: runtime.backendOrigin }, body: form }
    );
    const uploaded = await uploadRoute.POST(uploadRequest, params);
    assert.equal(uploaded.status, 202, await uploaded.clone().text());
    const versionId = (await uploaded.json()).version.id as string;

    // The desktop worker, not a test-side one-shot processor, must profile the upload.
    await waitFor("local worker to finish upload profiling", async () => {
      const version = await db!.dashboardDatasetVersion.findUnique({ where: { id: versionId } });
      return version?.status === "READY" ? version : null;
    });

    await assert.rejects(
      analysisService.requestDatasetAnalysis(actor, workspaceId, datasetId, versionId),
      /CONFIRMATION_REQUIRED/
    );
    const mappings = [
      ["id", "ORDER"],
      ["amount", "REVENUE"],
      ["cost", "COST"],
      ["day", "TIME"],
      ["channel", "CHANNEL"]
    ].map(([sourceField, canonicalConcept]) => ({ sourceField, canonicalConcept }));
    assert.equal(
      (await datasets.confirmWorkspaceDatasetFields(actor, workspaceId, datasetId, { versionId, mappings })).ok,
      true
    );
    const rules = {
      versionId,
      grain: "ORDER",
      currency: "USD",
      currencyMode: "SINGLE",
      revenueBasis: "NET",
      costBasis: "COGS",
      refundsIncluded: true,
      discountsIncluded: true,
      taxIncluded: false,
      shippingIncluded: false,
      cancellationTreatment: "ALREADY_EXCLUDED",
      returnTreatment: "ALREADY_NETTED",
      timezone: "America/New_York"
    };
    assert.equal(
      (await datasets.confirmWorkspaceDatasetMetricRules(actor, workspaceId, datasetId, rules)).ok,
      true
    );

    await analysisService.requestDatasetAnalysis(actor, workspaceId, datasetId, versionId);
    const analysis = await waitFor("local worker to calculate and publish dashboard metrics", async () => {
      const result = await analysisService.readDatasetAnalysis(actor, workspaceId, datasetId);
      return result.analysis?.outcomes?.length ? result.analysis : null;
    }) as Awaited<ReturnType<typeof analysisService.readDatasetAnalysis>>["analysis"];
    assert.ok(analysis?.outcomes?.length);
    const metricValues = Object.fromEntries(analysis.outcomes!.map(metric => [metric.key, metric.value]));
    assert.equal(metricValues.REVENUE, 350);
    assert.equal(metricValues.COST, 140);
    assert.equal(metricValues.PROFIT, 210);
    assert.equal(metricValues.GROSS_MARGIN, 0.6);
    assert.equal(metricValues.ORDERS, 3);

    // Generate and edit a dashboard through the existing governed services.
    const generated = await generateRoute.POST(
      apiRequest("/views/generate", { datasetId, analysisId: analysis.id, template: "SALES" }),
      { params: Promise.resolve({ workspaceId }) }
    );
    assert.equal(generated.status, 200, await generated.clone().text());
    const view = (await generated.json()).view;
    viewId = view.id;
    const definition = view.definition as import("../src/engines/generation/dashboard-templates").DashboardConfig;
    definition.widgets.push({
      id: "desktop-acceptance-channel",
      kind: "BAR",
      metricKey: "REVENUE",
      title: "Revenue by channel",
      visible: true,
      order: definition.widgets.length,
      dimensionField: "channel"
    });
    const saved = await viewService.updateWorkspaceView(actor, workspaceId, viewId, definition, view.updatedAt);
    assert.equal(saved.ok, true);

    const dashboard = await analysisViews.readWorkspaceDashboardData(actor, workspaceId, viewId, {});
    assert.equal(dashboard.widgets[0].outcome.value, 350);
    assert.deepEqual(dashboard.widgets.at(-1)?.series.map(point => point.value), [50, 300]);
    const filtered = await dataRoute.POST(
      apiRequest("/views/" + viewId + "/data", { filters: [{ type: "CATEGORY", field: "channel", value: "Web" }] }),
      { params: Promise.resolve({ workspaceId, viewId }) }
    );
    assert.equal(filtered.status, 200);
    assert.equal((await filtered.json()).widgets[0].outcome.value, 300);
    const report = await reportRoute.POST(
      apiRequest("/views/" + viewId + "/report", {}),
      { params: Promise.resolve({ workspaceId, viewId }) }
    );
    assert.equal(report.status, 200);
    assert.match(await report.text(), /350/);

    // Verify the local workspace authorization boundary and reject cross-tenant access.
    await assert.rejects(
      analysisViews.generateWorkspaceDashboard(reader, workspaceId, { datasetId, analysisId: analysis.id, template: "SALES" }),
      /FORBIDDEN/
    );
    await assert.rejects(analysisService.readDatasetAnalysis(actor, otherWorkspace.id, datasetId), /FORBIDDEN/);
    const unauthorized = await dataRoute.POST(
      new Request(runtime.backendOrigin, { method: "POST", body: "{}" }),
      { params: Promise.resolve({ workspaceId, viewId }) }
    );
    assert.equal(unauthorized.status, 403);
    const crossOrigin = await dataRoute.POST(
      new Request(runtime.backendOrigin, {
        method: "POST",
        headers: { origin: "https://untrusted.invalid", cookie, "Content-Type": "application/json" },
        body: "{}"
      }),
      { params: Promise.resolve({ workspaceId, viewId }) }
    );
    assert.equal(crossOrigin.status, 403);

    // Ensure edits and generated records are actually stored in the local DB.
    const persistedView = await db.dashboardView.findUniqueOrThrow({ where: { id: viewId } });
    assert.equal(persistedView.name, view.name);
    assert.equal(persistedView.datasetId, datasetId);
    const uploadedVersion = await db.dashboardDatasetVersion.findUniqueOrThrow({
      where: { id: versionId },
      select: { storageKey: true }
    });
    const expectedStorageRoot = path.resolve(runtime.directories.storageRoot);
    const uploadedObjectPath = path.resolve(expectedStorageRoot, uploadedVersion.storageKey);
    assert.ok(uploadedObjectPath.startsWith(expectedStorageRoot + path.sep), "uploaded object must remain inside the local storage root");
    // Create and inspect an encrypted local backup while internet egress is blocked.
    // Restore it after deliberately changing a persisted record, proving recovery
    // returns both the database and customer-local uploaded files to the backup state.
    const { createDesktopBackupKey } = await import("../desktop/backup/recovery.mjs");
    const backupKey = createDesktopBackupKey();
    backupPath = path.join(os.tmpdir(), "averidi-desktop-offline-backup-" + randomUUID());
    const backup = await runtime.createBackup(backupPath, backupKey);
    assert.equal(backup.status, "COMPLETE");
    const inspectedBackup = await runtime.inspectBackup(backupPath, backupKey);
    assert.equal(inspectedBackup.postgresMajor, "18");
    assert.ok(inspectedBackup.storageObjects > 0, "offline backup must include uploaded customer files");
    await db.dashboardView.update({
      where: { id: viewId },
      data: { name: "Changed after offline backup" }
    });
    await db.$disconnect();
    db = undefined;

    const recovery = await runtime.restoreBackup(backupPath, backupKey);
    assert.equal(recovery.status, "RESTORED");
    const { PrismaClient } = await import("@prisma/client");
    const recovered = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      const recoveredView = await recovered.dashboardView.findUnique({ where: { id: viewId } });
      assert.ok(recoveredView, "offline recovery must restore the dashboard record");
      assert.equal(recoveredView.name, view.name, "offline recovery must restore the backed-up dashboard state");
      const recoveredVersion = await recovered.dashboardDatasetVersion.findUniqueOrThrow({
        where: { id: versionId },
        select: { storageKey: true }
      });
      const recoveredObject = await stat(path.join(runtime.directories.storageRoot, recoveredVersion.storageKey));
      assert.ok(recoveredObject.isFile(), "offline recovery must restore uploaded source bytes");
    } finally {
      await recovered.$disconnect();
    }

    await runtime.stop();
    runtime = undefined;

    // Reopen the same customer data directory and prove the recovered database,
    // uploaded source, generated analysis and edited dashboard survive a full restart.
    encryptedSecrets = undefined;
    await start();
    const reopened = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      const restoredWorkspace = await reopened.dashboardWorkspace.findUnique({ where: { id: workspaceId } });
      const restoredVersion = await reopened.dashboardDatasetVersion.findFirst({
        where: { datasetId, status: "READY" }
      });
      const restoredAnalysis = await reopened.dashboardAnalysisRun.findFirst({
        where: { datasetId }
      });
      const restoredView = await reopened.dashboardView.findUnique({ where: { id: viewId } });
      assert.ok(restoredWorkspace, "workspace must persist in the customer-local PostgreSQL database");
      assert.ok(restoredVersion, "uploaded source version must persist after restart");
      assert.ok(restoredAnalysis, "calculated analysis must persist after restart");
      assert.ok(restoredView, "edited dashboard must persist after restart");
      assert.equal(restoredView.datasetId, datasetId);
      const uploadedObject = await stat(path.join(runtime.directories.storageRoot, uploadedVersion.storageKey));
      assert.ok(uploadedObject.isFile(), "uploaded source bytes must remain in customer-local storage after restart");
    } finally {
      await reopened.$disconnect();
    }
  } finally {
    if (db) await db.$disconnect().catch(() => {});
    if (runtime) await runtime.stop().catch(() => {});
    await rm(dataRoot, { recursive: true, force: true });
    if (backupPath) await rm(backupPath, { recursive: true, force: true });
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
