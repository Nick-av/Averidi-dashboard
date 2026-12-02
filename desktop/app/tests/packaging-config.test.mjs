import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import config from "../electron-builder.config.cjs";

const appDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function runConfig(overrides = {}) {
  const env = {
    ...process.env,
    AVERIDI_DESKTOP_RELEASE_BUILD: "false",
    AVERIDI_DESKTOP_UPDATE_URL: "",
    AVERIDI_DESKTOP_VERSION: "1.4.2",
    AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY: "",
    AVERIDI_WINDOWS_PUBLISHER_NAME: "",
    WIN_CSC_LINK: "",
    WIN_CSC_KEY_PASSWORD: "",
    CSC_LINK: "",
    CSC_KEY_PASSWORD: "",
    APPLE_API_KEY: "",
    APPLE_API_KEY_ID: "",
    APPLE_API_ISSUER: "",
    ...overrides
  };
  return spawnSync(process.execPath, ["-e", 'const c=require("./electron-builder.config.cjs"); process.stdout.write(JSON.stringify(c.win.publisherName || null))'], {
    cwd: appDirectory, env, encoding: "utf8", windowsHide: true
  });
}

test("desktop installer config defines versioned Windows and macOS installer targets", () => {
  assert.equal(config.extraMetadata.version, process.env.AVERIDI_DESKTOP_VERSION || "0.1.0");
  assert.deepEqual(config.win.target, ["nsis"]);
  assert.deepEqual(config.mac.target, ["dmg", "zip"]);
  assert.equal(config.nsis.oneClick, false);
  assert.equal(config.nsis.perMachine, false);
  assert.equal(config.nsis.allowToChangeInstallationDirectory, true);
  assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  assert.equal(config.appId, "com.averidi.dashboard.desktop");
  assert.equal(config.productName, "Averidi Dashboard");
  assert.deepEqual(config.protocols[0].schemes, ["averidi"]);
  assert.match(config.win.icon, /averidi-dashboard\.ico$/);
  assert.match(config.mac.icon, /averidi-dashboard\.icns$/);
});

test("preview and development installers have separate application and protocol identities", () => {
  for (const [channel, version, suffix, scheme] of [
    ["preview", "1.4.2-rc.1", "preview", "averidi-preview"],
    ["development", "1.4.2-dev.3", "development", "averidi-development"]
  ]) {
    const result = spawnSync(process.execPath, ["-e",
      'const c=require("./electron-builder.config.cjs"); process.stdout.write(JSON.stringify({appId:c.appId,productName:c.productName,scheme:c.protocols[0].schemes[0]}))'
    ], {
      cwd: appDirectory,
      env: { ...process.env, AVERIDI_DESKTOP_CHANNEL: channel, AVERIDI_DESKTOP_VERSION: version,
        AVERIDI_DESKTOP_RELEASE_BUILD: "false", AVERIDI_DESKTOP_UPDATE_URL: "", AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY: "" },
      encoding: "utf8", windowsHide: true
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      appId: "com.averidi.dashboard.desktop." + suffix,
      productName: "Averidi Dashboard " + (channel === "preview" ? "Preview" : "Development"),
      scheme
    });
  }
});

test("signed release config refuses missing update, licence and platform signing credentials", () => {
  const missingFeed = runConfig({ AVERIDI_DESKTOP_RELEASE_BUILD: "true" });
  assert.notEqual(missingFeed.status, 0);
  assert.match(missingFeed.stderr, /AVERIDI_DESKTOP_UPDATE_URL/);

  const base = {
    AVERIDI_DESKTOP_RELEASE_BUILD: "true",
    AVERIDI_DESKTOP_UPDATE_URL: "https://downloads.averidi.com/desktop",
    AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\nplaceholder\n-----END PUBLIC KEY-----"
  };
  const missingSigner = runConfig(base);
  assert.notEqual(missingSigner.status, 0);
  assert.match(missingSigner.stderr, process.platform === "win32" ? /WIN_CSC_LINK/ : /Developer ID signing/);
});

test("Windows signed releases require and embed the exact trusted update publisher", () => {
  if (process.platform !== "win32") return;
  const base = {
    AVERIDI_DESKTOP_RELEASE_BUILD: "true",
    AVERIDI_DESKTOP_UPDATE_URL: "https://downloads.averidi.com/desktop",
    AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\nplaceholder\n-----END PUBLIC KEY-----",
    WIN_CSC_LINK: "configured-windows-signing-certificate",
    WIN_CSC_KEY_PASSWORD: "configured-signing-password"
  };
  const missingPublisher = runConfig(base);
  assert.notEqual(missingPublisher.status, 0);
  assert.match(missingPublisher.stderr, /AVERIDI_WINDOWS_PUBLISHER_NAME/);

  const configured = runConfig({ ...base, AVERIDI_WINDOWS_PUBLISHER_NAME: "Averidi Ltd" });
  assert.equal(configured.status, 0, configured.stderr);
  assert.deepEqual(JSON.parse(configured.stdout), ["Averidi Ltd"]);
});

test("desktop installer config rejects malformed version values", () => {
  const result = runConfig({ AVERIDI_DESKTOP_VERSION: "release-latest" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DESKTOP_RELEASE_VERSION_INVALID/);
});
