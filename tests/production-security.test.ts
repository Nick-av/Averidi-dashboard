import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dashboardPublicOrigin,dashboardSameOrigin} from "../src/server/request-origin";
import {dashboardSecurityHeaders} from "../src/server/security-headers";
import {dashboardReleaseConfig} from "../src/server/release-gate";

test("production requires one explicit HTTPS origin and rejects ambiguous URL components",()=>{
 const previous={node:process.env.NODE_ENV,origin:process.env.DASHBOARD_PUBLIC_ORIGIN};
 process.env.NODE_ENV="production";delete process.env.DASHBOARD_PUBLIC_ORIGIN;
 try{
  assert.throws(()=>dashboardPublicOrigin(new Request("https://dashboard.example.test")),/must be configured/);
  for(const value of ["http://dashboard.example.test","https://user:pass@dashboard.example.test","https://dashboard.example.test/dashboard/app","https://dashboard.example.test?origin=other","https://dashboard.example.test#fragment"]){
   process.env.DASHBOARD_PUBLIC_ORIGIN=value;
   assert.throws(()=>dashboardPublicOrigin(new Request("https://dashboard.example.test")),/Invalid Dashboard public origin/);
  }
  process.env.DASHBOARD_PUBLIC_ORIGIN="https://dashboard.example.test";
  assert.equal(dashboardPublicOrigin(new Request("https://dashboard.example.test/path")),"https://dashboard.example.test");
 }finally{
  if(previous.node===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous.node;
  if(previous.origin===undefined)delete process.env.DASHBOARD_PUBLIC_ORIGIN;else process.env.DASHBOARD_PUBLIC_ORIGIN=previous.origin;
 }
});

test("production security headers are applied globally and HSTS is production-only",()=>{
 const development=dashboardSecurityHeaders(false),production=dashboardSecurityHeaders(true);
 assert.equal(development.length,1);assert.equal(development[0].source,"/:path*");
 const keys=production[0].headers.map(header=>header.key);
 for(const key of ["X-Content-Type-Options","X-Frame-Options","Referrer-Policy","Permissions-Policy","X-Permitted-Cross-Domain-Policies","Strict-Transport-Security"])assert.ok(keys.includes(key),key);
 assert.equal(development[0].headers.some(header=>header.key==="Strict-Transport-Security"),false);
 assert.equal(production[0].headers.find(header=>header.key==="Strict-Transport-Security")?.value,"max-age=31536000");
 const config=readFileSync("next.config.ts","utf8");
 assert.match(config,/headers:\s*async\s*\(\)\s*=>\s*dashboardSecurityHeaders\(process\.env\.NODE_ENV\s*===\s*"production"\)/);
});

test("same-origin protection remains exact and release defaults remain OFF",()=>{
 const previous={node:process.env.NODE_ENV,origin:process.env.DASHBOARD_PUBLIC_ORIGIN};
 process.env.NODE_ENV="production";process.env.DASHBOARD_PUBLIC_ORIGIN="https://dashboard.example.test";
 try{
  const make=(origin:string|null,site="same-origin")=>new Request("https://dashboard.example.test/dashboard/app/api/workspaces",{method:"POST",headers:{...(origin?{origin}:{}),"sec-fetch-site":site}});
  assert.equal(dashboardSameOrigin(make("https://dashboard.example.test")),true);
  assert.equal(dashboardSameOrigin(make("https://attacker.example.test")),false);
  assert.equal(dashboardSameOrigin(make(null)),false);
  assert.equal(dashboardSameOrigin(make("https://dashboard.example.test","cross-site")),false);
  assert.equal(dashboardReleaseConfig({}).mode,"OFF");
 }finally{
  if(previous.node===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous.node;
  if(previous.origin===undefined)delete process.env.DASHBOARD_PUBLIC_ORIGIN;else process.env.DASHBOARD_PUBLIC_ORIGIN=previous.origin;
 }
});
