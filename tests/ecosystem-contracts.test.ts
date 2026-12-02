import {test,after} from 'node:test';
import {dashboardDb as rateLimitDb} from '../src/server/db';
after(()=>rateLimitDb.$disconnect());
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {EXTERNAL_AVERIDI_INTEGRATION_ENABLED,externalIdentitySchema,subscriptionSummarySchema,navigationSchema,dashboardEventSchema} from '../src/contracts/integration';
import {adminOperationCatalog} from '../src/contracts/administration';
import {dashboardContractArtifacts,dashboardContractManifest} from '../src/contracts/manifest';
import {createDashboardContractClient} from '../src/features/ecosystem/client';
import {createEcosystemApi} from '../src/features/ecosystem/api';
import {GET as discovery} from '../src/app/api/integrations/v1/contracts/route';
import {GET as productionSubscription} from '../src/app/api/integrations/v1/workspaces/[workspaceId]/subscription/route';
import {verifyDashboardAdminBridgeToken} from '../src/server/admin-bridge';
import {NextRequest} from 'next/server';
import {proxy} from '../src/proxy';

test('v1 identities and subscription summaries reject ambiguity and foreign billing authority',()=>{
 assert.equal(externalIdentitySchema.safeParse({issuer:'https://identity.test',subject:'stable-subject'}).success,true);
 for(const issuer of ['http://identity.test','https://user:pass@identity.test','https://identity.test/?token=secret'])assert.equal(externalIdentitySchema.safeParse({issuer,subject:'customer'}).success,false);
 assert.equal(externalIdentitySchema.safeParse({issuer:'https://identity.test',subject:'customer',email:'not-an-identity-key@test'}).success,false);
 const base={contractVersion:'1.0',product:'averidi-dashboard',workspaceId:'workspace_1',subscription:{active:true,planCode:'DASHBOARD_PRO',checkedAt:new Date().toISOString()},status:'ACTIVE',currentPeriodEnd:new Date(Date.now()+86400000).toISOString()};
 assert.equal(subscriptionSummarySchema.safeParse(base).success,true);
 for(const v of [{...base,product:'averidi-analyst'},{...base,currentPeriodEnd:null},{...base,status:'CANCELED'},{...base,externalCustomerId:'cus_foreign'},{...base,contractVersion:'2.0'}])assert.equal(subscriptionSummarySchema.safeParse(v).success,false);
});
test('navigation and events cannot escape or silently switch the authorized workspace',()=>{
 const nav={contractVersion:'1.0',product:'averidi-dashboard',workspaceId:'workspace_1',links:{workspaces:'/dashboard/app/workspaces',studio:'/dashboard/app/workspaces/workspace_1/studio',login:'/dashboard/app/api/auth/login'}};
 assert.equal(navigationSchema.safeParse(nav).success,true);
 for(const studio of ['https://evil.test','//evil.test','/dashboard/app/workspaces/workspace_2/studio','/dashboard/app/workspaces/../studio','/dashboard/app/api/auth/login'])assert.equal(navigationSchema.safeParse({...nav,links:{...nav.links,studio}}).success,false);
 assert.equal(dashboardEventSchema.safeParse({contractVersion:'1.0',product:'averidi-dashboard',eventId:crypto.randomUUID(),workspaceId:'workspace_1',occurredAt:new Date().toISOString(),type:'dashboard.workspace.changed.v1',data:{name:'Workspace',token:'secret'}}).success,false);
});
test('generated JSON Schema remains identical to the runtime Zod validators',async()=>{
 const artifacts=dashboardContractArtifacts();
 assert.deepEqual(JSON.parse(await readFile('contracts/v1/schemas.json','utf8')),artifacts.schemas);
 assert.equal(Object.keys(artifacts.schemas.$defs).length,18);
});
test('native contract manifest preserves security, operation, request, response and integration metadata',()=>{
 const manifest=dashboardContractManifest;
 assert.equal(manifest.enabled,false);
 assert.equal(manifest.contractVersion,'1.0');
 assert.equal(manifest.canonicalOrigin,'https://www.averidi.com');
 assert.equal(manifest.applicationBasePath,'/dashboard/app');
 assert.equal(manifest.securitySchemes.ecosystemBearer.maximumTokenLifetimeSeconds,300);
 assert.equal(manifest.securitySchemes.ecosystemBearer.workspaceAllowlistRequired,true);
 assert.deepEqual(manifest.securitySchemes.adminBearer.permissions,['dashboard:read','dashboard:manage']);
 assert.equal(manifest.operations.integration.length,2);
 const subscription=manifest.operations.integration.find(x=>x.operationId==='readDashboardSubscription')!;
 assert.equal(subscription.requiredPermission,'dashboard:subscription:read');
 assert.equal(subscription.responses['200'].schema,'SubscriptionSummary');
 assert.ok(subscription.responses['401']&&subscription.responses['403']&&subscription.responses['503']);
 const admin=manifest.operations.administration;
 assert.equal(admin.length,adminOperationCatalog.reduce((n,x)=>n+Object.keys(x.methods).length,0));
 const update=admin.find(x=>x.path==='/api/admin/v1/workspaces/{workspaceId}'&&x.method==='PATCH')!;
 assert.equal(update.security,'adminBearer');
 assert.equal(update.requiredPermission,'dashboard:manage');
 assert.equal(update.requestSchema,'WorkspaceRename');
 assert.ok(update.parameters.some(x=>x.in==='path'&&x.name==='workspaceId'&&x.required));
 const list=admin.find(x=>x.path==='/api/admin/v1/workspaces'&&x.method==='GET')!;
 assert.ok(list.parameters.some(x=>x.name==='limit'&&x.in==='query'));
 assert.ok(list.parameters.some(x=>x.name==='cursor'&&x.in==='query'));
 assert.ok(manifest.eventContract.receiverRequirements.length>=5);
 assert.ok(manifest.identityRequirements.length>=5);
 assert.ok(manifest.runtimeInvariants.length>=4);
});
test('discovery endpoint exposes the native manifest but remains disabled and non-cacheable',async()=>{
 const response=discovery(),body=await response.json(),artifacts=dashboardContractArtifacts();
 assert.equal(body.enabled,false);
 assert.equal(body.contractVersion,'1.0');
 assert.deepEqual(body.schemas,artifacts.schemas);
 assert.deepEqual(body.manifest,artifacts.manifest);
 assert.match(response.headers.get('cache-control')!,/no-store/);
 assert.equal(response.headers.get('x-dashboard-contract-version'),'1.0');
});
test('machine-readable administrative operations cover every implemented route and method',async()=>{
 const actual:string[]=[];
 async function walk(folder:string){for(const item of await readdir(folder,{withFileTypes:true})){const file=path.join(folder,item.name);if(item.isDirectory())await walk(file);else if(item.name==='route.ts'){const source=await readFile(file,'utf8'),url='/api/admin/v1/'+path.relative('src/app/api/admin/v1',path.dirname(file)).split(path.sep).map(p=>p.replace(/^\[(.+)\]$/,'{$1}')).join('/');for(const [,method] of source.matchAll(/export (?:async )?function (GET|PUT|POST|PATCH|DELETE)\(/g))actual.push(method+' '+url);}}}
 await walk('src/app/api/admin/v1');
 const expected=adminOperationCatalog.flatMap(op=>Object.keys(op.methods).map(method=>method.toUpperCase()+' '+op.path));assert.deepEqual(actual.sort(),expected.sort());
 const described=dashboardContractManifest.operations.administration.map(op=>op.method+' '+op.path).sort();
 assert.deepEqual(described,expected.sort());
});
test('production integration gates run before credentials, identity, database and network access',async()=>{
 assert.equal(EXTERNAL_AVERIDI_INTEGRATION_ENABLED,false);
 let calls=0;
 const client=createDashboardContractClient({origin:'invalid origin intentionally unused',token:async()=>{calls++;throw Error('unexpected credentials');},transport:(async()=>{calls++;throw Error('unexpected network');}) as typeof fetch});
 await assert.rejects(client.subscription('workspace_1'),/INTEGRATIONS_INACTIVE/);assert.equal(calls,0);
 const never=async()=>{calls++;throw Error('unexpected dependency');};
 const api=createEcosystemApi({active:()=>false,verify:never,released:()=>{calls++;return true;},subscription:never,navigation:never});
 assert.equal((await api(new Request('https://dashboard.test/api'),'workspace_1','subscription')).status,503);assert.equal(calls,0);
 const original={...process.env};Object.assign(process.env,{DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'true',DASHBOARD_ADMIN_BRIDGE_ENABLED:'true',DASHBOARD_RELEASE_MODE:'OFF'});
 try{
  const response=await productionSubscription(new Request('https://dashboard.test/api',{headers:{authorization:'Bearer forged',cookie:'website_session=forged'}}),{params:Promise.resolve({workspaceId:'workspace_1'})});assert.equal(response.status,503);assert.equal((await response.json()).error,'INTEGRATIONS_INACTIVE');assert.equal(await verifyDashboardAdminBridgeToken('forged','dashboard:manage'),null);
  assert.equal((await proxy(new NextRequest('https://dashboard.test/dashboard/app/api/integrations/v1/contracts'))).headers.get('x-middleware-next'),'1');
 }finally{for(const key of Object.keys(process.env))if(!(key in original))delete process.env[key];Object.assign(process.env,original);}
});
