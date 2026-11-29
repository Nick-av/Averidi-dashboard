import {NextResponse} from 'next/server';
import {enforceWorkspacePermission} from '../../../../../../../features/permissions/http';
import {getAuthenticatedDashboardActor} from '../../../../../../../server/auth-boundary';
import {readDashboardFreshness} from '../../../../../../../features/analysis/freshness';
import {analysisHeaders,analysisHttpError} from '../../../../../../../features/analysis/http';
type Context={params:Promise<{workspaceId:string;viewId:string}>};
export async function GET(request:Request,context:Context){
 const denied=await enforceWorkspacePermission(request,context,'views.read');if(denied)return denied;
 const actor=await getAuthenticatedDashboardActor(request);if(!actor)return NextResponse.json({error:'UNAUTHORIZED'},{status:401,headers:analysisHeaders});
 try{const {workspaceId,viewId}=await context.params;return NextResponse.json(await readDashboardFreshness(actor,workspaceId,viewId),{headers:analysisHeaders});}
 catch(error){return analysisHttpError(error);}
}
