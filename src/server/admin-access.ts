import {dashboardDb} from "./db";
import {verifyDashboardAdminBridgeToken} from "./admin-bridge";
import type {DashboardAdminPermission} from "./admin-permissions";

/** Administration requires a separately authorized, purpose-bound bridge token.
 * Customer sessions, workspace roles, cookies and request headers never grant admin access.
 */
export async function authorizeDashboardAdmin(request:Request,required:DashboardAdminPermission){
 const bearer=/^Bearer ([A-Za-z0-9._~-]{1,16384})$/.exec(request.headers.get("authorization")??"");
 if(!bearer)return null;
 return verifyDashboardAdminBridgeToken(bearer[1],required);
}
export async function dashboardAdminOverview(){
 const [workspaces,users,datasets,views,jobs,subscriptions,openSupportCases,billingBindings]=await Promise.all([
  dashboardDb.dashboardWorkspace.count(),dashboardDb.dashboardUser.count(),
  dashboardDb.dashboardDataset.count(),dashboardDb.dashboardView.count(),
  dashboardDb.dashboardJob.groupBy({by:["status"],_count:{_all:true}}),
  dashboardDb.dashboardSubscription.groupBy({by:["status"],_count:{_all:true}}),
  dashboardDb.dashboardSupportCase.count({where:{status:{in:["OPEN","IN_PROGRESS"]}}}),
  dashboardDb.dashboardBillingBinding.count(),
 ]);
 return {workspaces,users,datasets,views,openSupportCases,billingBindings,subscriptions:subscriptions.map(x=>({status:x.status,count:x._count._all})),jobs:jobs.map(x=>({status:x.status,count:x._count._all}))};
}
