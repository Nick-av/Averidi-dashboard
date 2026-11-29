import {test,after} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {dashboardDb as db} from "../src/server/db";
import {issueDashboardBrowserSession} from "../src/server/browser-session";
import {DASHBOARD_SESSION_COOKIE} from "../src/server/session-cookie";
import {requireWorkspaceRole} from "../src/server/workspace-access";
import {readWorkspaceObject} from "../src/server/workspace-storage";
import {dashboardWorkspaceArtifactKey,writeDashboardObject} from "../src/server/storage";
import {GET as jobsGet} from "../src/app/api/workspaces/[workspaceId]/jobs/route";
import {GET as storagePolicyGet} from "../src/app/api/workspaces/[workspaceId]/storage/policy/route";
import {GET as storageLifecycleGet} from "../src/app/api/workspaces/[workspaceId]/storage/lifecycle/route";
after(()=>db.$disconnect());

test("a signed user cannot cross workspace membership, relational or storage boundaries",async()=>{
 const previous={...process.env},suffix=randomUUID(),issuer="tenant-isolation-fixture",subject="owner-"+suffix;
 const root=await mkdtemp(path.join(tmpdir(),"dashboard-tenant-isolation-"));
 Object.assign(process.env,{DASHBOARD_SESSION_SECRET:"tenant-isolation-test-secret-".repeat(3),DASHBOARD_PUBLIC_ORIGIN:"https://dashboard.test",DASHBOARD_RELEASE_MODE:"GENERAL",DASHBOARD_STORAGE_ROOT:path.join(root,"storage"),DASHBOARD_STORAGE_BACKEND:"local"});
 let user:{id:string}|undefined,ownerB:{id:string}|undefined,workspaceA:{id:string}|undefined,workspaceB:{id:string}|undefined;
 try{
  const userRecord=await db.dashboardUser.create({data:{externalSubject:issuer+"|"+subject}});user=userRecord;
  const ownerRecord=await db.dashboardUser.create({data:{externalSubject:issuer+"|other-"+suffix}});ownerB=ownerRecord;
  const tenantA=await db.dashboardWorkspace.create({data:{name:"Tenant A "+suffix,memberships:{create:{userId:userRecord.id,role:"OWNER"}}}});workspaceA=tenantA;
  const tenantB=await db.dashboardWorkspace.create({data:{name:"Tenant B "+suffix,memberships:{create:{userId:ownerRecord.id,role:"OWNER"}}}});workspaceB=tenantB;
  const datasetB=await db.dashboardDataset.create({data:{workspaceId:tenantB.id,name:"PRIVATE-TENANT-B-DATASET-"+suffix}});
  await db.dashboardView.create({data:{workspaceId:tenantB.id,datasetId:datasetB.id,name:"PRIVATE-TENANT-B-VIEW-"+suffix,definition:{}}});
  await assert.rejects(()=>db.dashboardView.create({data:{workspaceId:tenantA.id,datasetId:datasetB.id,name:"Cross-tenant relation",definition:{}}}));
  const actor={userId:userRecord.id,issuer,subject};
  assert.equal(await requireWorkspaceRole(actor,tenantB.id,"VIEWER"),null);
  const key=dashboardWorkspaceArtifactKey("temporary",tenantB.id,suffix);
  await writeDashboardObject(key,Buffer.from("private tenant B object"));
  await assert.rejects(()=>readWorkspaceObject(actor,tenantB.id,key),/FORBIDDEN/);
  const token=await issueDashboardBrowserSession(actor);
  const request=(path:string)=>new Request("https://dashboard.test/dashboard/app/api/workspaces/"+tenantB.id+path,{headers:{cookie:DASHBOARD_SESSION_COOKIE+"="+token}});
  const context={params:Promise.resolve({workspaceId:tenantB.id})};
  for(const [name,run] of [
   ["jobs",()=>jobsGet(request("/jobs"),context)],
   ["storage policy",()=>storagePolicyGet(request("/storage/policy"),context)],
   ["storage lifecycle",()=>storageLifecycleGet(request("/storage/lifecycle"),context)],
  ] as const){
   const response=await run();
   assert.equal(response.status,403,name+" must reject cross-tenant access");
   const body=await response.text();
   assert.ok(!body.includes(datasetB.name),name+" must not disclose the other tenant's dataset");
   assert.ok(!body.includes("PRIVATE-TENANT-B-VIEW"),name+" must not disclose the other tenant's view");
  }
  assert.equal((await db.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:userRecord.id,workspaceId:tenantA.id}}}))?.role,"OWNER");
  assert.equal(await db.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:userRecord.id,workspaceId:tenantB.id}}}),null);
 }finally{
  const workspaceIds=[workspaceA?.id,workspaceB?.id].filter((id):id is string=>Boolean(id));
  if(workspaceIds.length)await db.dashboardWorkspace.deleteMany({where:{id:{in:workspaceIds}}});
  const userIds=[user?.id,ownerB?.id].filter((id):id is string=>Boolean(id));
  if(userIds.length)await db.dashboardUser.deleteMany({where:{id:{in:userIds}}});
  for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
  Object.assign(process.env,previous);
  await rm(root,{recursive:true,force:true});
 }
});
