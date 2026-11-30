"use client";
// Dashboard-only transport. Concurrent 401 responses share one same-origin refresh,
// including across tabs. Only safe reads and the read-only dataset preview may be replayed.
// Failed network requests are reported to the PWA status UI; unsafe operations are never replayed.
let renewal:Promise<boolean>|null=null;
function reportInterruptedRequest():void{
 if(typeof window!=="undefined")window.dispatchEvent(new Event("averidi:request-interrupted"));
}
async function renewSessionOnce():Promise<boolean>{
 try{
  const response=await fetch("/dashboard/app/api/auth/refresh",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:"{}"});
  return response.ok;
 }catch{reportInterruptedRequest();return false;}
}
async function renewSessionAfterLock(force:boolean):Promise<boolean>{
 if(force)return renewSessionOnce();
 try{
  const current=await fetch("/dashboard/app/api/auth/me",{method:"GET",credentials:"same-origin",cache:"no-store"});
  if(current.ok)return true;
  if(current.status!==401)return false;
 }catch{reportInterruptedRequest();return false;}
 return renewSessionOnce();
}
export async function refreshDashboardSession(force=false):Promise<boolean>{
 if(!renewal){
  renewal=(async()=>{
   try{
    if(typeof navigator!=="undefined"&&navigator.locks)return await navigator.locks.request("averidi-dashboard-session-refresh",()=>renewSessionAfterLock(force));
    return await renewSessionOnce();
   }catch{return false;}
  })();
  void renewal.then(()=>{renewal=null;},()=>{renewal=null;});
 }
 return renewal;
}
export async function dashboardAuthenticatedFetch(input:string,init:RequestInit={}):Promise<Response>{
 const method=(init.method??"GET").toUpperCase();
 const options:RequestInit={...init,credentials:"same-origin",cache:init.cache??"no-store"};
 let response:Response;
 try{response=await fetch(input,options);}
 catch(error){if(!(error instanceof DOMException&&error.name==="AbortError"))reportInterruptedRequest();throw error;}
 if(response.status!==401||init.signal?.aborted)return response;
 const refreshed=await refreshDashboardSession();
 if(!refreshed||init.signal?.aborted)return response;
 let isDatasetPreview=false;
 try{
  const path=new URL(input,"https://dashboard.invalid").pathname,parts=path.split("/");
  isDatasetPreview=parts.length===8&&parts[1]==="dashboard"&&parts[2]==="app"&&parts[3]==="api"&&parts[4]==="workspaces"&&Boolean(parts[5])&&parts[6]==="datasets"&&parts[7]==="preview";
 }catch{}
 const retryable=method==="GET"||method==="HEAD"||(method==="POST"&&isDatasetPreview);
 if(!retryable)return response;
 try{return await fetch(input,options);}
 catch(error){if(!(error instanceof DOMException&&error.name==="AbortError"))reportInterruptedRequest();throw error;}
}
