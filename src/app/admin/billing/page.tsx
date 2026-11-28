'use client';
import {useCallback,useEffect,useState} from 'react';
type Discount={id:string;code:string;percentageOff:number;active:boolean;createdAt:string;updatedAt:string};
type Page={items:Discount[];nextCursor:string|null};
export default function AdminBillingPage(){
 const [items,setItems]=useState<Discount[]>([]);
 const [code,setCode]=useState('');
 const [percentageOff,setPercentageOff]=useState('10');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const load=useCallback(async()=>{
  const response=await fetch('/dashboard/app/api/admin/v1/discounts?limit=100',{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw new Error(response.status===403?'Administrator access is required.':'Unable to load discount codes.');
  const page=await response.json() as Page;setItems(page.items);
 },[]);
 useEffect(()=>{void load().catch(e=>setError(e instanceof Error?e.message:'Unable to load discounts.'));},[load]);
 async function save(event:React.FormEvent){
  event.preventDefault();setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch('/dashboard/app/api/admin/v1/discounts',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.trim().toUpperCase(),percentageOff:Number(percentageOff),active:true})});
   const result=await response.json() as {error?:string;discount?:Discount};
   if(!response.ok)throw new Error(result.error??'Unable to save discount code.');
   setCode('');setNotice('Discount code saved and synchronized with Stripe.');await load();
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
 return <main style={{maxWidth:900,margin:'40px auto',padding:24,fontFamily:'system-ui,sans-serif'}}>
  <h1>Billing discounts</h1>
  <p>Create percentage-based discount codes for customer checkout. Codes are synchronized with the configured Stripe account. A code's percentage cannot be edited after creation; create a new code for a different percentage. Deactivated codes cannot be reactivated.</p>
  {error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  <section style={{border:'1px solid #cbd5e1',borderRadius:12,padding:20,marginBlock:24}}>
   <h2>Create discount code</h2>
   <form onSubmit={save} style={{display:'flex',flexWrap:'wrap',gap:12,alignItems:'end'}}>
    <label style={{display:'grid',gap:6}}>Code<input required minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9_-]{2,63}" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} disabled={busy}/></label>
    <label style={{display:'grid',gap:6}}>Discount percentage<input required type="number" min="1" max="100" step="1" value={percentageOff} onChange={e=>setPercentageOff(e.target.value)} disabled={busy}/></label>
    <button type="submit" disabled={busy||!code.trim()}>Create discount</button>
   </form>
  </section>
  <section>
   <h2>Existing codes</h2>
   {items.length===0?<p>No discount codes have been created.</p>:<div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}>
    <thead><tr><th scope="col" style={{textAlign:'left'}}>Code</th><th scope="col">Discount</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
    <tbody>{items.map(item=><tr key={item.id}><td>{item.code}</td><td style={{textAlign:'center'}}>{item.percentageOff}%</td><td style={{textAlign:'center'}}>{item.active?'Active':'Inactive'}</td><td style={{textAlign:'center'}}>{item.active?<button type="button" disabled={busy} onClick={()=>void deactivate(item)}>Deactivate</button>:<span>—</span>}</td></tr>)}</tbody>
   </table></div>}
  </section>
 </main>;
}
