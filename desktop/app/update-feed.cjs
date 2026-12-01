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

module.exports = { validateUpdateFeedUrl };
