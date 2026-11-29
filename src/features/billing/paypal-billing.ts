import {createHash,randomUUID} from 'node:crypto';
import {Prisma, type DashboardBillingPlan, type DashboardCheckoutAttempt} from '@prisma/client';
import {z} from 'zod';
import {dashboardDb as db} from '../../server/db';
import {setAuditActor} from '../audit/context';
import {billingConfig,currencies} from './contracts';
import {stripeTransport,subscriptionSchema} from './stripe';
import {billingLock} from './service';
import {paypalApprovalUrl,paypalConfig,paypalCreateSchema,paypalPlanSchema,paypalSubscriptionSchema,paypalTransport,verifyPaypalWebhook,type PayPalTransport} from './paypal';
import type {VerifiedDashboardActor as Actor} from '../../server/workspace-access';

type Tx=Prisma.TransactionClient;
const txOptions={timeout:25000,maxWait:10000};
const requestSchema=z.object({planCode:z.string(),paypalPlanId:z.string(),currency:z.string().length(3),amountMinor:z.number().int().positive(),discountCode:z.string().nullable(),discountPercentage:z.number().int().min(0).max(99),discountedAmountMinor:z.number().int().positive(),approvalUrl:z.string().url().optional()});
const saleSchema=z.object({id:z.string().min(5).max(64),sale_id:z.string().min(5).max(64).optional(),billing_agreement_id:z.string().regex(/^I-[A-Z0-9]+$/).optional(),amount:z.object({total:z.string().regex(/^\d+(?:\.\d{1,3})?$/),currency:z.string().length(3)}),state:z.string().optional(),create_time:z.string().datetime({offset:true}).optional()}).passthrough();
const eventSchema=z.object({id:z.string().min(8).max(128),event_type:z.string().min(1).max(120),resource:z.record(z.string(),z.unknown())}).passthrough();
function settings(){
 if(process.env.DASHBOARD_BILLING_ENABLED!=='true'||process.env.DASHBOARD_BILLING_SELF_SERVICE_ENABLED!=='true')throw Error('BILLING_SELF_SERVICE_DISABLED');
 let origin:URL;try{origin=new URL(process.env.DASHBOARD_PUBLIC_ORIGIN??'');}catch{throw Error('BILLING_NOT_CONFIGURED');}
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('BILLING_NOT_CONFIGURED');
 return {...paypalConfig(),origin:origin.origin};
}
async function owner(tx:Tx,actor:Actor,workspaceId:string){
 if((await tx.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:actor.userId,workspaceId}}}))?.role!=='OWNER')throw Error('FORBIDDEN');
}
async function audit(tx:Tx,workspaceId:string,action:string,id:string,actor:Actor={userId:'paypal-webhook',issuer:'dashboard:billing:paypal',subject:'verified-provider'}){
 await setAuditActor(tx,actor,'APPLICATION');
 await tx.dashboardAuditEvent.create({data:{workspaceId,actorIssuer:actor.issuer,actorSubject:actor.subject,action,resourceType:'BILLING',resourceId:id}});
}
function decimalMinor(value:string,currency:string){
 const digits=currencies[currency as keyof typeof currencies];if(digits===undefined)throw Error('BILLING_PLAN_UNAVAILABLE');
 const n=Number(value)*10**digits;if(!Number.isSafeInteger(Math.round(n))||Math.abs(n-Math.round(n))>0.00001)throw Error('INVALID_BILLING_SNAPSHOT');return Math.round(n);
}
function addPeriod(start:Date,interval:string){const end=new Date(start),day=end.getUTCDate();end.setUTCDate(1);if(interval==='month')end.setUTCMonth(end.getUTCMonth()+1);else if(interval==='year')end.setUTCFullYear(end.getUTCFullYear()+1);else throw Error('INVALID_BILLING_SNAPSHOT');const last=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate();end.setUTCDate(Math.min(day,last));return end;}
function money(minor:number,currency:string){
 const digits=currencies[currency as keyof typeof currencies];if(digits===undefined)throw Error('BILLING_PLAN_UNAVAILABLE');
 return (minor/10**digits).toFixed(digits);
}
function paypalEligible(plan:DashboardBillingPlan|null):plan is DashboardBillingPlan{
 return !!plan&&plan.active&&(plan.entitlements as {dashboardAccess?:boolean})?.dashboardAccess===true&&!!plan.externalPaypalPlanId&&!!plan.currency&&plan.amountMinor!==null&&['month','year'].includes(plan.billingInterval??'');
}
async function validatePaypalPlan(plan:DashboardBillingPlan,transport:PayPalTransport,requireActive=true){
 const raw=paypalPlanSchema.safeParse(await transport('GET','/v1/billing/plans/'+plan.externalPaypalPlanId));
 if(!raw.success||raw.data.id!==plan.externalPaypalPlanId||raw.data.billing_cycles.length!==1||(requireActive&&raw.data.status!=='ACTIVE'))throw Error('BILLING_PLAN_UNAVAILABLE');
 const cycle=raw.data.billing_cycles.find(x=>x.tenure_type==='REGULAR');
 const interval=cycle?.frequency.interval_unit==='MONTH'&&cycle.frequency.interval_count===1?'month':cycle?.frequency.interval_unit==='YEAR'&&cycle.frequency.interval_count===1?'year':null;
 if(!cycle?.pricing_scheme||cycle.tenure_type!=='REGULAR'||(cycle.total_cycles??0)!==0||interval!==plan.billingInterval||cycle.pricing_scheme.fixed_price.currency_code!==plan.currency||decimalMinor(cycle.pricing_scheme.fixed_price.value,plan.currency!)!==plan.amountMinor)throw Error('BILLING_PLAN_UNAVAILABLE');
 return cycle;
}
function returnUrl(origin:string,workspaceId:string,kind:'returned'|'cancelled'){
 return origin+'/dashboard/app/workspaces/'+encodeURIComponent(workspaceId)+'/billing?paypal='+kind;
}
function requestData(attempt:DashboardCheckoutAttempt){const p=requestSchema.safeParse(attempt.request);if(!p.success)throw Error('INVALID_BILLING_SNAPSHOT');return p.data;}
async function retrieveSubscription(id:string,transport:PayPalTransport){
 const p=paypalSubscriptionSchema.safeParse(await transport('GET','/v1/billing/subscriptions/'+id));
 if(!p.success||p.data.id!==id)throw Error('INVALID_BILLING_SNAPSHOT');return p.data;
}
async function reconcileSubscription(tx:Tx,workspaceId:string,attempt:DashboardCheckoutAttempt,remote:unknown,transport:PayPalTransport){
 const parsed=paypalSubscriptionSchema.safeParse(remote);if(!parsed.success)throw Error('INVALID_BILLING_SNAPSHOT');
 const sub=parsed.data,req=requestData(attempt),plan=await tx.dashboardBillingPlan.findUnique({where:{id:attempt.planId}});
 if(attempt.provider!=='PAYPAL'||sub.id!==attempt.externalSessionId||sub.custom_id!==attempt.id||sub.plan_id!==req.paypalPlanId||!plan||plan.code!==req.planCode||!plan.externalPaypalPlanId||(plan.entitlements as {dashboardAccess?:boolean})?.dashboardAccess!==true||plan.currency!==req.currency||plan.amountMinor!==req.amountMinor||plan.externalPaypalPlanId!==req.paypalPlanId)throw Error('BILLING_ACCOUNT_MISMATCH');
 await validatePaypalPlan(plan,transport,false);
 const expectedDiscount=Math.round(req.amountMinor*(100-req.discountPercentage)/100);
 if(expectedDiscount!==req.discountedAmountMinor||req.discountedAmountMinor<=0)throw Error('INVALID_BILLING_SNAPSHOT');
 const currentEnd=sub.billing_info?.next_billing_time?new Date(sub.billing_info.next_billing_time):null;
 if(sub.status==='ACTIVE'&&(!sub.subscriber?.payer_id||!currentEnd||!Number.isFinite(currentEnd.getTime())))throw Error('INVALID_BILLING_SNAPSHOT');
 const enabled=plan.active&&(plan.entitlements as {dashboardAccess?:boolean})?.dashboardAccess===true;
 let status='INACTIVE';
 if(enabled&&sub.status==='ACTIVE')status='ACTIVE';
 else if(enabled&&sub.status==='SUSPENDED')status='PAST_DUE';
 else if(sub.status==='CANCELLED'||sub.status==='EXPIRED')status='CANCELED';
 const previousBinding=await tx.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
 if(previousBinding&&previousBinding.externalSubscriptionId!==sub.id){const current=await tx.dashboardSubscription.findUnique({where:{workspaceId}});if(!['CANCELED','INACTIVE'].includes(current?.status??''))throw Error('BILLING_BINDING_CONFLICT');}
 if(sub.subscriber?.payer_id&&(attempt.status==='COMPLETED'||['ACTIVE','SUSPENDED','APPROVED'].includes(sub.status))){
  const customer=await tx.dashboardBillingCustomer.upsert({where:{workspaceId_provider:{workspaceId,provider:'PAYPAL'}},create:{workspaceId,provider:'PAYPAL',externalCustomerId:sub.subscriber.payer_id},update:{}});
  if(customer.externalCustomerId!==sub.subscriber.payer_id)throw Error('BILLING_ACCOUNT_MISMATCH');
  await tx.dashboardBillingBinding.upsert({where:{workspaceId},create:{workspaceId,customerId:customer.id,externalSubscriptionId:sub.id,providerStatus:sub.status},update:{customerId:customer.id,externalSubscriptionId:sub.id,providerStatus:sub.status,cancelAtPeriodEnd:false,reconciledAt:new Date()}});
  const data={planCode:plan.code,billingPlanId:plan.id,status,currentPeriodEnd:currentEnd};
  const record=await tx.dashboardSubscription.upsert({where:{workspaceId},create:{workspaceId,...data},update:data});
  if(attempt.status!=='COMPLETED')await tx.dashboardCheckoutAttempt.update({where:{id:attempt.id},data:{status:['ACTIVE','SUSPENDED'].includes(sub.status)?'COMPLETED':['CANCELLED','EXPIRED'].includes(sub.status)?'EXPIRED':attempt.status,activeKey:['ACTIVE','SUSPENDED','CANCELLED','EXPIRED'].includes(sub.status)?null:attempt.activeKey}});
  await audit(tx,workspaceId,'BILLING_PAYPAL_RECONCILED',sub.id);
  return {binding:true,subscription:record,customerId:customer.id,subscriptionId:sub.id,periodEnd:currentEnd,plan};
 }
 if(previousBinding?.externalSubscriptionId===sub.id&&previousBinding.customer.provider==='PAYPAL'){
  await tx.dashboardBillingBinding.update({where:{workspaceId},data:{providerStatus:sub.status,cancelAtPeriodEnd:false,reconciledAt:new Date()}});
  await tx.dashboardSubscription.upsert({where:{workspaceId},create:{workspaceId,status,currentPeriodEnd:currentEnd,billingPlanId:plan.id,planCode:plan.code},update:{status,currentPeriodEnd:currentEnd,billingPlanId:plan.id,planCode:plan.code}});
  if(['ACTIVE','SUSPENDED'].includes(sub.status))await tx.dashboardCheckoutAttempt.updateMany({where:{id:attempt.id},data:{status:'COMPLETED',activeKey:null}});
 }
 if(['CANCELED','EXPIRED'].includes(status)||['CANCELLED','EXPIRED'].includes(sub.status)){
  await tx.dashboardCheckoutAttempt.updateMany({where:{id:attempt.id},data:{status:'EXPIRED',activeKey:null}});
 }
 return {binding:false,subscription:null,customerId:null,subscriptionId:sub.id,periodEnd:currentEnd,plan};
}
export async function customerBillingOptions(actor:Actor,workspaceId:string){
 const membership=await db.dashboardMembership.findUnique({where:{userId_workspaceId:{userId:actor.userId,workspaceId}},select:{role:true}});
 if(membership?.role!=='OWNER')throw Error('FORBIDDEN');
 const [binding,subscription,pending]=await Promise.all([
  db.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}}),
  db.dashboardSubscription.findUnique({where:{workspaceId},select:{status:true}}),
  db.dashboardCheckoutAttempt.findUnique({where:{workspaceId_activeKey:{workspaceId,activeKey:'ACTIVE'}},select:{provider:true}}),
 ]);
 return {
  bindingProvider:binding?.customer.provider??null,
  canCancelPaypal:binding?.customer.provider==='PAYPAL'&&['ACTIVE','PAST_DUE'].includes(subscription?.status??''),
  canCancelPendingPaypal:pending?.provider==='PAYPAL',
 };
}

