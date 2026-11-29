import {NextResponse} from 'next/server';
import {getAuthenticatedDashboardActor} from '../../server/auth-boundary';
import {workspacePolicy} from './policy';
import type {WorkspacePermission} from './catalog';
export async function enforceWorkspacePermission(request:Request,context:{params:Promise<{workspaceId:string}>},permission:WorkspacePermission|'owner'|'administrator'){
 try{
  const actor=await getAuthenticatedDashboardActor(request);
  if(!actor)return null;
  const {workspaceId}=await context.params,policy=await workspacePolicy(actor.userId,workspaceId);
  if(!policy)throw Error('FORBIDDEN');
  if(permission==='owner'&&policy.role!=='OWNER')throw Error('FORBIDDEN');
  if(permission==='administrator'&&!['OWNER','ADMINISTRATOR'].includes(policy.role))throw Error('FORBIDDEN');
  if(permission!=='owner'&&permission!=='administrator'&&!policy.permissions.includes(permission))throw Error('FORBIDDEN');
  return null;
 }catch(error){return NextResponse.json({error:error instanceof Error&&error.message==='FORBIDDEN'?'FORBIDDEN':'PERMISSIONS_UNAVAILABLE'},{status:error instanceof Error&&error.message==='FORBIDDEN'?403:503,headers:{'Cache-Control':'private, no-store'}});}
}
