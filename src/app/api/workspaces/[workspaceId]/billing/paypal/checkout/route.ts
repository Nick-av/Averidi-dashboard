import {enforceWorkspacePermission} from '../../../../../../../features/permissions/http';
import {getAuthenticatedDashboardActor} from '../../../../../../../server/auth-boundary';
import {dashboardSameOrigin} from '../../../../../../../server/request-origin';
import {billingJson,billingError,billingBody} from '../../../../../../../features/billing/http';
import {startCustomerPaypalCheckout,cancelCustomerPaypalCheckout} from '../../../../../../../features/billing/paypal-billing';
export async function POST(request:Request,c:{params:Promise<{workspaceId:string}>}){
 const denied=await enforceWorkspacePermission(request,c,'owner');if(denied)return denied;
 try{if(!dashboardSameOrigin(request))throw Error('FORBIDDEN');const actor=await getAuthenticatedDashboardActor(request);if(!actor)throw Error('FORBIDDEN');const {workspaceId}=await c.params;return billingJson(await startCustomerPaypalCheckout(actor,workspaceId,await billingBody(request)));}catch(error){return billingError(error);}
}
export async function DELETE(request:Request,c:{params:Promise<{workspaceId:string}>}){
 const denied=await enforceWorkspacePermission(request,c,'owner');if(denied)return denied;
 try{if(!dashboardSameOrigin(request))throw Error('FORBIDDEN');const actor=await getAuthenticatedDashboardActor(request);if(!actor)throw Error('FORBIDDEN');const {workspaceId}=await c.params;const input=await billingBody(request);if(input&&typeof input==='object'&&Object.keys(input).length!==0)throw Error('INVALID_BILLING_INPUT');return billingJson(await cancelCustomerPaypalCheckout(actor,workspaceId));}catch(error){return billingError(error);}
}
