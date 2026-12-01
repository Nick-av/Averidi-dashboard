
"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
export default function AcceptWorkspaceInvitationPage(){
 const [token,setToken]=useState(""),[status,setStatus]=useState<"loading"|"ready"|"accepted"|"login"|"invalid"|"mismatch"|"error">("loading"),[workspaceId,setWorkspaceId]=useState(""),[busy,setBusy]=useState(false),[desktopMode,setDesktopMode]=useState(false);
 useEffect(()=>{const value=new URLSearchParams(window.location.search).get("token")??"";setToken(value);setStatus(/^[A-Za-z0-9_-]{43}$/.test(value)?"ready":"invalid");fetch("/dashboard/app/api/auth/desktop-setup",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>setDesktopMode(data?.desktopMode===true)).catch(()=>setDesktopMode(false));},[]);
 async function accept(){setBusy(true);try{
  const response=await fetch("/dashboard/app/api/invitations/accept",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})}),result=await response.json();
  if(response.status===401){setStatus("login");return;}
  if(response.status===403&&result.error==="INVITATION_EMAIL_MISMATCH"){setStatus("mismatch");return;}
  if(!response.ok||typeof result.workspaceId!=="string"){setStatus("invalid");return;}
  setWorkspaceId(result.workspaceId);setStatus("accepted");
 }catch{setStatus("error");}finally{setBusy(false);}}
 const loginHref="/login?next="+encodeURIComponent("/dashboard/app/invitations/accept?token="+token);
 const signupHref=desktopMode?"/desktop-register?token="+encodeURIComponent(token):"/signup?next="+encodeURIComponent("/dashboard/app/invitations/accept?token="+token);
 return <main style={{maxWidth:560,margin:"64px auto",padding:24,fontFamily:"system-ui"}}><h1>Join an Averidi workspace</h1>
  {status==="loading"?<p role="status">Checking invitation…</p>:null}
  {status==="ready"?<><p>This secure invitation is for a workspace on Averidi. Sign in with the verified email address that received the invitation, then accept it.</p><button type="button" disabled={busy} onClick={()=>void accept()}>{busy?"Accepting…":"Accept invitation"}</button></>:null}
  {status==="login"?<><p>Sign in or create an Averidi account using the email address that received this invitation. After signing in, Averidi will return you to this invitation automatically.</p><p><Link href={loginHref}>Sign in to continue</Link> · <Link href={signupHref}>Create account</Link></p></>:null}
  {status==="mismatch"?<p role="alert">This invitation was sent to a different email address. Sign in with the verified account that received the invitation.</p>:null}
  {status==="invalid"?<p role="alert">This invitation is invalid, expired, already used or has been revoked. Ask the workspace owner to send a new invitation.</p>:null}
  {status==="error"?<p role="alert">We could not accept this invitation because of a connection problem. Try again.</p>:null}
  {status==="accepted"?<><p role="status">You have joined the workspace.</p><Link href={"/workspaces/"+encodeURIComponent(workspaceId)+"/overview"}>Open workspace</Link></>:null}
 </main>;
}
