import {z} from 'zod';
import {workspaceRenameSchema,subscriptionChangeSchema,supportUpdateSchema,configurationChangeSchema,accountErasureRecoverySchema,adminOperationCatalog} from './administration';
import {externalIdentitySchema,dashboardAdminAccessSchema,adminBridgeClaimsSchema,ecosystemClaimsSchema,subscriptionSummarySchema,navigationSchema,dashboardEventSchema,signedEventClaimsSchema,contractErrorSchema} from './integration';
import {planSchema,billingDiscountChangeSchema,bindingSchema,holdSchema,checkoutRecoverySchema} from '../features/billing/contracts';

export const contractSchemas={
 ExternalIdentity:externalIdentitySchema,
 AdminAccess:dashboardAdminAccessSchema,
 AdminBridgeClaims:adminBridgeClaimsSchema,
 EcosystemAccessClaims:ecosystemClaimsSchema,
 SubscriptionSummary:subscriptionSummarySchema,
 Navigation:navigationSchema,
 DashboardEvent:dashboardEventSchema,
 SignedEventClaims:signedEventClaimsSchema,
 ContractError:contractErrorSchema,
 PlanChange:planSchema,
 BillingDiscountChange:billingDiscountChangeSchema,
 BillingBinding:bindingSchema,
 CheckoutRecovery:checkoutRecoverySchema,
 AccessHold:holdSchema,
 WorkspaceRename:workspaceRenameSchema,
 SubscriptionChange:subscriptionChangeSchema,
 SupportUpdate:supportUpdateSchema,
 AccountErasureRecovery:accountErasureRecoverySchema,
 ConfigurationChange:configurationChangeSchema
} as const;

