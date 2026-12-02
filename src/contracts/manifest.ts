import {z} from 'zod';
import {workspaceRenameSchema,subscriptionChangeSchema,supportUpdateSchema,configurationChangeSchema,accountErasureRecoverySchema,adminOperationCatalog} from './administration';
import {externalIdentitySchema,dashboardAdminAccessSchema,adminBridgeClaimsSchema,ecosystemClaimsSchema,subscriptionSummarySchema,navigationSchema,dashboardEventSchema,signedEventClaimsSchema,contractErrorSchema} from './integration';
import {planSchema,bindingSchema,holdSchema,checkoutRecoverySchema} from '../features/billing/contracts';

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
 BillingBinding:bindingSchema,
 CheckoutRecovery:checkoutRecoverySchema,
 AccessHold:holdSchema,
 WorkspaceRename:workspaceRenameSchema,
 SubscriptionChange:subscriptionChangeSchema,
 SupportUpdate:supportUpdateSchema,
 AccountErasureRecovery:accountErasureRecoverySchema,
 ConfigurationChange:configurationChangeSchema
} as const;

const integrationOperations=[
 {path:'/api/integrations/v1/workspaces/{workspaceId}/subscription',method:'GET',permission:'dashboard:subscription:read',responseSchema:'SubscriptionSummary'},
 {path:'/api/integrations/v1/workspaces/{workspaceId}/navigation',method:'GET',permission:'dashboard:navigation:read',responseSchema:'Navigation'}
] as const;

export function dashboardContractArtifacts(){
 const definitions=Object.fromEntries(Object.entries(contractSchemas).map(([name,schema])=>{
  const {$schema,...definition}=z.toJSONSchema(schema,{target:'draft-2020-12'});
  return [name,definition];
 }));
 const schemas={$schema:'https://json-schema.org/draft/2020-12/schema',title:'Averidi Dashboard v1 wire contract definitions',version:'1.0',$defs:definitions};
 const administrationOperations=adminOperationCatalog.map(({path,methods})=>({
  path,
  methods:Object.fromEntries(Object.entries(methods).map(([method,requestSchema])=>[method,{
   permission:method==='get'?'dashboard:read':'dashboard:manage',
   ...(requestSchema?{requestSchema}:{})
  }]))
 }));
 return {schemas,operations:{integration:integrationOperations,administration:administrationOperations}};
}
