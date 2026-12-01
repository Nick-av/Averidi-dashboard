import {quotaHttpError} from '../../../../../features/quotas/http';
import {enforceWorkspacePermission} from '../../../../../features/permissions/http';
import { dashboardSameOrigin } from "../../../../../server/request-origin";
import {NextResponse} from "next/server";
import {getAuthenticatedDashboardActor} from "../../../../../server/auth-boundary";
import {createWorkspaceInvitation,listWorkspaceInvitations,revokeWorkspaceInvitation} from "../../../../../features/workspaces/invitations";
import {sendWorkspaceInvitationEmail,normalizeEmail} from "../../../../../server/local-credentials";
import {dashboardDb} from "../../../../../server/db";
type C={params:Promise<{workspaceId:string}>};
export async function GET(request:Request,context:C){
 const permissionDenied=await enforceWorkspacePermission(request,context,'administrator');if(permissionDenied)return permissionDenied;

 const actor=await getAuthenticatedDashboardActor(request);
 if(!actor)return NextResponse.json({error:"UNAUTHORIZED"},{status:401});
 const {workspaceId}=await context.params;
 const items=await listWorkspaceInvitations(actor,workspaceId);
 return items?NextResponse.json({invitations:items},{headers:{"Cache-Control":"private, no-store"}}):NextResponse.json({error:"FORBIDDEN"},{status:403});
}
export async function POST(request:Request,context:C){
 const permissionDenied=await enforceWorkspacePermission(request,context,'administrator');if(permissionDenied)return permissionDenied;

 if(!dashboardSameOrigin(request))return NextResponse.json({error:"CROSS_ORIGIN_REQUEST"},{status:403,headers:{"Cache-Control":"no-store"}});
 const actor=await getAuthenticatedDashboardActor(request);
 if(!actor)return NextResponse.json({error:"UNAUTHORIZED"},{status:401});
 let input:unknown;try{input=await request.json();}catch{return NextResponse.json({error:"INVALID_JSON"},{status:400});}
 const {workspaceId}=await context.params;
 const role=input&&typeof input==="object"&&"role" in input?(input as {role:unknown}).role:null;
 const email=input&&typeof input==="object"&&"email" in input?(input as {email:unknown}).email:null;
 try {const result=await createWorkspaceInvitation(actor,workspaceId,role,email);
 if(!result.ok)return NextResponse.json(result,{status:result.error==="FORBIDDEN"?403:result.error==="ALREADY_MEMBER"?409:400,headers:{"Cache-Control":"no-store"}});
 if(process.env.DASHBOARD_DESKTOP_MODE==="true"){
  const invitationUrl=new URL("/dashboard/app/desktop-register",request.url);
  invitationUrl.searchParams.set("token",result.token);
  invitationUrl.searchParams.set("email",normalizeEmail(email));
  return NextResponse.json({ok:true,invitation:result.invitation,token:result.token,invitationUrl:invitationUrl.pathname+invitationUrl.search},{status:201,headers:{"Cache-Control":"private, no-store"}});
 }
 const workspace=await dashboardDb.dashboardWorkspace.findUnique({where:{id:workspaceId},select:{name:true}});
 try{await sendWorkspaceInvitationEmail(request,normalizeEmail(email),result.token,workspace?.name??"your Averidi workspace",result.invitation.role as "EDITOR"|"VIEWER");}
 catch{await revokeWorkspaceInvitation(actor,workspaceId,result.invitation.id);return NextResponse.json({error:"INVITATION_EMAIL_UNAVAILABLE",message:"The invitation could not be emailed. No active invitation was left behind. Check email configuration and try again."},{status:503,headers:{"Cache-Control":"no-store"}});}
 return NextResponse.json({ok:true,invitation:result.invitation},{status:201,headers:{"Cache-Control":"private, no-store"}});
 }catch(error){const policy=quotaHttpError(error);if(policy)return policy;throw error;}
}
