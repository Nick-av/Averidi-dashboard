export type DashboardOidcConfig = Readonly<{
  issuer: string;
  audience: string;
  jwksUrl: string;
}>;

function requireHttpsEndpoint(value: string, field: string, allowQuery: boolean): string {
  if (typeof value !== "string" || value.length > 2048) {
    throw new Error("OIDC_CONFIGURATION_INVALID");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("OIDC_CONFIGURATION_INVALID");
  }

  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.hash ||
    (!allowQuery && url.search)
  ) {
    throw new Error("OIDC_CONFIGURATION_INVALID");
  }

  return value;
}

/** Validate fixed, operator-supplied OIDC trust settings before creating a remote JWKS client. */
export function validateDashboardOidcConfig(input: DashboardOidcConfig): DashboardOidcConfig {
  if (!input || typeof input !== "object") {
    throw new Error("OIDC_CONFIGURATION_INVALID");
  }

  const issuer = requireHttpsEndpoint(input.issuer, "issuer", false);
  const jwksUrl = requireHttpsEndpoint(input.jwksUrl, "jwksUrl", true);
  const audience =
    typeof input.audience === "string" ? input.audience.trim() : "";

  if (!audience || audience.length > 256) {
    throw new Error("OIDC_CONFIGURATION_INVALID");
  }

  return Object.freeze({ issuer, audience, jwksUrl });
}
