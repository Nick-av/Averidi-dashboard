import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { createDesktopUpdateManager, hasSecureUpdateFeed } from "../update-manager.mjs";
import { validateUpdateFeedUrl, desktopChannelConfig, desktopChannelFromVersion, validateDesktopChannelFeedUrl, validateDesktopReleaseVersion, validateDesktopUpdateManifestVersions } from "../update-feed.cjs";

function fixture({ packaged = true, feedConfigured = true, dialogResponses = [1], version = "0.9.0" } = {}) {
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => ({ isUpdateAvailable: false, updateInfo: { version: "1.0.0" } });
  updater.downloadUpdate = async () => ["downloaded"];
  updater.quitAndInstall = (...args) => { updater.installArgs = args; };
  const dialogs = [];
  const timers = [];
  const intervals = [];
  const manager = createDesktopUpdateManager({
    app: { isPackaged: packaged, getVersion: () => version },
    autoUpdater: updater,
    dialog: { showMessageBox: async options => {
      dialogs.push(options);
      return { response: dialogResponses.length ? dialogResponses.shift() : 1 };
    } },
    feedConfigured,
    logger: { error() {} },
    setTimeoutImpl: fn => { timers.push(fn); return { unref() {} }; },
    clearTimeoutImpl: () => {},
    setIntervalImpl: fn => { intervals.push(fn); return { unref() {} }; },
    clearIntervalImpl: () => {},
    startupDelayMs: 100,
    checkIntervalMs: 600
  });
  return { updater, dialogs, timers, intervals, manager };
}

test("isolates development, preview and production update feeds", () => {
  assert.equal(desktopChannelConfig("production").updateUrl, "https://downloads.averidi.com/desktop");
  assert.equal(desktopChannelConfig("preview").updateUrl, "https://downloads.averidi.com/desktop/preview");
  assert.equal(desktopChannelConfig("development").updateUrl, "https://downloads.averidi.com/desktop/development");
  assert.equal(desktopChannelConfig("preview").storagePrefix, "desktop/preview");
  assert.equal(desktopChannelConfig("production").appId, "com.averidi.dashboard.desktop");
  assert.equal(desktopChannelConfig("preview").appId, "com.averidi.dashboard.desktop.preview");
  assert.equal(desktopChannelConfig("development").appId, "com.averidi.dashboard.desktop.development");
  assert.equal(desktopChannelConfig("preview").productName, "Averidi Dashboard Preview");
  assert.equal(desktopChannelConfig("development").protocolScheme, "averidi-development");
  assert.equal(desktopChannelFromVersion("1.2.3"), "production");
  assert.equal(desktopChannelFromVersion("1.2.3-rc.1"), "preview");
  assert.equal(desktopChannelFromVersion("1.2.3-dev.4"), "development");
  assert.throws(() => desktopChannelFromVersion("1.2.3-beta.1"), /DESKTOP_RELEASE_VERSION_INVALID/);
  assert.throws(() => desktopChannelConfig("staging"), /DESKTOP_UPDATE_CHANNEL_INVALID/);
  assert.equal(validateDesktopReleaseVersion("1.2.3", "production"), "1.2.3");
  assert.equal(validateDesktopReleaseVersion("1.2.3-rc.1", "preview"), "1.2.3-rc.1");
  assert.equal(validateDesktopReleaseVersion("1.2.3-dev.4", "development"), "1.2.3-dev.4");
  assert.throws(() => validateDesktopReleaseVersion("1.2.3-rc.1", "production"), /DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH/);
  assert.throws(() => validateDesktopReleaseVersion("1.2.3", "preview"), /DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH/);
  assert.throws(() => validateDesktopReleaseVersion("1.2.3-dev.4", "preview"), /DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH/);
  assert.throws(() => validateDesktopReleaseVersion("1.2.3-rc.1", "development"), /DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH/);
  assert.equal(validateDesktopUpdateManifestVersions(["version: 1.2.3", "version: 1.2.3"], "production"), "1.2.3");
  assert.equal(validateDesktopUpdateManifestVersions(["version: 1.2.3-rc.1", "version: 1.2.3-rc.1"], "preview"), "1.2.3-rc.1");
  assert.throws(() => validateDesktopUpdateManifestVersions(["version: 1.2.3", "version: 1.2.4"], "production"), /DESKTOP_UPDATE_MANIFEST_VERSION_MISMATCH/);
  assert.throws(() => validateDesktopUpdateManifestVersions(["version: 1.2.3-rc.1", "version: 1.2.3-rc.1"], "production"), /DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH/);


  assert.equal(validateDesktopChannelFeedUrl("https://downloads.averidi.com/desktop/preview", "preview"),
    "https://downloads.averidi.com/desktop/preview");
  assert.throws(() => validateDesktopChannelFeedUrl("https://downloads.averidi.com/desktop", "preview"),
    /DESKTOP_UPDATE_FEED_CHANNEL_MISMATCH/);
});

