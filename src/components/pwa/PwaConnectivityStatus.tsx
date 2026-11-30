"use client";
import { useCallback, useEffect, useRef, useState } from "react";
type ConnectionState = "checking" | "connected" | "offline" | "unavailable";
const HEALTH_URL = "/dashboard/app/api/health/ready";
const CHECK_INTERVAL_MS = 60_000;
const REQUEST_INTERRUPTED_EVENT = "averidi:request-interrupted";
/** Reports hosted-service connectivity without caching or exposing customer data. */
export default function PwaConnectivityStatus() {
 const [connection,setConnection]=useState<ConnectionState>("connected");
 const probeId=useRef(0);
 const [requestInterrupted,setRequestInterrupted]=useState(false);
 const [checking,setChecking]=useState(false);
 const checkConnection=useCallback(async()=>{
  if(!navigator.onLine){setConnection("offline");setChecking(false);return;}
  const currentProbe=++probeId.current;
  setChecking(true);
  const controller=new AbortController();
  const timeout=window.setTimeout(()=>controller.abort(),8_000);
  try{
   const response=await fetch(HEALTH_URL,{method:"GET",credentials:"omit",cache:"no-store",headers:{Accept:"application/json"},signal:controller.signal});
   if(currentProbe===probeId.current)setConnection(navigator.onLine?(response.ok?"connected":"unavailable"):"offline");
  }catch{if(currentProbe===probeId.current)setConnection(navigator.onLine?"unavailable":"offline");}
  finally{window.clearTimeout(timeout);if(currentProbe===probeId.current)setChecking(false);}
 },[]);
 useEffect(()=>{
  const onOffline=()=>{probeId.current++;setConnection("offline");setChecking(false);};
  const onOnline=()=>void checkConnection();
  const onVisibilityChange=()=>{if(document.visibilityState==="visible")void checkConnection();};
  const onRequestInterrupted=()=>{setRequestInterrupted(true);void checkConnection();};
  window.addEventListener("offline",onOffline);
  window.addEventListener("online",onOnline);
  window.addEventListener(REQUEST_INTERRUPTED_EVENT,onRequestInterrupted);
  document.addEventListener("visibilitychange",onVisibilityChange);
  const interval=window.setInterval(()=>{if(document.visibilityState==="visible")void checkConnection();},CHECK_INTERVAL_MS);
  void checkConnection();
  return()=>{
   window.clearInterval(interval);
   window.removeEventListener("offline",onOffline);
   window.removeEventListener("online",onOnline);
   window.removeEventListener(REQUEST_INTERRUPTED_EVENT,onRequestInterrupted);
   document.removeEventListener("visibilitychange",onVisibilityChange);
  };
 },[checkConnection]);
 if(connection==="connected"&&!requestInterrupted)return null;
 const offline=connection==="offline",unavailable=connection==="unavailable";
 const title=offline?"You're offline":unavailable?"Averidi Dashboard is temporarily unavailable":connection==="checking"?"Checking your connection":"A request was interrupted";
 const message=offline
  ?"Reconnect to the internet to access your account, workspace data and Dashboard services. Changes are not saved or queued while offline."
  :unavailable
   ?"Your device appears to be online, but Averidi's server is not responding successfully. Please try again when the service is available."
   :connection==="checking"
    ?"Checking whether the hosted Dashboard is reachable."
    :"Your connection was interrupted during a request. The operation may not have completed. Check its result before trying again.";
 return <aside role="status" aria-live="polite" aria-atomic="true" style={{position:"fixed",zIndex:1100,top:"max(12px, env(safe-area-inset-top))",left:"50%",transform:"translateX(-50%)",width:"min(560px, calc(100vw - 32px))",boxSizing:"border-box",padding:"14px 16px",border:"1px solid var(--av-border, #ccd9e5)",borderRadius:"12px",background:"var(--av-surface, #fff)",color:"var(--av-ink, #172d45)",boxShadow:"0 8px 28px rgba(16,44,72,.16)"}}>
  <strong style={{display:"block",marginBottom:"4px"}}>{title}</strong>
  <p style={{margin:0,color:"var(--av-muted, #526779)",fontSize:"13px",lineHeight:1.5}}>{message}</p>
  <div style={{display:"flex",alignItems:"center",gap:"12px",marginTop:"10px"}}>
   <button type="button" onClick={()=>void checkConnection()} disabled={checking||offline}>{checking?"Checking…":"Check connection"}</button>
   {requestInterrupted&&connection==="connected"&&<button type="button" onClick={()=>setRequestInterrupted(false)}>Dismiss</button>}
  </div>
 </aside>;
}
