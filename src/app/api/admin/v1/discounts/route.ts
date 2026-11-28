import {billingAdmin,billingBody,billingJson,billingError} from '../../../../../features/billing/http';
import {dashboardDb as db} from '../../../../../server/db';
import {readAdminPage,adminPageResult} from '../../../../../server/admin-pagination';
import {saveBillingDiscount} from '../../../../../features/billing/discounts';
export async function GET(request:Request){
 try{
  await billingAdmin(request);
  const page=readAdminPage(request);if(!page)return billingJson({error:'INVALID_PAGINATION'},400);
  const rows=await db.dashboardBillingDiscount.findMany({orderBy:{code:'asc'},take:page.take,cursor:page.cursor,skip:page.skip,select:{id:true,code:true,percentageOff:true,active:true,createdAt:true,updatedAt:true}});
  return billingJson(adminPageResult(rows,page.limit));
 }catch(error){return billingError(error);}
}
export async function PUT(request:Request){
 try{
  const actor=await billingAdmin(request,true);
  return billingJson({discount:await saveBillingDiscount(await billingBody(request),actor)});
 }catch(error){return billingError(error);}
}
