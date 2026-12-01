"use client";
import Link from "next/link";
import { useState } from "react";
export default function DesktopRecovery() {
 const [code,setCode]=useState(""); const [password,setPassword]=useState(""); const [message,setMessage]=useState(""); const [done,setDone]=useState(false); const [replacementCode,setReplacementCode]=useState("");
 async function submit(event:React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const response=await fetch("/dashboard/app/api/auth/desktop-recovery",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({recoveryCode:code.trim(),password})});
  const result=await response.json();
  if(response.ok){setDone(true);setCode("");setPassword("");setReplacementCode(result.recoveryCode);} else setMessage(result.error==="RATE_LIMITED"?"Too many attempts. Wait 15 minutes.":"The recovery code is invalid or already used.");
 }
 return <main className="av-auth"><section className="av-card"><h1>Recover local account</h1>{done?<><p role="status">Password changed and all previous sessions have been revoked. Save your new recovery code; the previous code can no longer be used.</p><pre style={{overflowWrap:"anywhere",userSelect:"all"}}>{replacementCode}</pre><button type="button" onClick={()=>void navigator.clipboard.writeText(replacementCode)}>Copy new recovery code</button><p><Link href="/login">Sign in</Link></p></>:<><p>Use the one-time code saved when your local account was created.</p><form className="av-form" onSubmit={submit}><label>Recovery code<input required value={code} onChange={e=>setCode(e.target.value)} /></label><label>New password<input required type="password" minLength={12} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} /></label><button disabled={code.trim().length!==64||password.length<12}>Reset password</button></form>{message?<p role="alert">{message}</p>:null}</>}<p><Link href="/login">Back to sign in</Link></p></section></main>;
}
