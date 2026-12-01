import { NextResponse, type NextRequest } from "next/server";
import {checkDashboardRequestRate} from "./server/rate-limit";
import {DASHBOARD_SESSION_COOKIE} from "./server/session-cookie";
import {dashboardSameOrigin} from "./server/request-origin";
import { dashboardReleaseConfig, isDashboardWorkspaceReleased } from "./server/release-gate";
import { desktopLicenseStatus } from "./server/desktop-license";
import { getAuthenticatedDashboardActor } from "./server/auth-boundary";
import { dashboardTrialForActor } from "./features/subscriptions/entitlements";

/** Gate at the HTTP boundary, not merely by hiding UI controls. */
async function releaseResponse(request:NextRequest) {
  let config;
  try {config=dashboardReleaseConfig();}
  catch {return NextResponse.json({error:"RELEASE_CONFIGURATION_INVALID"},{status:503});}
  const pathname=request.nextUrl.pathname.replace(/^\/dashboard\/app(?=\/|$)/,"");
  if(pathname==="/api/health"||pathname==="/api/health/ready")return NextResponse.next();
  // Public demo accepts only fictional built-in rows and never reads customer state.
  if(pathname==="/demo"&&["GET","HEAD"].includes(request.method))return NextResponse.next();
  if(pathname==="/api/demo/sales"&&request.method==="POST")return NextResponse.next();
  // Public product landing page remains previewable before Dashboard release.
  if(pathname==="/product"&&["GET","HEAD"].includes(request.method))return NextResponse.next();
  // Independent admin API enforces its own signed admin-token authorization.
  // Operational monitoring must remain reachable when customer release is OFF.
  if(pathname.startsWith("/api/admin/v1/"))return NextResponse.next();
  // Discovery has no customer data; resource handlers independently deny while inactive.
  if(pathname.startsWith("/api/integrations/v1/"))return NextResponse.next();
  // Provider verification and its separate OFF-by-default flag remain mandatory.
  if((pathname==="/api/billing/stripe/webhook"||pathname==="/api/billing/paypal/webhook")&&request.method==="POST")return NextResponse.next();
  if((pathname==="/account-erasure"||/^\/api\/account-erasure\/[a-f0-9-]{36}$/.test(pathname))&&["GET","POST"].includes(request.method))return NextResponse.next();
  if(pathname==="/signed-out" && request.method==="GET")return NextResponse.next();
  // Logout must remain possible even while the feature is disabled.
  if(pathname==="/api/auth/logout"||pathname==="/api/auth/logout-all")return NextResponse.next();
  if(pathname==="/api/custom-source-oauth/callback"&&request.method==="GET"&&config.mode!=="OFF")return NextResponse.next();
  if(pathname==="/api/connectors/callback"&&request.method==="GET"&&config.mode!=="OFF")return NextResponse.next();
  // Local sign-in and session endpoints are available in released environments.
  // Customer identity is verified from the Dashboard's own password/session records.
  if((pathname==="/api/auth/refresh" || pathname==="/api/auth/me" || pathname==="/api/auth/login") && config.mode!=="OFF")return NextResponse.next();
  // Credential handlers remain responsible for origin, validation and email checks.
  // Allow authentication in BETA without releasing any additional workspace.
  if(config.mode!=="OFF" && ["/api/auth/signup","/api/auth/password-login","/api/auth/verify","/api/auth/resend-verification","/api/auth/password-reset"].includes(pathname) && request.method==="POST")return NextResponse.next();
  if(config.mode==="OFF")return NextResponse.json({error:"DASHBOARD_NOT_RELEASED"},{status:503});
  if(process.env.DASHBOARD_DESKTOP_MODE==="true") {
    const localAccessPaths = new Set([
      "/desktop-license", "/api/auth/desktop-license",
      "/desktop-setup", "/api/auth/desktop-setup",
      "/desktop-register", "/api/auth/desktop-register",
      "/desktop-recovery", "/api/auth/desktop-recovery",
      "/login", "/api/auth/login", "/api/auth/refresh", "/api/auth/me",
      "/api/auth/logout", "/api/auth/logout-all", "/signed-out"
    ]);
    if(!localAccessPaths.has(pathname)) {
      const licence = desktopLicenseStatus();
      let trialActive = false;
      if(licence.status==="NOT_ACTIVATED") {
        try {
          const actor = await getAuthenticatedDashboardActor(request);
          const trial = actor ? await dashboardTrialForActor(actor) : null;
          trialActive = trial?.active === true;
        } catch { trialActive = false; }
      }
      if(licence.status!=="ACTIVE"&&licence.status!=="OFFLINE_GRACE"&&!trialActive) {
        if(["GET","HEAD"].includes(request.method)&&!pathname.startsWith("/api/")) {
          return NextResponse.redirect(new URL("/dashboard/app/desktop-license",request.url));
        }
        return NextResponse.json({
          error:"DESKTOP_LICENSE_REQUIRED",
          status:licence.status,
          activationPath:"/dashboard/app/desktop-license"
        },{status:402,headers:{"Cache-Control":"no-store"}});
      }
    }
  }
  // The desktop-only first-run account bootstrap is local to the installed app.
  // The route independently enforces the desktop flag and same-origin boundary.
  if(process.env.DASHBOARD_DESKTOP_MODE==="true" &&
    ((pathname==="/desktop-setup"&&request.method==="GET") ||
     (pathname==="/api/auth/desktop-setup"&&["GET","POST"].includes(request.method))))return NextResponse.next();
  if(config.mode==="BETA") {
    if(["/","/studio","/workspaces","/organizations","/settings","/settings/erase","/activity","/login","/signup","/forgot-password","/verify","/reset-password"].includes(pathname) && request.method==="GET")return NextResponse.next();
    if(pathname==="/api/workspaces" && request.method==="GET")return NextResponse.next();
    if(pathname==="/api/invitations/accept" && request.method==="POST")return NextResponse.next();
    // Authenticated organization metadata has no implicit workspace entitlement.
    if(pathname==="/api/account/erasure" && ["GET","POST"].includes(request.method))return NextResponse.next();
    if(pathname==="/api/account/activity" && request.method==="GET")return NextResponse.next();
    if(pathname==="/api/account" || pathname==="/api/organizations" || /^\/api\/organizations\/[^/]+$/.test(pathname) || pathname==="/api/organization-invitations/accept")return NextResponse.next();
    const match=/^\/(?:api\/)?workspaces\/([^/]+)/.exec(pathname);
    if(!match || !isDashboardWorkspaceReleased(safeDecode(match[1]),config))
      return NextResponse.json({error:"DASHBOARD_BETA_RESTRICTED"},{status:403});
  }
  return NextResponse.next();
}
/** Release denial stays authoritative; allowed APIs then share a cross-process request budget. */
export async function proxy(request:NextRequest) {
 const response=await releaseResponse(request);
 if(response.headers.get('x-middleware-next')!=='1')return response;
 // SameSite=Lax is defence in depth; enforce Origin on every unsafe request carrying
 // the host-only browser session, including workspace and account mutations.
 if(request.cookies.has(DASHBOARD_SESSION_COOKIE)&&!["GET","HEAD","OPTIONS"].includes(request.method)){
  try{if(!dashboardSameOrigin(request))return NextResponse.json({error:"CROSS_ORIGIN_REQUEST"},{status:403,headers:{"Cache-Control":"no-store"}});}
  catch{return NextResponse.json({error:"CSRF_PROTECTION_UNAVAILABLE"},{status:503,headers:{"Cache-Control":"no-store"}});}
 }
 const pathname=request.nextUrl.pathname.replace(/^\/dashboard\/app(?=\/|$)/,'');
 try {
  const result=await checkDashboardRequestRate(request,pathname);if(!result)return response;
  const headers={'Cache-Control':'no-store','X-RateLimit-Limit':String(result.limit),'X-RateLimit-Remaining':String(result.remaining),'X-RateLimit-Reset':String(result.reset)};
  if(!result.allowed)return NextResponse.json({error:'RATE_LIMITED'},{status:429,headers:{...headers,'Retry-After':String(result.retryAfter)}});
  for(const [key,value] of Object.entries(headers))response.headers.set(key,value);
  return response;
 }catch {
  // A missing migration, bad configuration or store outage must not silently disable protection.
  return NextResponse.json({error:'REQUEST_PROTECTION_UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'5'}});
 }
}
function safeDecode(value:string):string {
  try {return decodeURIComponent(value);} catch{return "";}
}
export const config={matcher:["/","/demo","/studio/:path*","/organizations/:path*","/settings/:path*","/activity","/account-erasure","/desktop-setup/:path*","/desktop-license/:path*","/desktop-register/:path*","/desktop-recovery/:path*","/login","/signed-out","/workspaces/:path*","/api/:path*"]};
