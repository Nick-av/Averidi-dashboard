const APP_HOST = "app";

function copyResponseHeaders(source, backendOrigin, appOrigin) {
  const headers = new Headers();
  let externalRedirect = false;
  for (const [name, value] of source.headers) {
    if (name.toLowerCase() === "set-cookie") continue;
    if (name.toLowerCase() === "location") {
      try {
        const location = new URL(value, backendOrigin);
        if (location.origin === backendOrigin) {
          headers.set(name, `${appOrigin}${location.pathname}${location.search}${location.hash}`);
          continue;
        }
        externalRedirect = true;
      } catch { externalRedirect = true; }
      continue;
    }
    headers.append(name, value);
  }
  for (const cookie of source.headers.getSetCookie?.() ?? []) headers.append("set-cookie", cookie);
  return { headers, externalRedirect };
}

/**
 * Bridges the secure, standard Electron application origin to a fixed loopback
 * Next.js listener. It never accepts a destination host from renderer input.
 * The main process rewrites the request origin because the existing production
 * CSRF boundary intentionally accepts HTTPS origins only.
 */
export function createDesktopProtocolHandler({ port, fetchImpl, scheme = "averidi" }) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || typeof fetchImpl !== "function" ||
      typeof scheme !== "string" || !/^[a-z][a-z0-9+.-]*$/.test(scheme)) throw new Error("DESKTOP_SHELL_INVALID_PROTOCOL_CONFIGURATION");
  const backendOrigin = `http://127.0.0.1:${port}`;
  const publicOrigin = `https://127.0.0.1:${port}`;
  const appScheme = scheme + ":";
  const appOrigin = scheme + "://app";

  return async function handle(request) {
    let source;
    try { source = new URL(request.url); } catch { return new Response("Not found", { status: 404 }); }
    if (source.protocol !== appScheme || source.hostname !== APP_HOST || source.username || source.password || source.port || source.hash) {
      return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    }
    if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405, headers: { "cache-control": "no-store" } });
    }

    const target = `${backendOrigin}${source.pathname}${source.search}`;
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("origin");
    headers.delete("referer");
    headers.delete("content-length");
    headers.delete("transfer-encoding");
    headers.set("origin", publicOrigin);
    headers.set("referer", `${publicOrigin}${source.pathname}`);
    headers.set("sec-fetch-site", "same-origin");
    headers.set("x-forwarded-host", `127.0.0.1:${port}`);
    headers.set("x-forwarded-proto", "https");

    const hasBody = !["GET", "HEAD"].includes(request.method);
    let response;
    try {
      response = await fetchImpl(target, {
        method: request.method,
        headers,
        ...(hasBody && request.body ? { body: request.body, duplex: "half" } : {}),
        cache: "no-store",
        credentials: "omit",
        redirect: "manual"
      });
    } catch {
      return new Response("Averidi Dashboard local service is unavailable.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }

    const { headers: responseHeaders, externalRedirect } = copyResponseHeaders(response, backendOrigin, appOrigin);
    if (externalRedirect) {
      return new Response("External navigation is not available inside the desktop shell.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }
    const noBody = ["HEAD"].includes(request.method) || [204, 205, 304].includes(response.status);
    return new Response(noBody ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
  };
}
