import {enforceWorkspacePermission} from '../../../../../../../features/permissions/http';
import {NextResponse} from 'next/server';
import {connectorActor,connectorHttpError,connectorJson,connectorHeaders} from '../../../../../../../features/connectors/http-api';
import {setGoogleSheetsRefreshFrequency} from '../../../../../../../features/connectors/service';
type Context={params:Promise<{workspaceId:string;connectorId:string}>};
export async function PUT(request:Request,context:Context){
 const permissionDenied=await enforceWorkspacePermission(request,context,'connectors.manage');if(permissionDenied)return permissionDenied;
 try{
  const actor=await connectorActor(request,true),{workspaceId,connectorId}=await context.params;
  const result=await setGoogleSheetsRefreshFrequency(actor,workspaceId,connectorId,await connectorJson(request));
  return NextResponse.json({schedule:result},{headers:connectorHeaders});
 }catch(error){return connectorHttpError(error);}
}
