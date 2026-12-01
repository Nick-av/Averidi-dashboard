"use strict";

const packageJson = require("./package.json");
const { validateUpdateFeedUrl } = require("./update-feed.cjs");

const releaseBuild = process.env.AVERIDI_DESKTOP_RELEASE_BUILD === "true";
const configuredUrl = process.env.AVERIDI_DESKTOP_UPDATE_URL;
const build = structuredClone(packageJson.build);

if (releaseBuild && !configuredUrl) {
  throw new Error("AVERIDI_DESKTOP_UPDATE_URL is required for a signed desktop release.");
}
if (configuredUrl && !releaseBuild) {\n  throw new Error("AVERIDI_DESKTOP_RELEASE_BUILD=true is required when configuring a customer update feed.");\n}\nif (configuredUrl) {
  build.publish = [{
    provider: "generic",
    url: validateUpdateFeedUrl(configuredUrl)
  }];
}
if (releaseBuild) build.forceCodeSigning = true;

build.electronUpdaterCompatibility = ">=2.16";
build.win = {
  ...build.win,
  verifyUpdateCodeSignature: true
};

module.exports = build;
