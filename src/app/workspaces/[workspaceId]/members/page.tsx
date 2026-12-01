
"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {useWorkspaceRole} from "../../../../components/workspace/WorkspacePermissions";
type Member={userId:string;role:"OWNER"|"ADMINISTRATOR"|"EDITOR"|"VIEWER";isCurrentUser?:boolean};
type Invitation={id:string;invitedEmail:string|null;role:string;expiresAt:string;revokedAt:string|null;acceptedAt:string|null};
type InvitationStatus="Pending"|"Accepted"|"Expired"|"Revoked";
function rolePermissionSummary(role:string){
 if(role==="OWNER")return "Full workspace control: manage members and roles, billing, ownership, data, dashboards, reports, connections and settings.";
 if(role==="ADMINISTRATOR")return "Manage members and invitations, and work across workspace data, dashboards, reports, connections and operational settings. Cannot manage billing, transfer ownership or create custom permission profiles.";
 if(role==="EDITOR")return "Read and update permitted datasets, confirm analysis, create and edit dashboards, generate reports, manage connections and operational work. Cannot administer workspace membership or billing.";
 return "View permitted datasets, dashboards, reports, monitoring and connection status, and download permitted exports. Cannot change workspace data or settings.";
}

function invitationStatus(invite:Invitation):InvitationStatus{
 if(invite.acceptedAt)return "Accepted";
 if(invite.revokedAt)return "Revoked";
 if(new Date(invite.expiresAt).getTime()<=Date.now())return "Expired";
 return "Pending";
}
export default function WorkspacePeoplePage(){
 const {workspaceId}=useParams<{workspaceId:string}>(),currentRole=useWorkspaceRole(),isOwner=currentRole==="OWNER",root="/dashboard/app/api/workspaces/"+encodeURIComponent(workspaceId);
 const [members,setMembers]=useState<Member[]>([]),[invites,setInvites]=useState<Invitation[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [role,setRole]=useState<"EDITOR"|"VIEWER">("VIEWER"),[email,setEmail]=useState(""),[localInviteUrl,setLocalInviteUrl]=useState("");
 async function refresh(){
  const [people,invitations]=await Promise.all([fetch(root+"/members",{credentials:"same-origin",cache:"no-store"}),fetch(root+"/invitations",{credentials:"same-origin",cache:"no-store"})]);
  if(!people.ok||!invitations.ok)throw new Error(people.status===403||invitations.status===403?"Only workspace owners and administrators can manage members and invitations.":"Unable to load workspace access.");
  const p:{members:Member[]}=await people.json(),i:{invitations:Invitation[]}=await invitations.json();setMembers(p.members);setInvites(i.invitations);
 }
 useEffect(()=>{let active=true;Promise.all([fetch(root+"/members",{credentials:"same-origin",cache:"no-store"}),fetch(root+"/invitations",{credentials:"same-origin",cache:"no-store"})]).then(async([people,invitations])=>{
  if(!people.ok||!invitations.ok)throw new Error(people.status===403||invitations.status===403?"Only workspace owners and administrators can manage members and invitations.":"Unable to load workspace access.");
  return {people:(await people.json()) as {members:Member[]},invitations:(await invitations.json()) as {invitations:Invitation[]}};
 }).then(data=>{if(active){setMembers(data.people.members);setInvites(data.invitations.invitations);}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Unable to load members.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false};},[root]);
 async function request(path:string,method:"POST"|"PATCH"|"DELETE",body?:object){
  setBusy(true);setError("");setNotice("");
  try{const response=await fetch(root+path,{method,credentials:"same-origin",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined}),result:Record<string,unknown>=await response.json();
   if(!response.ok)throw new Error(response.status===409?"This person is already a workspace member, or the membership changed.":typeof result.message==="string"?result.message:typeof result.error==="string"?result.error:"Unable to update workspace.");
   await refresh();if(path==="/invitations"){setEmail("");if(typeof result.invitationUrl==="string"){setLocalInviteUrl(result.invitationUrl);setNotice("Local invitation created. Share this link with the invited person; it expires in seven days.");}else{setLocalInviteUrl("");setNotice("Invitation email sent. It expires in seven days.");}}else setNotice("Workspace access updated.");
  }catch(e){setError(e instanceof Error?e.message:"Workspace update failed.");}finally{setBusy(false);}
 }
 return <main style={{maxWidth:880,margin:"40px auto",padding:20,fontFamily:"system-ui"}}>
  <p><a href={"/dashboard/app/workspaces/"+encodeURIComponent(workspaceId)+"/studio"}>Back to Studio</a></p><h1>Workspace members and invitations</h1>
  <section aria-labelledby="role-guide"><h2 id="role-guide">Workspace roles</h2><p>Review what each role can do before assigning it:</p><ul>{(["OWNER","ADMINISTRATOR","EDITOR","VIEWER"] as const).map(item=><li key={item}><strong>{({OWNER:"Owner",ADMINISTRATOR:"Administrator",EDITOR:"Editor",VIEWER:"Viewer"} as const)[item]}</strong> — {rolePermissionSummary(item)}</li>)}</ul><p>Only an Owner can appoint another Administrator or Owner. Administrators can manage Editor and Viewer access, but cannot change Owner or Administrator roles.</p></section><p>Invitations expire after seven days and can be revoked before acceptance. In the desktop application, an invitation link is created locally and can be shared directly without email.</p>
  {loading?<p role="status">Loading workspace access…</p>:null}{error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  {!loading&&!error?<><section><h2>Members</h2><ul>{members.map(member=><li key={member.userId} style={{marginBottom:12}}><code>{member.userId}</code> — {({OWNER:"Owner",ADMINISTRATOR:"Administrator",EDITOR:"Editor",VIEWER:"Viewer"} as Record<string,string>)[member.role]}{" "}
   <select aria-label={"Role for "+member.userId} value={member.role} disabled={busy||(currentRole==="ADMINISTRATOR"&&(member.role==="OWNER"||member.role==="ADMINISTRATOR"||member.isCurrentUser===true))} onChange={e=>{const nextRole=e.target.value;if(window.confirm("Assign "+({OWNER:"Owner",ADMINISTRATOR:"Administrator",EDITOR:"Editor",VIEWER:"Viewer"} as Record<string,string>)[nextRole]+" to this member?\n\n"+rolePermissionSummary(nextRole)))void request("/members/"+encodeURIComponent(member.userId),"PATCH",{role:nextRole});}}>{(isOwner?["OWNER","ADMINISTRATOR","EDITOR","VIEWER"]:["EDITOR","VIEWER"]).map(option=><option key={option} value={option}>{({OWNER:"Owner",ADMINISTRATOR:"Administrator",EDITOR:"Editor",VIEWER:"Viewer"} as Record<string,string>)[option]}</option>)}</select>{" "}
   <button type="button" disabled={busy||(currentRole==="ADMINISTRATOR"&&(member.role==="OWNER"||member.role==="ADMINISTRATOR"||member.isCurrentUser===true))} onClick={()=>{if(window.confirm("Remove this member from the workspace?"))void request("/members/"+encodeURIComponent(member.userId),"DELETE");}}>Remove</button>
  </li>)}</ul></section>
  <section><h2>Invite a member</h2><form onSubmit={e=>{e.preventDefault();void request("/invitations","POST",{email,role});}}>
   <label>Email address <input type="email" autoComplete="email" required maxLength={254} value={email} disabled={busy} onChange={e=>setEmail(e.target.value)}/></label>{" "}
   <label>Role <select value={role} disabled={busy} onChange={e=>setRole(e.target.value as "EDITOR"|"VIEWER")}><option value="VIEWER">Viewer</option><option value="EDITOR">Editor</option></select></label>{" "}
   <button type="submit" disabled={busy||!email.trim()}>{busy?"Sending…":"Send invitation"}</button>
  </form></section>
  <section><h2>Invitations</h2>{localInviteUrl?<p role="status">Invitation link: <a href={localInviteUrl}>{localInviteUrl}</a> <button type="button" onClick={()=>void navigator.clipboard.writeText(new URL(localInviteUrl,window.location.origin).toString())}>Copy invitation link</button></p>:null}{invites.length===0?<p>No invitations yet.</p>:<ul>{invites.map(invite=>{const status=invitationStatus(invite);return <li key={invite.id} style={{marginBottom:10}}>
   <strong>{invite.invitedEmail??"Legacy invitation"}</strong> — {invite.role} — <span>{status}</span> — Expires {new Date(invite.expiresAt).toLocaleString()}
   {status==="Pending"?<>{" "}<button disabled={busy} type="button" onClick={()=>{if(window.confirm("Revoke this invitation? The link will stop working."))void request("/invitations/"+encodeURIComponent(invite.id),"DELETE");}}>Revoke</button></>:null}
  </li>;})}</ul>}</section></>:null}
 </main>;
}
