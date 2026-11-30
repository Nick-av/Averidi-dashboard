import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {dashboardSecurityHeaders} from "../src/server/security-headers";

function values(production:boolean){
  const rules=dashboardSecurityHeaders(production);
  assert.equal(rules.length,1);
  assert.equal(rules[0].source,"/:path*");
  return new Map(rules[0].headers.map(({key,value})=>[key,value]));
}

test("Dashboard applies baseline browser security headers to every route",()=>{
  const headers=values(false);
  assert.equal(headers.get("X-Content-Type-Options"),"nosniff");
  assert.equal(headers.get("X-Frame-Options"),"DENY");
  assert.equal(headers.get("Referrer-Policy"),"strict-origin-when-cross-origin");
  assert.equal(headers.get("Permissions-Policy"),"camera=(), microphone=(), geolocation=()");
  assert.equal(headers.get("X-Permitted-Cross-Domain-Policies"),"none");
  assert.equal(headers.has("Strict-Transport-Security"),false);
});

test("HSTS is enabled only for production and does not impose subdomain policy",()=>{
  const headers=values(true);
  assert.equal(headers.get("Strict-Transport-Security"),"max-age=31536000");
  assert.equal(headers.get("Strict-Transport-Security")?.includes("includeSubDomains"),false);
  assert.equal(headers.get("Strict-Transport-Security")?.includes("preload"),false);
});

test("Next.js wires the shared security-header policy and disables the framework banner",()=>{
  const config=readFileSync(new URL("../next.config.ts",import.meta.url),"utf8");
  assert.match(config,/import\s*\{\s*dashboardSecurityHeaders\s*\}\s*from\s*["']\.\/src\/server\/security-headers["']/);
  assert.match(config,/poweredByHeader:\s*false/);
  assert.match(config,/headers:\s*async\s*\(\)\s*=>\s*dashboardSecurityHeaders\(process\.env\.NODE_ENV\s*===\s*["']production["']\)/);
});
