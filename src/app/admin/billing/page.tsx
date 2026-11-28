'use client';
import {useCallback,useEffect,useState} from 'react';
type Discount={id:string;code:string;percentageOff:number;active:boolean;createdAt:string;updatedAt:string};
type Plan={id:string;code:string;name:string;active:boolean;entitlements:{dashboardAccess:boolean;quotas?:Record<string,number>};externalPriceId:string|null;externalPaypalPlanId:string|null;currency:string|null;amountMinor:number|null;billingInterval:string|null};
type Page<T>={items:T[];nextCursor:string|null};
export default function AdminBillingPage(){
 const [items,setItems]=useState<Discount[]>([]);
 const [plans,setPlans]=useState<Plan[]>([]);
 const [code,setCode]=useState('');
 const [percentageOff,setPercentageOff]=useState('10');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const load=useCallback(async()=>{
  const [discountResponse,planResponse]=await Promise.all([
   fetch('/dashboard/app/api/admin/v1/discounts?limit=100',{credentials:'same-origin',cache:'no-store'}),
   fetch('/dashboard/app/api/admin/v1/plans?limit=100',{credentials:'same-origin',cache:'no-store'})
  ]);
  if(!discountResponse.ok||!planResponse.ok)throw new Error(discountResponse.status===403||planResponse.status===403?'Administrator access is required.':'Unable to load billing configuration.');
  const discountPage=await discountResponse.json() as Page<Discount>,planPage=await planResponse.json() as Page<Plan>;
  setItems(discountPage.items);setPlans(planPage.items);
 },[]);
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:'Unable to load billing configuration.'));},[load]);
 async function saveDiscount(event:React.FormEvent){
  event.preventDefault();setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/dashboard/app/api/admin/v1/discounts',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.trim().toUpperCase(),percentageOff:Number(percentageOff),active:true})});
   const result=await response.json() as {error?:string};
   if(!response.ok)throw new Error(result.error??'Unable to save discount code.');
   setCode('');setNotice('Discount code saved and synchronized with Stripe. It is also available to PayPal checkout.');await load();
  }catch(e){setError(e instanceof Error?e.message:'Unable to save discount code.');}
  finally{setBusy(false);}
 }
 async function deactivate(item:Discount){
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/dashboard/app/api/admin/v1/discounts',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:item.code,percentageOff:item.percentageOff,active:false})});
   const result=await response.json() as {error?:string};
   if(!response.ok)throw new Error(result.error??'Unable to deactivate discount code.');
   setNotice(item.code+' has been deactivated.');await load();
  }catch(e){setError(e instanceof Error?e.message:'Unable to deactivate discount code.');}
  finally{setBusy(false);}
 }
 function changePlan(id:string,patch:Partial<Plan>){setPlans(current=>current.map(plan=>plan.id===id?{...plan,...patch}:plan));}
 async function savePlan(plan:Plan){
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/dashboard/app/api/admin/v1/plans',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    code:plan.code,name:plan.name,active:plan.active,entitlements:plan.entitlements,
    externalPriceId:plan.externalPriceId?.trim()||null,externalPaypalPlanId:plan.externalPaypalPlanId?.trim()||null,
    currency:plan.currency,amountMinor:plan.amountMinor,billingInterval:plan.billingInterval
   })});
   const result=await response.json() as {error?:string};
   if(!response.ok)throw new Error(result.error??'Unable to save plan configuration.');
   setNotice(plan.name+' configuration saved.');await load();
  }catch(e){setError(e instanceof Error?e.message:'Unable to save plan configuration.');}
  finally{setBusy(false);}
 }
 return <main style={{maxWidth:1000,margin:'40px auto',padding:24,fontFamily:'system-ui,sans-serif'}}>
  <h1>Billing administration</h1>
  <p>Configure provider plan mappings and manage discount codes. Customer checkout only offers active plans with a configured provider mapping.</p>
  {error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  <section style={{marginBlock:28}}>
   <h2>Basic plan pricing and provider mappings</h2>
   <p>Prices are stored in minor currency units (USD cents). Monthly Basic is 1172 cents; annual Basic is 14064 cents before an administrator-issued discount. Provider IDs are obtained from the dedicated Stripe and PayPal billing accounts. A mapping cannot be changed after it is saved; a second provider mapping may be added without changing the price.</p>
   {plans.filter(plan=>plan.code==='BASIC_MONTHLY'||plan.code==='BASIC_ANNUAL').map(plan=><article key={plan.id} style={{border:'1px solid #cbd5e1',borderRadius:12,padding:20,marginBlock:12}}>
    <h3>{plan.name}</h3>
    <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={plan.active} onChange={e=>changePlan(plan.id,{active:e.target.checked})} disabled={busy}/> Offer this plan to customers</label>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12,marginBlock:12}}>
     <label style={{display:'grid',gap:5}}>Stripe Price ID<input value={plan.externalPriceId??''} placeholder="price_..." onChange={e=>changePlan(plan.id,{externalPriceId:e.target.value||null})} disabled={busy||!!plan.externalPriceId}/></label>
     <label style={{display:'grid',gap:5}}>PayPal Plan ID<input value={plan.externalPaypalPlanId??''} placeholder="P-..." onChange={e=>changePlan(plan.id,{externalPaypalPlanId:e.target.value||null})} disabled={busy||!!plan.externalPaypalPlanId}/></label>
     <label style={{display:'grid',gap:5}}>Amount (USD cents)<input type="number" min="0" step="1" value={plan.amountMinor??''} onChange={e=>changePlan(plan.id,{amountMinor:e.target.value===''?null:Number(e.target.value)})} disabled={busy||!!plan.externalPriceId||!!plan.externalPaypalPlanId}/></label>
     <label style={{display:'grid',gap:5}}>Billing interval<select value={plan.billingInterval??''} onChange={e=>changePlan(plan.id,{billingInterval:e.target.value||null})} disabled={busy||!!plan.externalPriceId||!!plan.externalPaypalPlanId}><option value="">Not set</option><option value="month">Monthly</option><option value="year">Annual</option></select></label>
    </div>
    <p>Currency: {plan.currency??'Not set'} · Quotas: 5 seats, 4 dashboards</p>
    <button type="button" disabled={busy} onClick={()=>void savePlan(plan)}>Save {plan.name}</button>
   </article>)}
  </section>
  <section style={{border:'1px solid #cbd5e1',borderRadius:12,padding:20,marginBlock:24}}>
   <h2>Create discount code</h2>
   <p>Set the code and percentage manually. The same active discount is used for Stripe and PayPal subscriptions. Percentage terms are immutable after creation; create a new code to offer a different percentage.</p>
   <form onSubmit={saveDiscount} style={{display:'flex',flexWrap:'wrap',gap:12,alignItems:'end'}}>
    <label style={{display:'grid',gap:6}}>Code<input required minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9_-]{2,63}" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} disabled={busy}/></label>
    <label style={{display:'grid',gap:6}}>Discount percentage<input required type="number" min="1" max="99" step="1" value={percentageOff} onChange={e=>setPercentageOff(e.target.value)} disabled={busy}/></label>
    <button type="submit" disabled={busy||!code.trim()}>Create discount</button>
   </form>
  </section>
  <section>
   <h2>Existing discount codes</h2>
   {items.length===0?<p>No discount codes have been created.</p>:<div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}>
    <thead><tr><th scope="col" style={{textAlign:'left'}}>Code</th><th scope="col">Discount</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.id}><td>{item.code}</td><td style={{textAlign:'center'}}>{item.percentageOff}%</td><td style={{textAlign:'center'}}>{item.active?'Active':'Inactive'}</td><td style={{textAlign:'center'}}>{item.active?<button type="button" disabled={busy} onClick={()=>void deactivate(item)}>Deactivate</button>:<span>—</span>}</td></tr>)}</tbody>
   </table></div>}
  </section>
 </main>;
}