test("accepts only HTTPS update feeds without embedded credentials or query tokens", () => {
  assert.equal(validateUpdateFeedUrl("https://updates.example.com/averidi").toString(), "https://updates.example.com/averidi");
  for (const url of [
    "http://updates.example.com/averidi",
    "https://user:pass@updates.example.com/feed",
    "https://updates.example.com/feed?token=secret",
    "https://updates.example.com/feed#latest",
    "https://127.0.0.1/feed",
    "https://[::1]/feed",
    "not-a-url"
  ]) assert.throws(() => validateUpdateFeedUrl(url));
});

test("recognizes only a generic HTTPS feed in packaged app-update.yml", () => {
  const good = "provider: generic\nurl: https://updates.example.com/desktop\n";
  assert.equal(hasSecureUpdateFeed("/resources", () => good), true);
  assert.equal(hasSecureUpdateFeed("/resources", () => "provider: generic\nurl: http://updates.example.com/desktop\n"), false);
  assert.equal(hasSecureUpdateFeed("/resources", () => "provider: github\nurl: https://github.com/owner/repo\n"), false);
  assert.equal(hasSecureUpdateFeed("/resources", () => { throw new Error("missing"); }), false);
});

test("does not run update checks in development or without a configured feed", async () => {
  const development = fixture({ packaged: false });
  assert.equal(development.manager.start(), false);
  assert.equal((await development.manager.checkForUpdates()).status, "disabled");
  const unconfigured = fixture({ feedConfigured: false });
  assert.equal(unconfigured.manager.start(), false);
  assert.equal((await unconfigured.manager.checkForUpdates()).status, "unconfigured");
  assert.equal(unconfigured.dialogs.length, 0);
});

test("checks on startup and periodically without auto-downloading", async () => {
  const f = fixture();
  assert.equal(f.manager.start(), true);
  assert.equal(f.updater.autoDownload, false);
  assert.equal(f.updater.autoInstallOnAppQuit, false);
  assert.equal(f.updater.allowDowngrade, false);
  assert.equal(f.updater.allowPrerelease, false);
  assert.equal(f.timers.length, 1);
  assert.equal(f.intervals.length, 1);
  f.timers[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.manager.getState().status, "current");
  f.manager.stop();
  assert.equal(f.updater.listenerCount("error"), 0);
});

test("enables prerelease updates only for versioned development and preview builds", () => {
  for (const version of ["1.2.0-rc.1", "1.2.0-dev.4"]) {
    const f = fixture({ version });
    f.manager.start();
    assert.equal(f.updater.allowPrerelease, true);
    f.manager.stop();
  }
  const production = fixture({ version: "1.2.0" });
  production.manager.start();
  assert.equal(production.updater.allowPrerelease, false);
  production.manager.stop();
  const productionWithBuildMetadata = fixture({ version: "1.2.0+build-4" });
  productionWithBuildMetadata.manager.start();
  assert.equal(productionWithBuildMetadata.updater.allowPrerelease, false);
  productionWithBuildMetadata.manager.stop();
});

test("manual check reports when the installation is current", async () => {
  const f = fixture();
  await f.manager.checkForUpdates({ interactive: true });
  assert.equal(f.dialogs[0].title, "No updates available");
  assert.equal(f.manager.getState().status, "current");
});

