"use strict";

const path = require("node:path");
const packageJson = require("./package.json");
const { validateDesktopChannelFeedUrl } = require("./update-feed.cjs");

const releaseBuild = process.env.AVERIDI_DESKTOP_RELEASE_BUILD === "true";
const configuredUrl = process.env.AVERIDI_DESKTOP_UPDATE_URL;
const channel = process.env.AVERIDI_DESKTOP_CHANNEL || "production";
const version = process.env.AVERIDI_DESKTOP_VERSION || packageJson.version;
const validVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const windowsPublisherName = process.env.AVERIDI_WINDOWS_PUBLISHER_NAME?.trim();
const build = structuredClone(packageJson.build);
const iconDirectory = path.join(__dirname, "build", "icons");

if (!validVersion.test(version)) throw new Error("AVERIDI_DESKTOP_VERSION must be a valid semantic version.");
if (!["development", "preview", "production"].includes(channel)) throw new Error("AVERIDI_DESKTOP_CHANNEL_INVALID");
if ((channel === "production") !== !version.includes("-")) throw new Error("DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH");
if (releaseBuild && !process.env.AVERIDI_DESKTOP_VERSION) {
  throw new Error("AVERIDI_DESKTOP_VERSION is required for a signed desktop release.");
}
if (releaseBuild && !configuredUrl) {
  throw new Error("AVERIDI_DESKTOP_UPDATE_URL is required for a signed desktop release.");
}
if (configuredUrl && !releaseBuild) {
  throw new Error("AVERIDI_DESKTOP_RELEASE_BUILD=true is required when configuring a customer update feed.");
}
if (releaseBuild && !process.env.AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY?.trim()) {
  throw new Error("AVERIDI_DESKTOP_LICENSE_PUBLIC_KEY is required for a customer desktop release.");
}

build.extraMetadata = { ...(build.extraMetadata || {}), version };
build.directories = { ...(build.directories || {}), buildResources: "build" };
build.protocols = [{ name: "Averidi Dashboard", schemes: ["averidi"] }];
build.win = {
  ...build.win,
  icon: path.join(iconDirectory, "averidi-dashboard.ico"),
  target: ["nsis"],
  artifactName: "Averidi-Dashboard-Windows-${arch}.${ext}",
  verifyUpdateCodeSignature: true,
  signExts: [".dll", ".node"],
  ...(windowsPublisherName ? { publisherName: [windowsPublisherName] } : {})
};
build.nsis = {
  ...build.nsis,
  oneClick: false,
  perMachine: false,
  allowElevation: false,
  allowToChangeInstallationDirectory: true,
  createDesktopShortcut: true,
  createStartMenuShortcut: true,
  runAfterFinish: true,
  deleteAppDataOnUninstall: false,
  shortcutName: "Averidi Dashboard",
  uninstallDisplayName: "Averidi Dashboard"
};
build.mac = {
  ...build.mac,
  icon: path.join(iconDirectory, "averidi-dashboard.icns"),
  target: ["dmg", "zip"],
  artifactName: "Averidi-Dashboard-macOS-${arch}.${ext}",
  category: "public.app-category.business",
  hardenedRuntime: releaseBuild,
  gatekeeperAssess: releaseBuild,
  entitlements: path.join(__dirname, "build", "entitlements.mac.plist"),
  entitlementsInherit: path.join(__dirname, "build", "entitlements.mac.inherit.plist"),
  notarize: releaseBuild
};
build.dmg = {
  ...(build.dmg || {}),
  sign: releaseBuild,
  title: "Averidi Dashboard",
  contents: [
    { x: 130, y: 220, type: "file" },
    { x: 410, y: 220, type: "link", path: "/Applications" }
  ]
};

if (process.platform === "win32") {
  if (releaseBuild && (!process.env.WIN_CSC_LINK || !process.env.WIN_CSC_KEY_PASSWORD)) {
    throw new Error("WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD are required for signed Windows installers.");
  }
  if (releaseBuild && !windowsPublisherName) {
    throw new Error("AVERIDI_WINDOWS_PUBLISHER_NAME is required to verify signed Windows updates.");
  }
  if (releaseBuild) build.forceCodeSigning = true;
}
if (process.platform === "darwin") {
  if (releaseBuild && (!process.env.CSC_LINK || !process.env.CSC_KEY_PASSWORD ||
      !process.env.APPLE_API_KEY || !process.env.APPLE_API_KEY_ID || !process.env.APPLE_API_ISSUER)) {
    throw new Error("Developer ID signing and App Store Connect API credentials are required for signed macOS installers.");
  }
  if (releaseBuild) build.forceCodeSigning = true;
  else {
    build.mac.identity = null;
    build.mac.hardenedRuntime = false;
    build.mac.gatekeeperAssess = false;
    build.mac.notarize = false;
    build.dmg.sign = false;
  }
}
if (process.platform !== "win32" && process.platform !== "darwin") {
  throw new Error("Desktop installers are supported only on Windows x64 and macOS x64/arm64.");
}

if (configuredUrl) {
  build.publish = [{
    provider: "generic",
    url: validateDesktopChannelFeedUrl(configuredUrl, channel)
  }];
}

build.electronUpdaterCompatibility = ">=2.16";
module.exports = build;
