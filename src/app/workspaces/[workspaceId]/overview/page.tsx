'use client';
import Link from 'next/link';
import {useParams} from 'next/navigation';
import {useWorkspacePermission} from '../../../../components/workspace/WorkspacePermissions';

export default function WorkspaceOverview(){
 const {workspaceId}=useParams<{workspaceId:string}>();
 const root='/dashboard/app/workspaces/'+encodeURIComponent(workspaceId);
 const canSeeData=useWorkspacePermission('datasets.read');
 const canSeeReports=useWorkspacePermission('reports.read');
 const canSeeMonitoring=useWorkspacePermission('monitoring.read');
 const canCreate=useWorkspacePermission('views.manage');
 return <main className="av-page" style={{minHeight:'65vh'}}>
  <header className="av-page-header"><div><h1>Workspace overview</h1><p>Your starting point for dashboards, business data and reporting.</p></div>{canCreate?<Link href={root+'/studio?create=1'} className="av-button-primary">Create a dashboard</Link>:null}</header>
  <section className="av-card-grid" aria-label="Workspace areas">
   <article className="av-card"><h2>Dashboards</h2><p>Open saved dashboards and review business performance.</p><Link href={root}>View dashboards</Link></article>
   {canSeeData?<article className="av-card"><h2>Data</h2><p>Upload files, manage datasets and connect business data sources.</p><Link href={root+'/data'}>Open data</Link></article>:null}
   {canSeeReports?<article className="av-card"><h2>Reports</h2><p>View and manage reports for this workspace.</p><Link href={root+'/reports'}>Open reports</Link></article>:null}
   {canSeeMonitoring?<article className="av-card"><h2>Monitoring</h2><p>Check workspace processing and operational alerts.</p><Link href={root+'/monitoring'}>Open monitoring</Link></article>:null}
   <article className="av-card"><h2>Settings</h2><p>Manage workspace details, access and subscription settings.</p><Link href={root+'/settings'}>Open settings</Link></article>
  </section>
 </main>;
}
