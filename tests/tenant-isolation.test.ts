import {test,after} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {dashboardDb as db} from "../src/server/db";
import {issueDashboardBrowserSession} from "../src/server/browser-session";
import {DASHBOARD_SESSION_COOKIE} from "../src/server/session-cookie";
import {GET as datasetsGet} from "../src/app/api/workspaces/[workspaceId]/datasets/route";
import {GET as viewsGet} from "../src/app/api/workspaces/[workspaceId]/views/route";
import {GET as jobsGet} from "../src/app/api/workspaces/[workspaceId]/jobs/route";
import {GET as reportsGet} from "../src/app/api/workspaces/[workspaceId]/reports/route";
import {GET as storagePolicyGet} from "../src/app/api/workspaces/[workspaceId]/storage/policy/route";
import {GET as storageLifecycleGet} from "../src/app/api/workspaces/[workspaceId]/storage/lifecycle/route";
after(()=>db.$disconnect());

test("a signed user in one workspace cannot read another tenant's datasets, views, jobs, reports or storage lifecycle",async()=>{
 const previous={...process.env},suffix=randomUUID(),issuer="tenant-isolation-fixture",subject="owner-"+suffix;
 Object.assign(process.env,{DASHBOARD_SESSION_SECRET:"tenant-isolation-test-secret-".repeat(3),DASHBOARD_PUBLIC_ORIGIN:"https://dashboard.test",DASHBOARD_RELEASE_MODE:"GENERAL"});
 const user=await db.dashboardUser.create({data:{externalSubject:issuer+"|"+subject}});
 const ownerB=await db.dashboardUser.create({data:{externalSubject:issuer+"|other-"+suffix}});
 const workspaceA=await db.dashboardWorkspace.create({data:{name:"Tenant A "+suffix,memberships:{create:{userId:user.id,role:"OWNER"}}}});
 const workspaceB=await db.dashboardWorkspace.create({data:{name:"Tenant B "+suffix,memberships:{create:{userId:ownerB.id,role:"OWNER"}}}});
 try{
  const dataset=await db.dashboardDataset.create({data:{workspaceId:workspaceB.id,name:"PRIVATE-TENANT-B-DATASET-"+suffix}});
  await db.dashboardView.create({data:{workspaceId:workspaceB.id,datasetId:dataset.id,name:"PRIVATE-TENANT-B-VIEW-"+suffix,definition:{}}});
  const actor={userId:user.id,issuer,subject};
  const token=await issueDashboardBrowserSession(actor);
  const request=(path:string)=>new Request("https://dashboard.test/dashboard/app/api/workspaces/"+workspaceB.id+path,{headers:{cookie:DASHBOARD_SESSION_COOKIE+"="+token}});
  const context={params:Promise.resolve({workspaceId:workspaceB.id})};
  const checks=[
   ["datasets",()=>datasetsGet(request("/datasets"),context)],
   ["views",()=>viewsGet(request("/views"),context)],
   ["jobs",()=>jobsGet(request("/jobs"),context)],
   ["reports",()=>reportsGet(request("/reports"),context)],
   ["storage policy",()=>storagePolicyGet(request("/storage/policy"),context)],
   ["storage lifecycle",()=>storageLifecycleGet(request("/storage/lifecycle"),context)],
  ] as const;
  for(const [name,run] of checks){
   const response=await run();
   assert.equal(response.status,403,name+" must reject cross-tenant access");
   const body=await response.text();
   assert.ok(!body.includes(dataset.name),name+" must not disclose the other tenant's dataset");
   assert.ok(!body.includes("PRIVATE-TENANT-B-VIEW"),name+" must not disclose the other tenant's view");
  }
  assert.equal((await db.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:user.id,workspaceId:workspaceA.id}}}))?.role,"OWNER");
  assert.equal(await db.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:user.id,workspaceId:workspaceB.id}}}),null);
 }finally{
  await db.dashboardWorkspace.deleteMany({where:{id:{in:[workspaceA.id,workspaceB.id]}}});
  await db.dashboardUser.deleteMany({where:{id:{in:[user.id,ownerB.id]}}});
  for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
  Object.assign(process.env,previous);
 }
});