test("downloads only after explicit confirmation and offers restart after verification", async () => {
  const f = fixture({ dialogResponses: [0, 0] });
  f.manager.start();
  f.updater.emit("update-available", { version: "1.1.0" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.manager.getState().status, "downloading");
  f.updater.emit("download-progress", { percent: 47.5 });
  assert.equal(f.manager.getState().percent, 47.5);
  f.updater.emit("update-downloaded", { version: "1.1.0" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.manager.getState().status, "installing");
  assert.deepEqual(f.updater.installArgs, [false, true]);
  f.manager.stop();
});

test("respects a user's decision to postpone an update download", async () => {
  const f = fixture({ dialogResponses: [1] });
  let downloads = 0;
  f.updater.downloadUpdate = async () => { downloads += 1; };
  f.manager.start();
  f.updater.emit("update-available", { version: "1.2.0" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(downloads, 0);
  assert.equal(f.manager.getState().status, "available");
  f.manager.stop();
});

test("reports download failure after the user approves an update", async () => {
  const f = fixture({ dialogResponses: [0, 0] });
  f.updater.downloadUpdate = async () => { throw new Error("checksum mismatch"); };
  f.manager.start();
  f.updater.emit("update-available", { version: "1.3.0" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.manager.getState().status, "error");
  assert.equal(f.dialogs[1].title, "Update download failed");
  f.manager.stop();
});

test("keeps the current installation unchanged when update verification or download fails", async () => {
  const f = fixture();
  f.updater.checkForUpdates = async () => { throw new Error("signature verification failed"); };
  const result = await f.manager.checkForUpdates({ interactive: true });
  assert.equal(result.status, "error");
  assert.match(f.manager.getState().message, /left unchanged/);
  assert.equal(f.dialogs[0].title, "Update check failed");
});

test("release builder requires HTTPS feed and enforces code signing", () => {
  const baseEnv = { ...process.env };
  delete baseEnv.AVERIDI_DESKTOP_UPDATE_URL;
  baseEnv.AVERIDI_DESKTOP_RELEASE_BUILD = "true";
  baseEnv.AVERIDI_DESKTOP_VERSION = "1.0.0";
  baseEnv.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY = "test-public-key";
  const missingFeed = spawnSync(process.execPath, ["-e", "require('./electron-builder.config.cjs')"], {
    cwd: process.cwd(), env: baseEnv, encoding: "utf8"
  });
  assert.notEqual(missingFeed.status, 0);
  assert.match(missingFeed.stderr, /AVERIDI_DESKTOP_UPDATE_URL is required/);

  const unsigned = spawnSync(process.execPath, ["-e", "require('./electron-builder.config.cjs')"], {
    cwd: process.cwd(),
    env: { ...baseEnv, AVERIDI_DESKTOP_RELEASE_BUILD: "false", AVERIDI_DESKTOP_UPDATE_URL: "https://updates.example.com/averidi" },
    encoding: "utf8"
  });
  assert.notEqual(unsigned.status, 0);
  assert.match(unsigned.stderr, /AVERIDI_DESKTOP_RELEASE_BUILD=true is required/);

  const signingEnv = { ...baseEnv, AVERIDI_DESKTOP_UPDATE_URL: "https://downloads.averidi.com/desktop" };
  if (process.platform === "win32") {
    signingEnv.WIN_CSC_LINK = "test-certificate.pfx";
    signingEnv.WIN_CSC_KEY_PASSWORD = "test-password";
    signingEnv.AVERIDI_WINDOWS_PUBLISHER_NAME = "Averidi Test Publisher";
  } else {
    signingEnv.CSC_LINK = "test-certificate.p12";
    signingEnv.CSC_KEY_PASSWORD = "test-password";
    signingEnv.APPLE_API_KEY = "test-api-key.p8";
    signingEnv.APPLE_API_KEY_ID = "TESTKEYID";
    signingEnv.APPLE_API_ISSUER = "test-issuer";
  }
  const configured = spawnSync(process.execPath, ["-e", "const c=require('./electron-builder.config.cjs'); process.stdout.write(JSON.stringify({publish:c.publish,forceCodeSigning:c.forceCodeSigning,verify:c.win.verifyUpdateCodeSignature,publisherName:c.win.publisherName}))"], {
    cwd: process.cwd(),
    env: signingEnv,
    encoding: "utf8"
  });
  assert.equal(configured.status, 0, configured.stderr);
  const result = JSON.parse(configured.stdout);
  assert.equal(result.publish[0].provider, "generic");
  assert.equal(result.publish[0].url, "https://downloads.averidi.com/desktop");
  assert.equal(result.forceCodeSigning, true);
  assert.equal(result.verify, true);
  if (process.platform === "win32") assert.deepEqual(result.publisherName, ["Averidi Test Publisher"]);

  const preview = spawnSync(process.execPath, ["-e", "const c=require('./electron-builder.config.cjs'); process.stdout.write(JSON.stringify({version:c.extraMetadata.version,url:c.publish[0].url}))"], {
    cwd: process.cwd(),
    env: { ...signingEnv, AVERIDI_DESKTOP_CHANNEL: "preview", AVERIDI_DESKTOP_VERSION: "1.0.0-rc.1", AVERIDI_DESKTOP_UPDATE_URL: "https://downloads.averidi.com/desktop/preview" },
    encoding: "utf8"
  });
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(JSON.parse(preview.stdout), { version: "1.0.0-rc.1", url: "https://downloads.averidi.com/desktop/preview" });

  const crossedChannel = spawnSync(process.execPath, ["-e", "require('./electron-builder.config.cjs')"], {
    cwd: process.cwd(),
    env: { ...signingEnv, AVERIDI_DESKTOP_CHANNEL: "preview", AVERIDI_DESKTOP_VERSION: "1.0.0-rc.1", AVERIDI_DESKTOP_UPDATE_URL: "https://downloads.averidi.com/desktop" },
    encoding: "utf8"
  });
  assert.notEqual(crossedChannel.status, 0);
  assert.match(crossedChannel.stderr, /DESKTOP_UPDATE_FEED_CHANNEL_MISMATCH/);

});
