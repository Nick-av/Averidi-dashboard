'use client';
import {useWorkspacePresentation} from './WorkspacePresentation';
import {useEffect,useState} from 'react';
import {dashboardRequest,displayDate,useDashboardResource,workspaceApi} from './client';
import ResourceStatus from './ResourceStatus';
type Provider='STRIPE'|'PAYPAL';
type Options={enabled:boolean;canCheckout:boolean;canManage:boolean;canCancelPaypal:boolean;bindingProvider:string|null;plans:{code:string;name:string;currency:string;amountMinor:number;billingInterval:string;providers:Provider[]}[];pending:null|{planCode:string;planName:string;expiresAt:string;status:string;provider:Provider}};
export default function BillingActions({workspaceId,onChange}:{workspaceId:string;onChange:()=>void}){
 const presentation=useWorkspacePresentation();
 const base=workspaceApi(workspaceId)+'/billing',resource=useDashboardResource<Options>(base+'/options'),[busy,setBusy]=useState(false),[discountCode,setDiscountCode]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function action(path:string,method='POST',body:unknown={},navigate=false){
  setBusy(true);setError('');setNotice('');
  try{const result=await dashboardRequest<{url?:string|null;status?:string}>(base+path,{method,body:JSON.stringify(body)});
   if(navigate&&result.url){window.location.assign(result.url);return;}
   setNotice(result.status==='COMPLETED'?'Your subscription has been verified.':'Billing status has been refreshed.');
   resource.reload();onChange();
  }catch(e){setError(e instanceof Error?e.message:'Unable to update billing.');}
  finally{setBusy(false);}
 }
 function checkout(planCode:string,provider:Provider){const path=provider==='PAYPAL'?'/paypal/checkout':'/checkout';void action(path,'POST',{planCode,...(discountCode.trim()?{discountCode:discountCode.trim().toUpperCase()}: {})},true);}
 useEffect(()=>{
  const url=new URL(window.location.href),paypalReturn=url.searchParams.get('paypal');
  if(!paypalReturn)return;
  for(const key of ['paypal','subscription_id','ba_token','token'])url.searchParams.delete(key);window.history.replaceState({},'',url.toString());
  void (async()=>{
   setBusy(true);setError('');
   try{if(paypalReturn==='cancelled'){await dashboardRequest(base+'/paypal/checkout',{method:'DELETE',body:'{}'});setNotice('PayPal checkout was cancelled.');}else{await dashboardRequest(base+'/refresh',{method:'POST',body:'{}'});setNotice('Returned from PayPal. Subscription status has been refreshed from the provider.');}resource.reload();onChange();}
   catch(e){setError(e instanceof Error?e.message:'Unable to verify the PayPal return.');}
   finally{setBusy(false);}
  })();
 },[base,resource.reload,onChange]);
 const data=resource.data;
 return <section aria-labelledby="billing-actions-heading">
  <h2 id="billing-actions-heading">Manage your subscription</h2><ResourceStatus {...resource}/>
  {error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  {data?data.enabled?<>
   <p>Choose a payment provider for your subscription. Payment and access are confirmed only after a server-verified response or notification from the provider.</p>
   <button disabled={busy} onClick={()=>action('/refresh')}>Refresh billing status</button>
   {data.canManage?<button disabled={busy} onClick={()=>action('/portal','POST',{},true)}>Manage plan, cancellation and payment methods with Stripe</button>:null}
   {data.canCancelPaypal?<button disabled={busy} onClick={()=>{if(window.confirm('Cancel this PayPal subscription immediately? Dashboard access will stop when PayPal confirms cancellation.'))void action('/paypal/cancel');}}>Cancel PayPal subscription immediately</button>:null}
   <label>Discount code <input autoComplete="off" value={discountCode} onChange={event=>setDiscountCode(event.target.value.toUpperCase())} maxLength={64} disabled={busy}/></label>
   {data.pending?<div><h3>Pending checkout: {data.pending.planName}</h3><p>Provider: {data.pending.provider==='PAYPAL'?'PayPal':'Stripe'} · Expires {displayDate(data.pending.expiresAt,presentation)}</p>
    <button disabled={busy} onClick={()=>action(data.pending!.provider==='PAYPAL'?'/paypal/checkout':'/checkout','POST',{planCode:data.pending!.planCode},true)}>Resume secure checkout</button>
    <button disabled={busy} onClick={()=>action(data.pending!.provider==='PAYPAL'?'/paypal/checkout':'/checkout','DELETE')}>Cancel pending checkout</button>
   </div>:data.canCheckout?<><h3>Available Dashboard plans</h3>
    {data.plans.length?data.plans.map(plan=><article key={plan.code} style={{border:'1px solid #cbd5e1',borderRadius:12,padding:16,marginBlock:12}}>
     <h4>{plan.name}</h4><p>{new Intl.NumberFormat(presentation?.locale??'en-US',{style:'currency',currency:plan.currency}).format(plan.amountMinor/10**new Intl.NumberFormat('en-US',{style:'currency',currency:plan.currency}).resolvedOptions().maximumFractionDigits!)} per {plan.billingInterval}</p>
     <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
      {plan.providers.includes('STRIPE')?<button disabled={busy} onClick={()=>checkout(plan.code,'STRIPE')}>Continue with Stripe</button>:null}
      {plan.providers.includes('PAYPAL')?<button disabled={busy} onClick={()=>checkout(plan.code,'PAYPAL')}>Continue with PayPal</button>:null}
     </div>
    </article>):<p>No payment-provider plans are currently configured for purchase.</p>}
   </>:null}
  </>:<p>Online subscription management is not enabled in this environment. Contact Dashboard support for assistance.</p>:null}
 </section>;
}
