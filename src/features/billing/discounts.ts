import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {setAuditActor} from '../audit/context';
import {dashboardDb as db} from '../../server/db';
import {billingConfig} from './contracts';
import {stripeCouponSnapshot,stripePromotionSnapshot,selfServiceStripeTransport,type SelfServiceTransport} from './self-service-provider';
const inputSchema=z.object({
 code:z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/),
 percentageOff:z.number().int().min(1).max(99),
 active:z.boolean(),
}).strict();
export async function saveBillingDiscount(input:unknown,actor:{issuer:string;subject:string},transport:SelfServiceTransport=selfServiceStripeTransport){
 billingConfig();
 const parsed=inputSchema.safeParse(input);if(!parsed.success)throw Error('INVALID_BILLING_DISCOUNT');
 const value=parsed.data;
 const row=await db.$transaction(async tx=>{
  await setAuditActor(tx,actor,'APPLICATION');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'dashboard-billing-discount:'+value.code},0))`;
  const previous=await tx.dashboardBillingDiscount.findUnique({where:{code:value.code}});
  if(previous&&previous.percentageOff!==value.percentageOff)throw Error('BILLING_DISCOUNT_IMMUTABLE');
  if(previous&&previous.stripePromotionCodeId&&!previous.active&&value.active)throw Error('BILLING_DISCOUNT_IMMUTABLE');
  const discount=previous
   ?await tx.dashboardBillingDiscount.update({where:{id:previous.id},data:{active:previous.active&&value.active,updatedAt:new Date(Math.max(Date.now(),previous.updatedAt.getTime()+1))}})
   :await tx.dashboardBillingDiscount.create({data:{id:randomUUID(),code:value.code,percentageOff:value.percentageOff,active:false}});
  await tx.dashboardAdminAudit.create({data:{actorIssuer:actor.issuer,actorSubject:actor.subject,action:'ADMIN_BILLING_DISCOUNT_REQUESTED',details:JSON.stringify({code:value.code,percentageOff:value.percentageOff,active:value.active})}});
  return discount;
 });
 let couponId=row.stripeCouponId,promotionCodeId=row.stripePromotionCodeId;
 if(!couponId){
  const coupon=stripeCouponSnapshot.safeParse(await transport('POST','/coupons',{duration:'forever',percent_off:String(value.percentageOff),name:value.code,'metadata[dashboardDiscountCode]':value.code},'dashboard-discount-coupon:'+row.id));
  if(!coupon.success)throw Error('BILLING_PROVIDER_UNAVAILABLE');
  couponId=coupon.data.id;
 }
 if(!promotionCodeId){
  const promotion=stripePromotionSnapshot.safeParse(await transport('POST','/promotion_codes',{'promotion[type]':'coupon','promotion[coupon]':couponId,code:value.code,active:'true'},'dashboard-discount-promotion:'+row.id));
  if(!promotion.success||(typeof promotion.data.promotion.coupon==='string'?promotion.data.promotion.coupon:promotion.data.promotion.coupon.id)!==couponId||promotion.data.code!==value.code)throw Error('BILLING_PROVIDER_UNAVAILABLE');
  promotionCodeId=promotion.data.id;
 }
 if(!value.active){
  const disabled=stripePromotionSnapshot.safeParse(await transport('POST','/promotion_codes/'+promotionCodeId,{active:'false'},'dashboard-discount-state:'+row.id+'-'+randomUUID()));
  if(!disabled.success||disabled.data.id!==promotionCodeId||disabled.data.code!==value.code||(typeof disabled.data.promotion.coupon==='string'?disabled.data.promotion.coupon:disabled.data.promotion.coupon.id)!==couponId||disabled.data.active!==false)throw Error('BILLING_PROVIDER_UNAVAILABLE');
 }
 return db.$transaction(async tx=>{
  await setAuditActor(tx,actor,'APPLICATION');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${ 'dashboard-billing-discount:'+value.code },0))`;
  const current=await tx.dashboardBillingDiscount.findUnique({where:{id:row.id}});
  if(!current||current.updatedAt.getTime()!==row.updatedAt.getTime())throw Error('BILLING_DISCOUNT_CONFLICT');
  const saved=await tx.dashboardBillingDiscount.update({where:{id:row.id},data:{stripeCouponId:couponId,stripePromotionCodeId:promotionCodeId,active:value.active}});
  await tx.dashboardAdminAudit.create({data:{actorIssuer:actor.issuer,actorSubject:actor.subject,action:'ADMIN_BILLING_DISCOUNT_SAVED',details:JSON.stringify({id:saved.id,code:saved.code,percentageOff:saved.percentageOff,active:saved.active})}});
  return saved;
 });
}