export async function startCustomerPaypalCheckout(actor:Actor,workspaceId:string,input:unknown,transport:PayPalTransport=paypalTransport){
 const config=settings();
 const parsed=z.object({planCode:z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),discountCode:z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/).optional()}).strict().safeParse(input);
 if(!parsed.success)throw Error('INVALID_BILLING_INPUT');
 const {planCode,discountCode}=parsed.data;
 const attemptId=await db.$transaction(async tx=>{
  await billingLock(tx,workspaceId);await owner(tx,actor,workspaceId);
  const discount=discountCode?await tx.dashboardBillingDiscount.findUnique({where:{code:discountCode}}):null;
  if(discountCode&&(!discount?.active||discount.percentageOff>99))throw Error('BILLING_DISCOUNT_UNAVAILABLE');
  const pending=await tx.dashboardCheckoutAttempt.findUnique({where:{workspaceId_activeKey:{workspaceId,activeKey:'ACTIVE'}},include:{plan:true}});
  if(pending){
   if(pending.provider!=='PAYPAL'||pending.plan.code!==planCode||(discountCode&&requestData(pending).discountCode!==discountCode))throw Error('BILLING_CHECKOUT_IN_PROGRESS');
   const pendingRequest=requestData(pending);
   if(pendingRequest.discountCode){const currentDiscount=await tx.dashboardBillingDiscount.findUnique({where:{code:pendingRequest.discountCode}});if(!currentDiscount?.active||currentDiscount.percentageOff!==pendingRequest.discountPercentage)throw Error('BILLING_DISCOUNT_UNAVAILABLE');}
   return pending.id;
  }
  const sub=await tx.dashboardSubscription.findUnique({where:{workspaceId}});
  if(sub?.accessSuspended)throw Error('BILLING_ACCESS_HELD');
  const binding=await tx.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
  if(binding){
   if(!['CANCELED','INACTIVE'].includes(sub?.status??''))throw Error('BILLING_SUBSCRIPTION_EXISTS');
   if(binding.customer.provider==='PAYPAL'){
    const old=await retrieveSubscription(binding.externalSubscriptionId,transport);
    if(old.subscriber?.payer_id!==binding.customer.externalCustomerId||!['CANCELLED','EXPIRED'].includes(old.status))throw Error('BILLING_SUBSCRIPTION_EXISTS');
   }else if(binding.customer.provider==='STRIPE'){
    const stripeConfig=billingConfig(),old=subscriptionSchema.safeParse(await stripeTransport('/subscriptions/'+binding.externalSubscriptionId));
    if(!old.success||old.data.id!==binding.externalSubscriptionId||old.data.customer!==binding.customer.externalCustomerId||old.data.livemode!==stripeConfig.live||!['canceled','incomplete_expired'].includes(old.data.status))throw Error('BILLING_SUBSCRIPTION_EXISTS');
   }else throw Error('BILLING_BINDING_CONFLICT');
  }else if(sub?.status==='ACTIVE'&&sub.planCode!=='TRIAL'&&sub.currentPeriodEnd&&sub.currentPeriodEnd>new Date())throw Error('BILLING_SUBSCRIPTION_EXISTS');
  const plan=await tx.dashboardBillingPlan.findUnique({where:{code:planCode}});
  if(!paypalEligible(plan))throw Error('BILLING_PLAN_UNAVAILABLE');
  const cycle=await validatePaypalPlan(plan,transport);
  const discountedAmountMinor=Math.round(plan.amountMinor!*(100-(discount?.percentageOff??0))/100);
  if(discountedAmountMinor<=0)throw Error('BILLING_DISCOUNT_UNAVAILABLE');
  const id=randomUUID(),expiresAt=new Date(Date.now()+60*60*1000);
  const request={planCode:plan.code,paypalPlanId:plan.externalPaypalPlanId!,currency:plan.currency!,amountMinor:plan.amountMinor!,discountCode:discount?.code??null,discountPercentage:discount?.percentageOff??0,discountedAmountMinor};
  await tx.dashboardCheckoutAttempt.create({data:{id,workspaceId,planId:plan.id,provider:'PAYPAL',activeKey:'ACTIVE',request,expiresAt}});
  await audit(tx,workspaceId,'BILLING_PAYPAL_CHECKOUT_REQUESTED',id,actor);
  return id;
 },txOptions);
 return db.$transaction(async tx=>{
  await billingLock(tx,workspaceId);await owner(tx,actor,workspaceId);
  const attempt=await tx.dashboardCheckoutAttempt.findFirstOrThrow({where:{id:attemptId,workspaceId},include:{plan:true}});
  if(attempt.status==='COMPLETED')return {status:'COMPLETED',url:null};
  if(attempt.provider!=='PAYPAL'||attempt.activeKey!=='ACTIVE'||!paypalEligible(attempt.plan))throw Error('BILLING_CHECKOUT_CONFLICT');
  const req=requestData(attempt);
  const cycle=await validatePaypalPlan(attempt.plan,transport);
  const amount=money(req.discountedAmountMinor,req.currency);
  const body={plan_id:req.paypalPlanId,custom_id:attempt.id,quantity:'1',plan:{billing_cycles:[{sequence:cycle.sequence,total_cycles:cycle.total_cycles??0,pricing_scheme:{fixed_price:{value:amount,currency_code:req.currency}}}]},application_context:{brand_name:'Averidi',user_action:'SUBSCRIBE_NOW',shipping_preference:'NO_SHIPPING',return_url:returnUrl(config.origin,workspaceId,'returned'),cancel_url:returnUrl(config.origin,workspaceId,'cancelled')}};
  if(!attempt.externalSessionId&&Date.now()-attempt.createdAt.getTime()>68*3600_000)throw Error('BILLING_CHECKOUT_RECOVERY_REQUIRED');
  const raw=attempt.externalSessionId?await retrieveSubscription(attempt.externalSessionId,transport):await transport('POST','/v1/billing/subscriptions',body,attempt.id);
  const sub=attempt.externalSessionId?paypalSubscriptionSchema.safeParse(raw):paypalCreateSchema.safeParse(raw);
  if(!sub.success||sub.data.plan_id!==req.paypalPlanId||sub.data.custom_id!==attempt.id)throw Error('INVALID_BILLING_SNAPSHOT');
  const attached={...attempt,externalSessionId:sub.data.id};
  if(sub.data.status==='ACTIVE'){
   await reconcileSubscription(tx,workspaceId,attached,sub.data,transport);
   return {status:'COMPLETED',url:null};
  }
  if(sub.data.status==='CANCELLED'||sub.data.status==='EXPIRED'){
   await tx.dashboardCheckoutAttempt.update({where:{id:attempt.id},data:{externalSessionId:sub.data.id,status:'EXPIRED',activeKey:null}});
   return {status:'CANCELED',url:null};
  }
  const approve=sub.data.links?.find(x=>x.rel==='approve');
  const approvalUrl=approve?.href??req.approvalUrl;
  if(!approvalUrl)return {status:'PENDING',url:null};
  const url=paypalApprovalUrl(approvalUrl,config.live);
  await tx.dashboardCheckoutAttempt.update({where:{id:attempt.id},data:{externalSessionId:sub.data.id,status:'OPEN',request:{...req,approvalUrl:url}}});
  return {status:'OPEN',url};
 },txOptions);
}
export async function refreshPaypalBilling(actor:Actor,workspaceId:string,transport:PayPalTransport=paypalTransport){
 const pendingBefore=await db.dashboardCheckoutAttempt.findUnique({where:{workspaceId_activeKey:{workspaceId,activeKey:'ACTIVE'}}});
 const bindingBefore=await db.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
 if(pendingBefore&&pendingBefore.provider!=='PAYPAL')return null;
 if(!pendingBefore&&bindingBefore?.customer.provider!=='PAYPAL')return null;
 settings();
 if(pendingBefore?.provider==='PAYPAL'&&!pendingBefore.externalSessionId){
  const req=requestData(pendingBefore);
  return startCustomerPaypalCheckout(actor,workspaceId,{planCode:req.planCode,discountCode:req.discountCode??undefined},transport);
 }
 return db.$transaction(async tx=>{
  await billingLock(tx,workspaceId);await owner(tx,actor,workspaceId);
  const binding=await tx.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
  const attempt=await tx.dashboardCheckoutAttempt.findUnique({where:{workspaceId_activeKey:{workspaceId,activeKey:'ACTIVE'}}});
  if(!binding&&(!attempt||attempt.provider!=='PAYPAL'))return null;
  if(attempt?.provider==='PAYPAL'&&attempt.externalSessionId){
   const remote=await retrieveSubscription(attempt.externalSessionId,transport);
   await reconcileSubscription(tx,workspaceId,attempt,remote,transport);
   return {status:remote.status==='ACTIVE'?'COMPLETED':remote.status==='CANCELLED'||remote.status==='EXPIRED'?'CANCELED':'PENDING',url:null};
  }
  if(binding?.customer.provider!=='PAYPAL')return null;
  const remote=await retrieveSubscription(binding.externalSubscriptionId,transport);
  const attemptForSub=await tx.dashboardCheckoutAttempt.findFirst({where:{workspaceId,provider:'PAYPAL',externalSessionId:binding.externalSubscriptionId},include:{plan:true}});
  if(!attemptForSub)throw Error('BILLING_BINDING_NOT_FOUND');
  await reconcileSubscription(tx,workspaceId,attemptForSub,remote,transport);
  return {status:'REFRESHED',url:null};
 },txOptions);
}
export async function cancelCustomerPaypalCheckout(actor:Actor,workspaceId:string,transport:PayPalTransport=paypalTransport){
 settings();
 return db.$transaction(async tx=>{
  await billingLock(tx,workspaceId);await owner(tx,actor,workspaceId);
  const attempt=await tx.dashboardCheckoutAttempt.findUnique({where:{workspaceId_activeKey:{workspaceId,activeKey:'ACTIVE'}}});
  if(!attempt||attempt.provider!=='PAYPAL')return {status:'EXPIRED',url:null};
  if(!attempt.externalSessionId)throw Error('BILLING_CHECKOUT_RECOVERY_REQUIRED');
  let remote=await retrieveSubscription(attempt.externalSessionId,transport);
  if(!['CANCELLED','EXPIRED'].includes(remote.status)){
   await transport('POST','/v1/billing/subscriptions/'+attempt.externalSessionId+'/cancel',{reason:'Customer cancelled pending checkout'},createHash('sha256').update('paypal-cancel-pending:'+attempt.id).digest('hex').slice(0,36));
   remote=await retrieveSubscription(attempt.externalSessionId,transport);
  }
  if(!['CANCELLED','EXPIRED'].includes(remote.status))throw Error('BILLING_PROVIDER_UNAVAILABLE');
  await reconcileSubscription(tx,workspaceId,{...attempt,externalSessionId:attempt.externalSessionId},remote,transport);
  await tx.dashboardCheckoutAttempt.updateMany({where:{id:attempt.id},data:{status:'EXPIRED',activeKey:null}});
  await audit(tx,workspaceId,'BILLING_PAYPAL_PENDING_CHECKOUT_CANCELLED',attempt.id,actor);
  return {status:'EXPIRED',url:null};
 },txOptions);
}
export async function cancelPaypalSubscription(actor:Actor,workspaceId:string,transport:PayPalTransport=paypalTransport){
 settings();
 return db.$transaction(async tx=>{
  await billingLock(tx,workspaceId);await owner(tx,actor,workspaceId);
  const binding=await tx.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
  if(!binding||binding.customer.provider!=='PAYPAL')throw Error('BILLING_BINDING_NOT_FOUND');
  let remote=await retrieveSubscription(binding.externalSubscriptionId,transport);
  if(!['CANCELLED','EXPIRED'].includes(remote.status)){
   const result=await transport('POST','/v1/billing/subscriptions/'+binding.externalSubscriptionId+'/cancel',{reason:'Customer requested cancellation'},createHash('sha256').update('paypal-cancel:'+binding.externalSubscriptionId).digest('hex').slice(0,36));
   if(!result||typeof result!=='object')throw Error('BILLING_PROVIDER_UNAVAILABLE');
   remote=await retrieveSubscription(binding.externalSubscriptionId,transport);
  }
  if(!['CANCELLED','EXPIRED'].includes(remote.status))throw Error('BILLING_PROVIDER_UNAVAILABLE');
  const attempt=await tx.dashboardCheckoutAttempt.findFirst({where:{workspaceId,provider:'PAYPAL',externalSessionId:binding.externalSubscriptionId},include:{plan:true}});
  if(!attempt)throw Error('BILLING_BINDING_NOT_FOUND');
  await reconcileSubscription(tx,workspaceId,attempt,remote,transport);
  await audit(tx,workspaceId,'BILLING_PAYPAL_CANCELLED',binding.externalSubscriptionId,actor);
  return {status:'CANCELED'};
 },txOptions);
}
export async function processPaypalWebhook(raw:Buffer,headers:Headers,transport:PayPalTransport=paypalTransport){
 if(process.env.DASHBOARD_BILLING_ENABLED!=='true')throw Error('BILLING_DISABLED');
 if(raw.length>1024*1024)throw Error('INVALID_BILLING_EVENT');
 await verifyPaypalWebhook(raw,headers);
 let parsedEvent:unknown;try{parsedEvent=JSON.parse(raw.toString('utf8'));}catch{throw Error('INVALID_BILLING_EVENT');}
 const event=eventSchema.safeParse(parsedEvent);if(!event.success)throw Error('INVALID_BILLING_EVENT');
 const digest=createHash('sha256').update(raw).digest('hex'),eventKey='evt_'+createHash('sha256').update('PAYPAL:'+event.data.id).digest('hex');
 const subscriptionTypes=['BILLING.SUBSCRIPTION.CREATED','BILLING.SUBSCRIPTION.ACTIVATED','BILLING.SUBSCRIPTION.UPDATED','BILLING.SUBSCRIPTION.CANCELLED','BILLING.SUBSCRIPTION.SUSPENDED','BILLING.SUBSCRIPTION.EXPIRED','BILLING.SUBSCRIPTION.PAYMENT.FAILED'];
 const saleTypes=['PAYMENT.SALE.COMPLETED','PAYMENT.SALE.REFUNDED','PAYMENT.SALE.REVERSED'];
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'dashboard-billing-event:'+eventKey},0))`;
  const previous=await tx.dashboardBillingEvent.findUnique({where:{id:eventKey}});
  if(previous){if(previous.payloadDigest!==digest)throw Error('BILLING_EVENT_CONFLICT');return {outcome:previous.outcome,duplicate:true};}
  const resource=event.data.resource;
  const refundEvent=event.data.event_type==='PAYMENT.SALE.REFUNDED'||event.data.event_type==='PAYMENT.SALE.REVERSED';
  const subId=subscriptionTypes.includes(event.data.event_type)?resource.id:saleTypes.includes(event.data.event_type)?resource.billing_agreement_id:null;
  if((typeof subId!=='string'||!/^I-[A-Z0-9]+$/.test(subId))&&refundEvent){
   const saleId=typeof resource.sale_id==='string'?resource.sale_id:typeof resource.id==='string'?resource.id:null;
   const invoice=saleId?await tx.dashboardInvoice.findUnique({where:{provider_externalInvoiceId:{provider:'PAYPAL',externalInvoiceId:saleId}}}):null;
   if(invoice){
    await billingLock(tx,invoice.workspaceId);
    await tx.dashboardInvoice.updateMany({where:{provider:'PAYPAL',externalInvoiceId:saleId!,workspaceId:invoice.workspaceId},data:{status:event.data.event_type==='PAYMENT.SALE.REFUNDED'?'REFUNDED':'REVERSED'}});
    await tx.dashboardBillingEvent.create({data:{id:eventKey,type:event.data.event_type,payloadDigest:digest,workspaceId:invoice.workspaceId,outcome:'APPLIED'}});
    return {outcome:'APPLIED',duplicate:false};
   }
  }
  if(typeof subId!=='string'||!/^I-[A-Z0-9]+$/.test(subId)){
   await tx.dashboardBillingEvent.create({data:{id:eventKey,type:event.data.event_type,payloadDigest:digest,outcome:'IGNORED'}});
   return {outcome:'IGNORED',duplicate:false};
  }
  let attempt=await tx.dashboardCheckoutAttempt.findFirst({where:{provider:'PAYPAL',externalSessionId:subId},include:{plan:true}});
  if(!attempt&&typeof resource.custom_id==='string')attempt=await tx.dashboardCheckoutAttempt.findFirst({where:{id:resource.custom_id,provider:'PAYPAL'},include:{plan:true}});
  const binding=await tx.dashboardBillingBinding.findUnique({where:{externalSubscriptionId:subId},include:{customer:true}});
  const workspaceId=attempt?.workspaceId??(binding?.customer.provider==='PAYPAL'?binding.workspaceId:null);
  if(!workspaceId){
   await tx.dashboardBillingEvent.create({data:{id:eventKey,type:event.data.event_type,payloadDigest:digest,outcome:'IGNORED'}});
   return {outcome:'IGNORED',duplicate:false};
  }
  await billingLock(tx,workspaceId);
  const remote=await retrieveSubscription(subId,transport);
  if(attempt){
   if(attempt.externalSessionId&&attempt.externalSessionId!==subId)throw Error('BILLING_BINDING_CONFLICT');
   if(!attempt.externalSessionId)attempt=await tx.dashboardCheckoutAttempt.update({where:{id:attempt.id},data:{externalSessionId:subId},include:{plan:true}});
   await reconcileSubscription(tx,workspaceId,attempt,remote,transport);
  }else if(binding?.customer.provider==='PAYPAL'){
   attempt=await tx.dashboardCheckoutAttempt.findFirst({where:{workspaceId,provider:'PAYPAL',externalSessionId:subId},include:{plan:true}});
   if(!attempt)throw Error('BILLING_BINDING_NOT_FOUND');
   await reconcileSubscription(tx,workspaceId,attempt,remote,transport);
  }
  if(saleTypes.includes(event.data.event_type)){
   const sale=saleSchema.safeParse(resource);if(!sale.success)throw Error('INVALID_BILLING_EVENT');
   const record=await tx.dashboardBillingBinding.findUnique({where:{workspaceId},include:{customer:true}});
   const subscription=await tx.dashboardSubscription.findUnique({where:{workspaceId}});
   if(record?.customer.provider==='PAYPAL'&&subscription){
    if(event.data.event_type==='PAYMENT.SALE.COMPLETED'){
     if(sale.data.billing_agreement_id!==subId)throw Error('BILLING_ACCOUNT_MISMATCH');
     const paidAt=sale.data.create_time?new Date(sale.data.create_time):new Date();
     const old=await tx.dashboardInvoice.findUnique({where:{provider_externalInvoiceId:{provider:'PAYPAL',externalInvoiceId:sale.data.id}}});
     if(old&&(old.workspaceId!==workspaceId||old.customerId!==record.customerId||old.subscriptionId!==subscription.id))throw Error('BILLING_ACCOUNT_MISMATCH');
     const previousInvoice=await tx.dashboardInvoice.findFirst({where:{workspaceId,provider:'PAYPAL'},orderBy:{periodEnd:'desc'}});
     const req=requestData(attempt!);
     if(sale.data.amount.currency!==req.currency||decimalMinor(sale.data.amount.total,sale.data.amount.currency)!==req.discountedAmountMinor)throw Error('BILLING_ACCOUNT_MISMATCH');
     const invoicePlan=await tx.dashboardBillingPlan.findUnique({where:{id:attempt!.planId},select:{billingInterval:true}});
     if(!invoicePlan?.billingInterval)throw Error('INVALID_BILLING_SNAPSHOT');
     const periodStart=previousInvoice?.periodEnd??paidAt;
     const periodEnd=remote.billing_info?.next_billing_time?new Date(remote.billing_info.next_billing_time):addPeriod(periodStart,invoicePlan.billingInterval);
     if(periodEnd<=periodStart)throw Error('INVALID_BILLING_SNAPSHOT');
     const amount=new Prisma.Decimal(sale.data.amount.total);
     await tx.dashboardInvoice.upsert({where:{provider_externalInvoiceId:{provider:'PAYPAL',externalInvoiceId:sale.data.id}},create:{workspaceId,provider:'PAYPAL',externalInvoiceId:sale.data.id,customerId:record.customerId,subscriptionId:subscription.id,currency:sale.data.amount.currency,amount,status:'PAID',periodStart,periodEnd,paidAt},update:{currency:sale.data.amount.currency,amount,status:'PAID',periodEnd,paidAt}});
    }else{
     const saleId=sale.data.sale_id??sale.data.id;
     await tx.dashboardInvoice.updateMany({where:{provider:'PAYPAL',externalInvoiceId:saleId,workspaceId},data:{status:event.data.event_type==='PAYMENT.SALE.REFUNDED'?'REFUNDED':'REVERSED'}});
    }
   }
  }
  if(event.data.event_type==='BILLING.SUBSCRIPTION.PAYMENT.FAILED'){
   await tx.dashboardSubscription.updateMany({where:{workspaceId},data:{status:'PAST_DUE'}});
  }
  await tx.dashboardBillingEvent.create({data:{id:eventKey,type:event.data.event_type,payloadDigest:digest,workspaceId,outcome:'APPLIED'}});
  return {outcome:'APPLIED',duplicate:false};
 },txOptions);
}
