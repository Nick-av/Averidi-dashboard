import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {dashboardDb as db} from '../src/server/db';
import {saveBillingDiscount} from '../src/features/billing/discounts';
import type {SelfServiceTransport} from '../src/features/billing/self-service-provider';
after(()=>db.$disconnect());
test('admin discount codes synchronize Stripe and fail closed on deactivation',async()=>{
 const previous={...process.env},code='SAVE_'+randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
 Object.assign(process.env,{DASHBOARD_BILLING_ENABLED:'true',DASHBOARD_BILLING_STRIPE_MODE:'test',DASHBOARD_BILLING_STRIPE_SECRET_KEY:'sk_test_fixtureBillingAccount123456',DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET:'whsec_fixtureBilling123456789'});
 let promotionActive=true;
 const transport:SelfServiceTransport=async(method,path,fields)=>{
  assert.equal(method,'POST');
  if(path==='/coupons')return {id:'coupon_fixture123',object:'coupon',percent_off:15,duration:'forever'};
  if(path==='/promotion_codes')return {id:'promo_fixture123',object:'promotion_code',code,active:true,promotion:{type:'coupon',coupon:'coupon_fixture123'}};
  if(path==='/promotion_codes/promo_fixture123'){promotionActive=fields?.active==='true';return {id:'promo_fixture123',object:'promotion_code',code,active:promotionActive,promotion:{type:'coupon',coupon:'coupon_fixture123'}};}
  throw Error('Unexpected Stripe fixture request: '+path);
 };
 try{
  const actor={issuer:'https://billing-admin.fixture',subject:'admin-fixture'};
  const created=await saveBillingDiscount({code,percentageOff:15,active:true},actor,transport);
  assert.equal(created.active,true);assert.equal(created.stripeCouponId,'coupon_fixture123');assert.equal(created.stripePromotionCodeId,'promo_fixture123');
  const deactivated=await saveBillingDiscount({code,percentageOff:15,active:false},actor,transport);
  assert.equal(deactivated.active,false);assert.equal(promotionActive,false);
  await saveBillingDiscount({code,percentageOff:15,active:false},actor,transport);
  await assert.rejects(saveBillingDiscount({code,percentageOff:20,active:false},actor,transport),/BILLING_DISCOUNT_IMMUTABLE/);
 }finally{
  await db.dashboardBillingDiscount.deleteMany({where:{code}});
  for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
  Object.assign(process.env,previous);
 }
});
