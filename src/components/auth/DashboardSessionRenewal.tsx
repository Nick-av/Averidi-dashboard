"use client";

import {useEffect} from "react";
import {refreshDashboardSession} from "../../lib/dashboard-authenticated-fetch";

/**
 * Keeps an active Dashboard browser session alive without waiting for an API
 * request to fail. The server remains authoritative for session validity.
 */
export default function DashboardSessionRenewal(){
 useEffect(()=>{
  let lastAttempt=Date.now();
  let running=false;
  const renew=async()=>{
   if(running||document.visibilityState!=="visible")return;
   running=true;
   lastAttempt=Date.now();
   try{
    const identity=await fetch("/dashboard/app/api/auth/me",{
     method:"GET",credentials:"same-origin",cache:"no-store",
    });
    if(identity.ok)await refreshDashboardSession(true);
   }catch{
    // A transient network failure must not sign the user out.
   }finally{running=false;}
  };
  const interval=window.setInterval(()=>{void renew();},12*60*1000);
  const onVisibilityChange=()=>{
   if(document.visibilityState==="visible"&&Date.now()-lastAttempt>=8*60*1000)void renew();
  };
  document.addEventListener("visibilitychange",onVisibilityChange);
  return ()=>{
   window.clearInterval(interval);
   document.removeEventListener("visibilitychange",onVisibilityChange);
  };
 },[]);
 return null;
}
