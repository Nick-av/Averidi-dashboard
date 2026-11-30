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
import {dashboardStorageKey} from '../src/server/storage';
import {listWorkspaceDatasets} from '../src/features/datasets/service';
import {listWorkspaceViews,updateWorkspaceView} from '../src/features/views/service';
import {listReportDefinitions,saveReportDefinition} from '../src/features/reports/definitions';
import {archiveDatasetForRetention} from '../src/features/storage/lifecycle';
import {disconnectConnector,usableConnectorCredential} from '../src/features/connectors/service';
import {enqueueActorDashboardJob,cancelActorDashboardJob} from '../src/worker/queue';
import {GET as datasetsGet} from '../src/app/api/workspaces/[workspaceId]/datasets/route';
import {GET as datasetProfileGet} from '../src/app/api/workspaces/[workspaceId]/datasets/[datasetId]/versions/[versionId]/profile/route';
import {GET as viewsGet} from '../src/app/api/workspaces/[workspaceId]/views/route';
import {GET as reportsGet} from '../src/app/api/workspaces/[workspaceId]/reports/route';
import {GET as connectorsGet} from '../src/app/api/workspaces/[workspaceId]/connectors/route';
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

test('tenant boundaries isolate datasets, dashboards, reports, uploads, jobs and connector credentials across customer accounts',async()=>{
 const previous={...process.env},suffix=randomUUID(),issuer='tenant-isolation-fixture';
 process.env.DASHBOARD_SESSION_SECRET='tenant-isolation-session-secret-'.repeat(3);
 process.env.DASHBOARD_PUBLIC_ORIGIN='https://dashboard.test';
 const userA=await db.dashboardUser.create({data:{externalSubject:issuer+'|a|'+suffix,email:'a-'+suffix+'@example.test',emailVerifiedAt:new Date()}});
 const userB=await db.dashboardUser.create({data:{externalSubject:issuer+'|b|'+suffix,email:'b-'+suffix+'@example.test',emailVerifiedAt:new Date()}});
 const actorA={userId:userA.id,issuer,subject:'a|'+suffix},actorB={userId:userB.id,issuer,subject:'b|'+suffix};
 const workspaceA=await db.dashboardWorkspace.create({data:{name:'Tenant A '+suffix.slice(0,8)}});
 const workspaceB=await db.dashboardWorkspace.create({data:{name:'Tenant B '+suffix.slice(0,8)}});
 try{
  await db.dashboardMembership.createMany({data:[{workspaceId:workspaceA.id,userId:userA.id,role:'OWNER'},{workspaceId:workspaceB.id,userId:userB.id,role:'OWNER'}]});
  await db.dashboardSubscription.createMany({data:[workspaceA,workspaceB].map(workspace=>({workspaceId:workspace.id,planCode:'STARTER',status:'ACTIVE',currentPeriodEnd:new Date(Date.now()+86400000)}))});
  const sourceA=await db.dashboardDataSource.create({data:{workspaceId:workspaceA.id,name:'Tenant A source',kind:'FILE',status:'CONNECTED'}});
  const sourceB=await db.dashboardDataSource.create({data:{workspaceId:workspaceB.id,name:'Tenant B source',kind:'FILE',status:'CONNECTED'}});
  const datasetA=await db.dashboardDataset.create({data:{workspaceId:workspaceA.id,sourceId:sourceA.id,name:'Tenant A dataset'}});
  const datasetB=await db.dashboardDataset.create({data:{workspaceId:workspaceB.id,sourceId:sourceB.id,name:'Tenant B dataset'}});
  const versionB=await db.dashboardDatasetVersion.create({data:{datasetId:datasetB.id,version:1,status:'PENDING',sourceFormat:'CSV',storageKey:dashboardStorageKey(workspaceB.id,datasetB.id,randomUUID()),fileSize:0n,checksum:'0'.repeat(64),profile:{tenantMarker:'TENANT_B_SECRET'},semantics:{tenantMarker:'TENANT_B_SECRET'}}});
  const viewA=await db.dashboardView.create({data:{workspaceId:workspaceA.id,datasetId:datasetA.id,name:'Tenant A dashboard',definition:{name:'Tenant A dashboard',template:'SALES',templateVersion:1,widgets:[]}}});
  const viewB=await db.dashboardView.create({data:{workspaceId:workspaceB.id,datasetId:datasetB.id,name:'Tenant B dashboard',definition:{name:'Tenant B dashboard',template:'SALES',templateVersion:1,widgets:[]}}});
  const reportB=await db.dashboardReportDefinition.create({data:{workspaceId:workspaceB.id,viewId:viewB.id,name:'Tenant B report',format:'CSV',definition:{}}});
  const jobB=await db.dashboardJob.create({data:{workspaceId:workspaceB.id,kind:'DATASET_PROFILE',payload:{datasetId:datasetB.id,versionId:versionB.id,format:'csv'},idempotencyKey:'tenant_'+suffix.replaceAll('-','')}});
  const connectorB=await db.dashboardConnectorConfiguration.create({data:{workspaceId:workspaceB.id,sourceId:sourceB.id,provider:'GOOGLE_SHEETS',configuration:{},scopes:[],enabled:true}});
  const credentialB=await db.dashboardCredentialReference.create({data:{workspaceId:workspaceB.id,connectorId:connectorB.id,purpose:'ACCESS',secretReference:'fixture-only',encryptedValue:'tenant-b-encrypted-secret',keyVersion:'v1'}});
  const tokenA=await issueDashboardBrowserSession(actorA),tokenB=await issueDashboardBrowserSession(actorB);
  function request(workspaceId:string,token:string){return new Request('https://dashboard.test/dashboard/app/api/workspaces/'+workspaceId+'/datasets',{headers:{cookie:DASHBOARD_SESSION_COOKIE+'='+token,origin:'https://dashboard.test'}});}
  const context=(workspaceId:string)=>({params:Promise.resolve({workspaceId})});
  const checks=[
   datasetsGet,viewsGet,reportsGet,jobsGet,connectorsGet,
  ];
  for(const route of checks){
   assert.equal((await route(request(workspaceB.id,tokenA),context(workspaceB.id))).status,403,'Tenant A must not enter Tenant B route: '+route.name);
   assert.equal((await route(request(workspaceA.id,tokenB),context(workspaceA.id))).status,403,'Tenant B must not enter Tenant A route: '+route.name);
  }
  const profileRequest=(workspaceId:string,token:string)=>request(workspaceId,token);
  assert.equal((await datasetProfileGet(profileRequest(workspaceA.id,tokenA),{params:Promise.resolve({workspaceId:workspaceA.id,datasetId:datasetB.id,versionId:versionB.id})})).status,404,'A foreign uploaded-file version must not be readable by substituting its IDs into the caller workspace.');
  assert.deepEqual((await listWorkspaceDatasets(actorA,workspaceA.id))?.map(item=>item.id),[datasetA.id]);
  assert.deepEqual((await listWorkspaceDatasets(actorB,workspaceB.id))?.map(item=>item.id),[datasetB.id]);
  assert.deepEqual((await listWorkspaceViews(actorA,workspaceA.id))?.map(item=>item.id),[viewA.id]);
  assert.deepEqual((await listWorkspaceViews(actorB,workspaceB.id))?.map(item=>item.id),[viewB.id]);
  assert.equal(await listWorkspaceDatasets(actorA,workspaceB.id),null);
  assert.equal(await listWorkspaceViews(actorA,workspaceB.id),null);
  await assert.rejects(listReportDefinitions(actorA,workspaceB.id),/FORBIDDEN/);
  await assert.rejects(listReportDefinitions(actorB,workspaceA.id),/FORBIDDEN/);
  assert.equal((await updateWorkspaceView(actorA,workspaceA.id,viewB.id,viewA.definition,new Date().toISOString())).error,'FORBIDDEN');
  await assert.rejects(saveReportDefinition(actorA,workspaceA.id,{name:'Attempted foreign report edit',viewId:viewA.id,format:'CSV',definition:{},expectedUpdatedAt:reportB.updatedAt.toISOString()},reportB.id),/REPORT_UNAVAILABLE/);
  assert.equal(await cancelActorDashboardJob(actorA,workspaceA.id,jobB.id),null);
  await assert.rejects(archiveDatasetForRetention(actorA,workspaceA.id,datasetB.id),/DATASET_UNAVAILABLE/);
  await assert.rejects(disconnectConnector(actorA,workspaceA.id,connectorB.id),/CONNECTOR_NOT_FOUND/);
  await assert.rejects(usableConnectorCredential(workspaceA.id,connectorB.id),/CONNECTOR_DISCONNECTED/);
  await assert.rejects(enqueueActorDashboardJob(actorA,workspaceA.id,'DATASET_PROFILE',{datasetId:datasetB.id,versionId:versionB.id,format:'csv'},'cross_tenant_'+suffix.replaceAll('-','')),/DATASET_UNAVAILABLE/);
  assert.equal((await db.dashboardJob.findUniqueOrThrow({where:{id:jobB.id}})).status,'QUEUED','Cross-tenant cancellation must not mutate the foreign job.');
  assert.equal((await db.dashboardCredentialReference.findUniqueOrThrow({where:{id:credentialB.id}})).encryptedValue,'tenant-b-encrypted-secret','Cross-tenant connector operations must not alter credential material.');
  assert.equal((await db.dashboardReportDefinition.findUniqueOrThrow({where:{id:reportB.id}})).name,'Tenant B report');
 }finally{
  await db.dashboardWorkspace.deleteMany({where:{id:{in:[workspaceA.id,workspaceB.id]}}});
  await db.dashboardUser.deleteMany({where:{id:{in:[userA.id,userB.id]}}});
  for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 }
});
