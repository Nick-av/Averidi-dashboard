'use client';
import {useState} from 'react';
import Link from 'next/link';
import {useWorkspacePermission,useWorkspaceRole} from '../../../../components/workspace/WorkspacePermissions';
import {useParams} from 'next/navigation';
import {dashboardRequest,useDashboardResource,workspaceApi,workspacePageStyle} from '../../../../components/workspace/client';
import ResourceStatus from '../../../../components/workspace/ResourceStatus';
import WorkspacePresentationForm from '../../../../components/workspace/WorkspacePresentationForm';
export default function SettingsPage(){
 const {workspaceId}=useParams<{workspaceId:string}>(),role=useWorkspaceRole();
 const canReadConnections=useWorkspacePermission('connectors.read'),canReadDashboards=useWorkspacePermission('views.read'),canReadMetrics=useWorkspacePermission('analysis.read'),canReadData=useWorkspacePermission('datasets.read'),canReadJobs=useWorkspacePermission('jobs.read'),canReadTeams=useWorkspacePermission('teams.read');
 const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=useDashboardResource<{workspaces:{role:string;workspace:{id:string;name:string}}[]}>('/dashboard/app/api/workspaces');
 const current=resource.data?.workspaces.find(item=>item.workspace.id===workspaceId);
 async function rename(){setBusy(true);setError('');setNotice('');try{await dashboardRequest(workspaceApi(workspaceId),{method:'PATCH',body:JSON.stringify({name:name.trim()})});setNotice('Workspace name updated.');setName('');resource.reload();}catch(error){setError(error instanceof Error?error.message:'Unable to save.');}finally{setBusy(false);}}
 const root='/workspaces/'+encodeURIComponent(workspaceId);
 const card:React.CSSProperties={border:'1px solid #d7e0ea',borderRadius:12,padding:18,minWidth:0,background:'#fff'};
 const link=(href:string,label:string,description:string)=><li key={href} style={{marginBottom:10}}><Link href={href} style={{fontWeight:650}}>{label}</Link><p style={{margin:'4px 0 0',color:'#526779'}}>{description}</p></li>;
 const section=(id:string,title:string,description:string,items:React.ReactNode[])=><section id={id} aria-labelledby={id+'-heading'} style={card}><h2 id={id+'-heading'}>{title}</h2><p>{description}</p><ul style={{paddingLeft:20,marginBottom:0}}>{items}</ul></section>;
 const advanced:React.ReactNode[]=[];
 if(canReadMetrics)advanced.push(link(root+'/metrics','Custom metrics','Review and manage workspace-specific metric definitions.'));
 if(canReadData)advanced.push(link(root+'/relationships','Data relationships','Review how datasets are connected.'));
 if(canReadJobs)advanced.push(link(root+'/jobs','Jobs and schedules','Inspect background processing and scheduled work.'));
 if(canReadTeams)advanced.push(link(root+'/teams','Teams','Organize workspace members into teams.'));
 if(role==='OWNER')advanced.push(link(root+'/activity','Workspace activity','Review the workspace audit history.'));
 advanced.push(link('/organizations','Organizations','Manage organization-level grouping separately from workspace access.'));
 return <main style={{...workspacePageStyle,display:'grid',gap:18}}>
  <header><h1>Settings</h1><p>Manage your account and this workspace from one place. Each section contains the settings for that part of Averidi.</p></header>
  {section('account-settings','Account','Your personal Dashboard account and sign-in sessions.',[
   link('/settings','Account settings','Update your profile, review active sessions and manage account deletion.'),
   link('/activity','Account activity','Review activity associated with your account.')
  ])}
  <section id="workspace-settings" aria-labelledby="workspace-settings-heading" style={card}>
   <h2 id="workspace-settings-heading">Workspace</h2><p>Change this workspace’s name and presentation.</p>
   <ResourceStatus {...resource}/>
   {current?<><p><strong>{current.workspace.name}</strong> · Your role: {({OWNER:"Owner",ADMINISTRATOR:"Administrator",EDITOR:"Editor",VIEWER:"Viewer"} as Record<string,string>)[current.role]??current.role}</p>{current.role==='OWNER'?<form onSubmit={event=>{event.preventDefault();void rename();}}><label>New workspace name <input required minLength={2} maxLength={120} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>{' '}<button disabled={busy||name.trim().length<2}>Save workspace name</button></form>:<p>Only the workspace Owner can change its name.</p>}</>:null}
   <WorkspacePresentationForm workspaceId={workspaceId} canEdit={current?.role==='OWNER'}/>
   {error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  </section>
  {['OWNER','ADMINISTRATOR'].includes(role)?section('members-permissions-settings','Members and permissions','Control who can access the workspace and what they can do.',[
   link(root+'/members','Members and invitations','Invite people, review membership and manage workspace roles.'),
   ...(role==='OWNER'?[link(root+'/roles','Roles and permissions','Create and assign custom permission profiles.')]:[])
  ]):null}
  {role==='OWNER'?section('billing-settings','Subscription and billing','Manage the workspace plan, payments and capacity.',[
   link(root+'/billing','Subscription and billing','Review plans, subscription status, payment actions and invoices.'),
   link(root+'/usage','Plan usage','See current workspace capacity and plan limits.')
  ]):null}
  {canReadConnections?section('connections-settings','Connections','Manage external data connections and API sources.',[
   link(root+'/connectors','Connections','Connect supported services and review import status.'),
   link(root+'/custom-sources','API sources and webhooks','Configure approved APIs and signed data webhooks.')
  ]):null}
  {canReadDashboards?section('sharing-settings','Sharing','Control access to dashboards shared with workspace members.',[
   link(root+'/sharing','Dashboard sharing','Manage dashboard access and open dashboards shared with you.')
  ]):null}
  {advanced.length?section('advanced-settings','Advanced settings','Specialized workspace configuration and operational tools.',advanced):null}
 </main>;
}