type Parameter={name:string;in:'path'|'query';required?:boolean;description:string;schema:Record<string,unknown>};
type ContractResponse={description:string;schema?:string};
type ContractOperation={
 operationId:string;method:string;path:string;summary:string;security:'ecosystemBearer'|'adminBearer';
 requiredPermission:string;parameters:Parameter[];requestSchema?:string;responses:Record<string,ContractResponse>;
};
const workspaceIdSchema={type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$'};
const workspacePath=(name:string):Parameter=>({name,in:'path',required:true,description:'Dashboard workspace/resource identifier',schema:workspaceIdSchema});
const errorResponses:Record<string,ContractResponse>={
 '400':{description:'Invalid strict contract input',schema:'ContractError'},
 '401':{description:'Missing, invalid or wrong-purpose token',schema:'ContractError'},
 '403':{description:'Insufficient scope or Dashboard membership',schema:'ContractError'},
 '502':{description:'Invalid provider response contract',schema:'ContractError'},
 '503':{description:'Inactive integration, unreleased workspace or unavailable dependency',schema:'ContractError'}
};
const pagePaths=new Set(['/api/admin/v1/workspaces','/api/admin/v1/users','/api/admin/v1/jobs','/api/admin/v1/audit','/api/admin/v1/mutations','/api/admin/v1/account-erasures','/api/admin/v1/connectors','/api/admin/v1/operations','/api/admin/v1/plans','/api/admin/v1/discounts','/api/admin/v1/billing/events','/api/admin/v1/support','/api/admin/v1/workspaces/{workspaceId}/invoices']);
const paginationParameters:Parameter[]=[
 {name:'limit',in:'query',description:'Maximum number of records to return (default 50)',schema:{type:'integer',minimum:1,maximum:100,default:50}},
 {name:'cursor',in:'query',description:'Opaque pagination cursor',schema:{type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$'}}
];
function adminParameters(path:string,method:string):Parameter[]{
 const params:Parameter[]=[...Array.from(path.matchAll(/\{([^}]+)\}/g),m=>workspacePath(m[1]))];
 if(method==='get'&&pagePaths.has(path))params.push(...paginationParameters);
 if(path==='/api/admin/v1/jobs')params.push(
  {name:'workspaceId',in:'query',description:'Restrict jobs to a Dashboard workspace',schema:workspaceIdSchema},
  {name:'status',in:'query',description:'Filter by job lifecycle status',schema:{type:'string',enum:['QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED']}}
 );
 if(path==='/api/admin/v1/workspaces/{workspaceId}/datasets/{datasetId}/diagnostics')params.push({name:'versionId',in:'query',description:'Dataset version to diagnose',schema:workspaceIdSchema});
 if(path==='/api/admin/v1/audit'||path==='/api/admin/v1/mutations')params.push({name:'workspaceId',in:'query',description:'Restrict records to a Dashboard workspace',schema:workspaceIdSchema});
 return params;
}
function operationId(method:string,path:string){
 return (method+'_'+path.replace(/^\/api\//,'').replace(/[^A-Za-z0-9]+(.)/g,(_,c:string)=>c.toUpperCase()).replace(/[^A-Za-z0-9]/g,'')).replace(/^./,c=>c.toLowerCase());
}
const integrationOperations:ContractOperation[]=[
 {operationId:'readDashboardSubscription',method:'GET',path:'/api/integrations/v1/workspaces/{workspaceId}/subscription',summary:'Prepared, inactive Dashboard subscription summary',security:'ecosystemBearer',requiredPermission:'dashboard:subscription:read',parameters:[workspacePath('workspaceId')],responses:{'200':{description:'Dashboard-owned subscription summary',schema:'SubscriptionSummary'},...errorResponses}},
 {operationId:'readDashboardNavigation',method:'GET',path:'/api/integrations/v1/workspaces/{workspaceId}/navigation',summary:'Prepared, inactive Dashboard navigation links',security:'ecosystemBearer',requiredPermission:'dashboard:navigation:read',parameters:[workspacePath('workspaceId')],responses:{'200':{description:'Workspace-qualified Dashboard navigation',schema:'Navigation'},...errorResponses}}
];
const administrationOperations:ContractOperation[]=adminOperationCatalog.flatMap(({path,methods})=>Object.entries(methods).map(([method,requestSchema])=>({
 operationId:operationId(method,path),method:method.toUpperCase(),path,
 summary:'Existing independently authenticated Dashboard administration operation',
 security:'adminBearer',requiredPermission:method==='get'?'dashboard:read':'dashboard:manage',
 parameters:adminParameters(path,method),
 ...(requestSchema?{requestSchema}:{}),
 responses:{
  '200':{description:'Dashboard-owned administrative result'},
  '400':{description:'Invalid input or pagination parameters'},
  '403':{description:'Administrative capability required'},
  '404':{description:'Dashboard resource not found'},
  '409':{description:'Immutable mapping, stale version, provider ownership or resource conflict'}
 }
})));

export const dashboardContractManifest={
 contractVersion:'1.0',
 canonicalOrigin:'https://www.averidi.com',
 applicationBasePath:'/dashboard/app',
 plannedExternalAlias:'/api/dashboard/v1',
 aliasProvisioned:false,
 enabled:false,
 securitySchemes:{
  ecosystemBearer:{type:'HTTP bearer JWT',purpose:'averidi-dashboard-ecosystem-v1',maximumTokenLifetimeSeconds:300,workspaceAllowlistRequired:true},
  adminBearer:{type:'HTTP bearer JWT',purpose:'short-lived JWT signed by the Averidi website admin bridge for the averidi-dashboard audience',permissions:['dashboard:read','dashboard:manage']}
 },
 operations:{integration:integrationOperations,administration:administrationOperations},
 eventContract:{
  direction:'Dashboard to a future authorized receiver',
  authority:'Informational only; never grants or changes another product subscription',
  receiverRequirements:[
   'Verify dedicated audience, issuer, signature, purpose and lifetime',
   'Atomically deduplicate eventId and semantic payload digest with receiver effect',
   'Acknowledge duplicates without reapplying',
   'Reject changed payloads under the same eventId',
   'Reconcile current Dashboard-owned summaries; never order changes by timestamp alone'
  ]
 },
 identityRequirements:[
  'Use stable issuer plus subject; never join identities by email',
  'Do not share sessions, signing secrets or cookies',
  'Customer tokens require an explicit workspace allowlist and current Dashboard membership',
  'Read and manage administration grants remain independent',
  'Integration tokens are purpose-bound and expire within five minutes'
 ],
 runtimeInvariants:[
  'Active summaries require ACTIVE status and a future currentPeriodEnd relative to checkedAt',
  'Inactive summaries expose no entitled plan',
  'Navigation links must match the response workspaceId exactly',
  'Signed event jti, workspace subject and envelope identifiers must match'
 ]
} as const;

export function dashboardContractArtifacts(){
 const definitions=Object.fromEntries(Object.entries(contractSchemas).map(([name,schema])=>{
  const {$schema,...definition}=z.toJSONSchema(schema,{target:'draft-2020-12'});
  return [name,definition];
 }));
 const schemas={$schema:'https://json-schema.org/draft/2020-12/schema',title:'Dashboard v1 wire contract definitions',version:'1.0',$defs:definitions};
 return {schemas,manifest:dashboardContractManifest};
}
