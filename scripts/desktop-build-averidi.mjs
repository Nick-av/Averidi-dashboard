import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktop = path.join(root, "desktop", "app");
const version = process.argv[2] || process.env.AVERIDI_DESKTOP_VERSION || "";
const channel = process.env.AVERIDI_DESKTOP_CHANNEL || "production";
const channelPaths = { production: "/desktop", preview: "/desktop/preview", development: "/desktop/development" };
if (!Object.prototype.hasOwnProperty.call(channelPaths, channel)) throw new Error("DESKTOP_RELEASE_CHANNEL_INVALID");
const publicUrl = process.env.AVERIDI_DESKTOP_UPDATE_URL || "https://downloads.averidi.com" + channelPaths[channel];

function fail(code) { throw new Error(code); }
function run(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", shell: process.platform === "win32" && command.toLowerCase().endsWith(".cmd"), windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) fail("DESKTOP_RELEASE_COMMAND_FAILED_" + command.replace(/[^A-Za-z0-9]/g, "_"));
}
function capture(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", stdio: "pipe", shell: false, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) fail("DESKTOP_RELEASE_COMMAND_FAILED_" + command.replace(/[^A-Za-z0-9]/g, "_"));
  return (result.stdout || "") + "\n" + (result.stderr || "");
}
function requireValue(name) {
  if (!process.env[name]?.trim()) fail("DESKTOP_RELEASE_ENV_REQUIRED_" + name);
  return process.env[name].trim();
}
function verifyWindows(installer, publisher) {
  const script = String.raw`$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath $env:AVERIDI_VERIFY_INSTALLER; if($s.Status -ne 'Valid' -or -not $s.SignerCertificate){throw 'WINDOWS_SIGNATURE_INVALID'}; $c=$s.SignerCertificate; $n=$c.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false); if($env:AVERIDI_EXPECTED_PUBLISHER -ne $c.Subject -and $env:AVERIDI_EXPECTED_PUBLISHER -ne $n -and $env:AVERIDI_EXPECTED_PUBLISHER -ne ('CN='+$n)){throw 'WINDOWS_SIGNER_MISMATCH'}`;
  run("powershell.exe", ["-NoLogo","-NoProfile","-NonInteractive","-Command",script], root, { ...process.env, AVERIDI_EXPECTED_PUBLISHER: publisher, AVERIDI_VERIFY_INSTALLER: installer });
}
async function findAppBundle(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name === "Averidi Dashboard.app") return absolute;
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      const found = await findAppBundle(absolute);
      if (found) return found;
    }
  }
  return null;
}
function verifyMac(appPath, dmgPath, teamId) {
  const identity = capture("codesign", ["-dv","--verbose=4",appPath], root, process.env);
  if (!identity.includes("Identifier=com.averidi.dashboard.desktop") || !identity.includes("TeamIdentifier=" + teamId)) {
    fail("MAC_SIGNER_IDENTITY_MISMATCH");
  }
  run("codesign", ["--verify","--deep","--strict","--verbose=2",appPath], root, process.env);
  run("spctl", ["--assess","--type","execute","--verbose=2",appPath], root, process.env);
  run("xcrun", ["stapler","validate",appPath], root, process.env);
  run("xcrun", ["stapler","validate",dmgPath], root, process.env);
}

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) fail("DESKTOP_RELEASE_VERSION_INVALID");
if ((channel === "production") !== !version.includes("-")) fail("DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH");
const url = new URL(publicUrl);
if (url.protocol !== "https:" || url.hostname !== "downloads.averidi.com" || url.pathname.replace(/\/$/, "") !== channelPaths[channel] || url.search || url.hash || url.username || url.password) {
  fail("DESKTOP_RELEASE_UPDATE_URL_CHANNEL_MISMATCH");
}
if (process.versions.node.split(".")[0] !== "22") fail("DESKTOP_RELEASE_REQUIRES_NODE_22");
if (!((process.platform === "win32" && process.arch === "x64") ||
      (process.platform === "darwin" && ["x64","arm64"].includes(process.arch)))) fail("DESKTOP_RELEASE_UNSUPPORTED_BUILD_HOST");
