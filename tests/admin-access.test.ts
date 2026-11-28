import {test} from "node:test";
import assert from "node:assert/strict";
import {authorizeDashboardAdmin} from "../src/server/admin-access";

test("Dashboard admin denies unsigned requests, customer cookies and workspace-role impersonation",async()=>{
 const previous={DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:process.env.DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED,DASHBOARD_ADMIN_BRIDGE_ENABLED:process.env.DASHBOARD_ADMIN_BRIDGE_ENABLED};
 try{
  process.env.DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED="false";
  process.env.DASHBOARD_ADMIN_BRIDGE_ENABLED="false";
  const request=new Request("https://dashboard.test/api/admin/v1/overview",{
   headers:{"x-dashboard-role":"OWNER","cookie":"__Secure-averidi-dashboard=forged","authorization":"Bearer forged"}
  });
  assert.equal(await authorizeDashboardAdmin(request,"dashboard:read"),null);
  assert.equal(await authorizeDashboardAdmin(request,"dashboard:manage"),null);
 }finally{
  for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
});
