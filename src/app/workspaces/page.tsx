"use client";
import {useEffect,useState} from "react";
type Workspace={role:string;workspace:{id:string;name:string}};
export default function WorkspaceChooser(){
 const [items,setItems]=useState<Workspace[]>([]);
 const [error,setError]=useState("");
 const [signInNeeded,setSignInNeeded]=useState(false);
 const [createError,setCreateError]=useState("");
 const [inviteError,setInviteError]=useState("");
 const [canCreateWorkspace,setCanCreateWorkspace]=useState(false);
 const [loading,setLoading]=useState(true);
 const [workspaceName,setWorkspaceName]=useState("");
 const [creating,setCreating]=useState(false);
 const [inviteToken,setInviteToken]=useState("");
 const [accepting,setAccepting]=useState(false);
 useEffect(()=>{
  let active=true;
  fetch("/dashboard/app/api/workspaces",{credentials:"same-origin",cache:"no-store"})
   .then(async response=>{if(!response.ok){setSignInNeeded(response.status===401);throw new Error(response.status===401?"Sign in to use Averidi Dashboard.":"Workspace access is unavailable.");}return response.json() as Promise<{workspaces:Workspace[];canCreateWorkspace:boolean}>;})
   .then(data=>{if(!active)return;setError("");setSignInNeeded(false);setItems(data.workspaces);setCanCreateWorkspace(data.canCreateWorkspace);const explicitChooser=new URLSearchParams(window.location.search).get("choose")==="1";if(!explicitChooser&&data.workspaces.length===1)window.location.replace("/dashboard/app/workspaces/"+encodeURIComponent(data.workspaces[0].workspace.id));})
   .catch(err=>{if(active)setError(err instanceof Error?err.message:"Unable to load workspaces.");})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;};
 },[]);
 async function createWorkspace(){
  if(creating||workspaceName.trim().length<2)return;
  setCreating(true);setCreateError("");
  try{
   const response=await fetch("/dashboard/app/api/workspaces",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:workspaceName.trim()})});
   if(!response.ok)throw new Error(response.status===401?"Sign in before creating a workspace.":response.status===403?"Workspace creation is not available for this account.":"Unable to create the workspace.");
   const data:{workspace:{id:string}}=await response.json();
   window.location.assign("/dashboard/app/workspaces/"+encodeURIComponent(data.workspace.id)+"/studio?create=1");
  }catch(error){setCreateError(error instanceof Error?error.message:"Unable to create workspace.");}
  finally{setCreating(false);}
 }
 async function acceptInvitation(){
  if(accepting||!inviteToken.trim())return;
  setAccepting(true);setInviteError("");
  try{
   const response=await fetch("/dashboard/app/api/invitations/accept",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:inviteToken.trim()})});
   if(!response.ok)throw new Error(response.status===401?"Sign in before accepting an invitation.":"This invitation is invalid, expired, revoked or already used. Ask the workspace owner for a new invitation.");
   const data:{workspaceId:string}=await response.json();
   window.location.assign("/dashboard/app/workspaces/"+encodeURIComponent(data.workspaceId)+"/overview");
  }catch(error){setInviteError(error instanceof Error?error.message:"Unable to accept the invitation.");}
  finally{setAccepting(false);}
 }
 async function signOut(){
  try{
   const response=await fetch("/dashboard/app/api/auth/logout",{method:"POST",credentials:"same-origin"});
   if(!response.ok)throw new Error("Sign out is unavailable. Please try again.");
   window.location.assign("/dashboard/app/signed-out");
  }catch(error){setError(error instanceof Error?error.message:"Unable to sign out.");}
 }
 const card={border:"1px solid #d7e0e8",borderRadius:12,padding:24,minWidth:0} as const;
 return <main className="av-page" style={{maxWidth:900}}>
  <h1>Choose how to get started</h1>
  <p>A workspace is a shared place for your business dashboards, data and team. You can create your own workspace or join one when its owner invites you.</p>
  <p><a href="/dashboard/app/settings">Account settings</a> · <a href="/dashboard/app/demo">Explore a sample dashboard</a></p>
  {loading?<p role="status" aria-live="polite">Checking your workspaces…</p>:null}
  {error?<section className="av-card" role="alert"><h2>Unable to open your workspaces</h2><p>{error}</p>{signInNeeded?<a className="av-button-primary" href="/dashboard/app/login">Sign in</a>:<button type="button" onClick={()=>window.location.reload()}>Try again</button>}</section>:null}
  {!loading&&!error?<section aria-label="Workspace choices" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:20,marginTop:24}}>
   <section className="av-card" aria-labelledby="create-workspace-heading" style={card}>
    <h2 id="create-workspace-heading">Create a workspace</h2>
    <p>Set up a new workspace for a business you manage. You’ll become its owner and can invite teammates and control their access.</p>
    {canCreateWorkspace?<form className="av-form" onSubmit={event=>{event.preventDefault();void createWorkspace();}}>
     <label>Business or workspace name <input required minLength={2} maxLength={120} value={workspaceName} onChange={event=>setWorkspaceName(event.target.value)} disabled={creating}/></label>
     <button type="submit" disabled={creating||workspaceName.trim().length<2}>{creating?"Creating workspace…":"Create workspace"}</button>
    </form>:<p role="status">Workspace creation is currently unavailable for this account. You can still join a workspace using an invitation.</p>}
    {createError?<p role="alert">{createError}</p>:null}
   </section>
   <section className="av-card" aria-labelledby="join-workspace-heading" style={card}>
    <h2 id="join-workspace-heading">Join a workspace</h2>
    <p>Choose this if a business owner or teammate has invited you. Enter the invitation token they shared with you.</p>
    <p>Your invitation assigns your workspace role: an Editor can work with dashboards, while a Viewer has read-only access. Joining gives access only to that workspace, not to the owner’s other workspaces.</p>
    <form className="av-form" onSubmit={event=>{event.preventDefault();void acceptInvitation();}}>
     <label>Workspace invitation token <input required autoComplete="off" maxLength={43} value={inviteToken} onChange={event=>setInviteToken(event.target.value)} disabled={accepting}/></label>
     <button type="submit" disabled={accepting||!inviteToken.trim()}>{accepting?"Joining workspace…":"Join workspace"}</button>
    </form>
    {inviteError?<p role="alert">{inviteError}</p>:null}
   </section>
  </section>:null}
  {!loading&&!error&&items.length>0?<section aria-label="Your workspaces" style={{marginTop:32}}>
   <h2>Your workspaces</h2><p>Open a workspace you already belong to.</p>
   <ul>{items.map(item=><li key={item.workspace.id}><a href={"/dashboard/app/workspaces/"+encodeURIComponent(item.workspace.id)+"/overview"}>{item.workspace.name}</a> — {item.role}{item.role==="OWNER"?<> — <a href={"/dashboard/app/workspaces/"+encodeURIComponent(item.workspace.id)+"/members"}>Manage access</a></>:null}</li>)}</ul>
  </section>:null}
  <button type="button" onClick={signOut} style={{marginTop:24}}>Sign out</button>
 </main>;
}
