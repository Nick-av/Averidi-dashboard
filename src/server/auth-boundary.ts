import type { VerifiedDashboardActor } from "./workspace-access";
import { extractDashboardSessionCookie, hasDashboardSessionCookie } from "./session-cookie";
import { verifyDashboardBrowserSession } from "./browser-session";

// Dashboard browser identity is owned and verified locally. No external identity
// provider, bearer token, or request-supplied profile can authenticate a user.
async function verifyDashboardRequestActor(request: Request): Promise<VerifiedDashboardActor | null> {
  if (!hasDashboardSessionCookie(request)) return null;
  const session = extractDashboardSessionCookie(request);
  if (!session) return null;
  return verifyDashboardBrowserSession(session);
}

// Permission middleware and route handlers share one verified identity per request.
const requestActors = new WeakMap<Request, Promise<VerifiedDashboardActor | null>>();
export function getAuthenticatedDashboardActor(request: Request): Promise<VerifiedDashboardActor | null> {
  const existing = requestActors.get(request);
  if (existing) return existing;
  const verification = verifyDashboardRequestActor(request);
  requestActors.set(request, verification);
  return verification;
}
