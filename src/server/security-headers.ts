type DashboardHeader={key:string;value:string};
type DashboardHeaderRule={source:string;headers:DashboardHeader[]};

/** Security headers shared by every Dashboard route and static response. */
export function dashboardSecurityHeaders(production:boolean):DashboardHeaderRule[]{
 const headers:DashboardHeader[]=[
  {key:"X-Content-Type-Options",value:"nosniff"},
  {key:"X-Frame-Options",value:"DENY"},
  {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
  {key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"},
  {key:"X-Permitted-Cross-Domain-Policies",value:"none"},
 ];
 // Do not set HSTS on local HTTP/Codespaces development origins.
 // Deliberately omit includeSubDomains/preload: other Averidi services have
 // separate deployment ownership and must not be changed by Dashboard config.
 if(production)headers.push({key:"Strict-Transport-Security",value:"max-age=31536000"});
 return [{source:"/:path*",headers}];
}