requireValue("AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY");
if (process.platform === "win32") {
  requireValue("WIN_CSC_LINK"); requireValue("WIN_CSC_KEY_PASSWORD"); requireValue("AVERIDI_WINDOWS_PUBLISHER_NAME");
} else {
  requireValue("CSC_LINK"); requireValue("CSC_KEY_PASSWORD");
  requireValue("AVERIDI_APPLE_TEAM_ID");
  requireValue("APPLE_API_KEY_ID"); requireValue("APPLE_API_ISSUER");
}
const temp = await mkdtemp(path.join(os.tmpdir(), "averidi-desktop-release-"));
try {
  const env = {
    ...process.env,
    DASHBOARD_DATABASE_URL: process.env.DASHBOARD_DATABASE_URL || "postgresql://desktop_build:build-only@127.0.0.1:9/desktop_build?schema=public",
    DASHBOARD_RELEASE_MODE: "OFF",
    DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED: "false",
    DASHBOARD_BILLING_ENABLED: "false",
    DASHBOARD_BILLING_SELF_SERVICE_ENABLED: "false",
    DASHBOARD_DATA_CONNECTORS_ENABLED: "false",
    DASHBOARD_ADMIN_BRIDGE_ENABLED: "false",
    NEXT_TELEMETRY_DISABLED: "1",
    AVERIDI_DESKTOP_RELEASE_BUILD: "true",
    AVERIDI_DESKTOP_VERSION: version,
    AVERIDI_DESKTOP_CHANNEL: channel,
    AVERIDI_DESKTOP_UPDATE_URL: publicUrl,
    CSC_IDENTITY_AUTO_DISCOVERY: "false"
  };
  if (process.platform === "darwin" && process.env.APPLE_API_KEY_CONTENT) {
    const keyFile = path.join(temp, "AuthKey_" + env.APPLE_API_KEY_ID + ".p8");
    await writeFile(keyFile, process.env.APPLE_API_KEY_CONTENT, { mode: 0o600, flag: "wx" });
    env.APPLE_API_KEY = keyFile;
  } else if (process.platform === "darwin") {
    env.APPLE_API_KEY = requireValue("APPLE_API_KEY");
  }
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  run(npm, ["ci","--no-audit","--no-fund"], root, env);
  run(npm, ["run","build"], root, env);
  run(npm, ["ci","--no-audit","--no-fund"], desktop, env);
  run(npm, ["run","pack:release"], desktop, env);
  const fs = await import("node:fs/promises");
  const entries = await fs.readdir(path.join(desktop,"artifacts"), { withFileTypes: true });
  if (process.platform === "win32") {
    const installer = entries.find(x => x.isFile() && x.name === "Averidi-Dashboard-Windows-x64.exe");
    if (!installer) fail("DESKTOP_RELEASE_WINDOWS_INSTALLER_MISSING");
    verifyWindows(path.join(desktop,"artifacts",installer.name), requireValue("AVERIDI_WINDOWS_PUBLISHER_NAME"));
  } else {
    const appPath = await findAppBundle(path.join(desktop,"artifacts"));
    const dmg = entries.find(x => x.isFile() && x.name === "Averidi-Dashboard-macOS-" + process.arch + ".dmg");
    if (!appPath) fail("DESKTOP_RELEASE_MAC_APP_BUNDLE_MISSING");
    if (!dmg) fail("DESKTOP_RELEASE_MAC_DMG_MISSING");
    verifyMac(appPath, path.join(desktop,"artifacts",dmg.name), requireValue("AVERIDI_APPLE_TEAM_ID"));
  }
  process.stdout.write(JSON.stringify({ status:"built-and-signature-verified", version, platform:process.platform, architecture:process.arch, artifacts:path.join(desktop,"artifacts"), updateFeed:publicUrl }) + "\n");
} finally {
  await rm(temp, { recursive:true, force:true });
}
