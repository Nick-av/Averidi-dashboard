"use strict";

function validateUpdateFeedUrl(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("DESKTOP_UPDATE_FEED_URL_REQUIRED");
  let url;
  try { url = new URL(value); } catch { throw new Error("DESKTOP_UPDATE_FEED_URL_INVALID"); }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password ||
      url.search || url.hash || url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "::1") {
    throw new Error("DESKTOP_UPDATE_FEED_MUST_BE_PUBLIC_HTTPS");
  }
  return url.toString().replace(/\/$/, "");
}


const CHANNELS = Object.freeze({
  development: Object.freeze({ path: "/desktop/development", storagePrefix: "desktop/development", prerelease: true }),
  preview: Object.freeze({ path: "/desktop/preview", storagePrefix: "desktop/preview", prerelease: true }),
  // Preserve the existing production feed URL for already-installed customers.
  production: Object.freeze({ path: "/desktop", storagePrefix: "desktop", prerelease: false })
});
function normalizeDesktopChannel(value = "production") {
  if (!Object.prototype.hasOwnProperty.call(CHANNELS, value)) throw new Error("DESKTOP_UPDATE_CHANNEL_INVALID");
  return value;
}
function desktopChannelFromVersion(value) {
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+(?:-(?:dev|rc)\.(?:0|[1-9]\d*))?(?:\+[0-9A-Za-z.-]+)?$/.test(value)) throw new Error("DESKTOP_RELEASE_VERSION_INVALID");
  if (/-dev\./.test(value)) return "development";
  if (/-rc\./.test(value)) return "preview";
  return "production";
}
function desktopChannelAppId(value = "production") {
  const channel = normalizeDesktopChannel(value);
  return channel === "production" ? "com.averidi.dashboard.desktop" : "com.averidi.dashboard.desktop." + channel;
}
function desktopChannelProductName(value = "production") {
  const channel = normalizeDesktopChannel(value);
  return channel === "production" ? "Averidi Dashboard" : "Averidi Dashboard " + channel[0].toUpperCase() + channel.slice(1);
}
function desktopChannelProtocolScheme(value = "production") {
  const channel = normalizeDesktopChannel(value);
  return channel === "production" ? "averidi" : "averidi-" + channel;
}
function desktopChannelConfig(value = "production") {
  const channel = normalizeDesktopChannel(value);
  return Object.freeze({ name: channel, ...CHANNELS[channel], appId: desktopChannelAppId(channel),
    productName: desktopChannelProductName(channel), protocolScheme: desktopChannelProtocolScheme(channel),
    updateUrl: "https://downloads.averidi.com" + CHANNELS[channel].path });
}
function validateDesktopReleaseVersion(value, channel = "production") {
  const normalized = normalizeDesktopChannel(channel);
  if (desktopChannelFromVersion(value) !== normalized) throw new Error("DESKTOP_RELEASE_VERSION_CHANNEL_MISMATCH");
  return value;
}
function validateDesktopUpdateManifestVersions(manifests, channel = "production") {
  if (!Array.isArray(manifests) || manifests.length !== 2) throw new Error("DESKTOP_UPDATE_MANIFEST_INVALID");
  const versions = manifests.map(manifest => {
    if (typeof manifest !== "string") throw new Error("DESKTOP_UPDATE_MANIFEST_INVALID");
    const match = /^version:\s*["']?([^"'\r\n]+)["']?\s*$/m.exec(manifest);
    if (!match) throw new Error("DESKTOP_UPDATE_MANIFEST_VERSION_MISSING");
    return match[1].trim();
  });
  if (versions[0] !== versions[1]) throw new Error("DESKTOP_UPDATE_MANIFEST_VERSION_MISMATCH");
  validateDesktopReleaseVersion(versions[0], channel);
  return versions[0];
}
function validateDesktopChannelFeedUrl(value, channel = "production") {
  const url = new URL(validateUpdateFeedUrl(value));
  const expected = desktopChannelConfig(channel);
  if (url.origin !== "https://downloads.averidi.com" || url.pathname.replace(/\/$/, "") !== expected.path) {
    throw new Error("DESKTOP_UPDATE_FEED_CHANNEL_MISMATCH");
  }
  return url.toString().replace(/\/$/, "");
}

module.exports = {
  validateUpdateFeedUrl, normalizeDesktopChannel, desktopChannelFromVersion,
  desktopChannelAppId, desktopChannelProductName, desktopChannelProtocolScheme,
  desktopChannelConfig, validateDesktopChannelFeedUrl, validateDesktopReleaseVersion,
  validateDesktopUpdateManifestVersions
};
