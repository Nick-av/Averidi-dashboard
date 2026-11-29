import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {dashboardDb as db} from '../src/server/db';
import {savePlan} from '../src/features/billing/service';
import {startCustomerPaypalCheckout,refreshPaypalBilling,cancelPaypalSubscription,customerBillingOptions} from '../src/features/billing/paypal-billing';
import type {PayPalTransport} from '../src/features/billing/paypal';
after(()=>db.$disconnect());
test('PayPal subscription checkout applies the admin discount and reconciles verified provider state',async()=>{
 const previous={...process.env},tag=randomUUID().replaceAll('-','').toUpperCase(),suffix=tag.slice(0,20);
 Object.assign(process.env,{
  DASHBOARD_BILLING_ENABLED:'true',DASHBOARD_BILLING_SELF_SERVICE_ENABLED:'true',DASHBOARD_PUBLIC_ORIGIN:'https://dashboard.test',
  DASHBOARD_BILLING_STRIPE_MODE:'test',DASHBOARD_BILLING_STRIPE_SECRET_KEY:'sk_test_fixtureBillingAccount123456',
  DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET:'whsec_fixturePaypalBilling123456789',
  DASHBOARD_BILLING_PAYPAL_MODE:'sandbox',DASHBOARD_BILLING_PAYPAL_CLIENT_ID:'fixture-paypal-client-id-123456',
  DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET:'fixture-paypal-client-secret-123456',
  DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID:'WH-FIXTURE-1234567890'
 });
 const issuer='https://paypal-fixture.test',admin={issuer,subject:'billing-admin'},planCode='PAYPAL_'+suffix,planId='P-'+'A'.repeat(24),subscriptionId='I-'+suffix,payerId='2'.repeat(13),discountCode='SAVE_'+suffix;
 const workspace=await db.dashboardWorkspace.create({data:{name:'PayPal billing fixture'}}),user=await db.dashboardUser.create({data:{externalSubject:issuer+'|'+tag}});
 const actor={userId:user.id,issuer,subject:tag};
 let remoteStatus='APPROVAL_PENDING',attemptId='',requestBody:Record<string,unknown>|null=null,calls=0;
 const providerPlan={id:planId,status:'ACTIVE',billing_cycles:[{frequency:{interval_unit:'MONTH',interval_count:1},tenure_type:'REGULAR',sequence:1,total_cycles:0,pricing_scheme:{fixed_price:{currency_code:'USD',value:'11.72'}}}]};
 const nextBilling=new Date(Date.now()+31*86400000).toISOString();
 const subscription=()=>({id:subscriptionId,status:remoteStatus,plan_id:planId,custom_id:attemptId,subscriber:{payer_id:payerId},billing_info:{next_billing_time:nextBilling},links:[{href:'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=fixture',rel:'approve'}]});
 const transport:PayPalTransport=async(method,path,body)=>{
  calls++;
  if(method==='GET'&&path==='/v1/billing/plans/'+planId)return structuredClone(providerPlan);
  if(method==='POST'&&path==='/v1/billing/subscriptions'){
   requestBody=structuredClone(body??{});attemptId=String(requestBody.custom_id);
   return {id:subscriptionId,status:'APPROVAL_PENDING',plan_id:planId,custom_id:attemptId,links:[{href:'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=fixture',rel:'approve'}]};
  }
  if(method==='GET'&&path==='/v1/billing/subscriptions/'+subscriptionId)return subscription();
  if(method==='POST'&&path==='/v1/billing/subscriptions/'+subscriptionId+'/cancel'){remoteStatus='CANCELLED';return {};}
  throw Error('Unexpected PayPal fixture request: '+method+' '+path);
 };
 try{
  await db.dashboardMembership.create({data:{workspaceId:workspace.id,userId:user.id,role:'OWNER'}});
  await savePlan({code:planCode,name:'PayPal monthly fixture',active:true,entitlements:{dashboardAccess:true,quotas:{seats:5,dashboards:4}},externalPriceId:null,externalPaypalPlanId:planId,currency:'USD',amountMinor:1172,billingInterval:'month'},admin);
  await db.dashboardBillingDiscount.create({data:{code:discountCode,percentageOff:10,active:true}});
  const checkout=await startCustomerPaypalCheckout(actor,workspace.id,{planCode,discountCode},transport);
  assert.equal(checkout.status,'OPEN');assert.equal(checkout.url,'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=fixture');
  const capturedRequest=requestBody as Record<string,unknown>|null;
  const planOverride=capturedRequest?.plan as {billing_cycles:{sequence:number;total_cycles:number;pricing_scheme:{fixed_price:{value:string;currency_code:string}}}[]};
  assert.equal(planOverride.billing_cycles[0].sequence,1);assert.equal(planOverride.billing_cycles[0].total_cycles,0);
  assert.deepEqual(planOverride.billing_cycles[0].pricing_scheme.fixed_price,{value:'10.55',currency_code:'USD'});
  assert.equal(await db.dashboardCheckoutAttempt.count({where:{workspaceId:workspace.id,provider:'PAYPAL',activeKey:'ACTIVE'}}),1);
  remoteStatus='ACTIVE';
  const refreshed=await refreshPaypalBilling(actor,workspace.id,transport);
  assert.equal(refreshed?.status,'COMPLETED');
  const stored=await db.dashboardSubscription.findUniqueOrThrow({where:{workspaceId:workspace.id}});
  assert.equal(stored.planCode,planCode);assert.equal(stored.status,'ACTIVE');
  const options=await customerBillingOptions(actor,workspace.id);
  assert.equal(options.bindingProvider,'PAYPAL');assert.equal(options.canCancelPaypal,true);
  const cancelled=await cancelPaypalSubscription(actor,workspace.id,transport);
  assert.equal(cancelled.status,'CANCELED');
  assert.equal((await db.dashboardSubscription.findUniqueOrThrow({where:{workspaceId:workspace.id}})).status,'CANCELED');
  assert.equal((await db.dashboardBillingBinding.findUniqueOrThrow({where:{workspaceId:workspace.id}})).providerStatus,'CANCELLED');
  assert.ok(calls>=5);
 }finally{
  await db.dashboardWorkspace.deleteMany({where:{id:workspace.id}});
  await db.dashboardBillingDiscount.deleteMany({where:{code:discountCode}});
  await db.dashboardBillingPlan.deleteMany({where:{code:planCode}});
  await db.dashboardUser.deleteMany({where:{id:user.id}});
  for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
  Object.assign(process.env,previous);
 }
});
