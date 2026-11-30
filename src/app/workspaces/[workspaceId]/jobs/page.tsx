'use client';
import {useWorkspacePresentation} from '../../../../components/workspace/WorkspacePresentation';
import {useCustomPermission} from '../../../../components/workspace/WorkspacePermissions';
import {useState} from 'react';
import {useParams} from 'next/navigation';
import {dashboardRequest,displayDate,useDashboardResource,workspaceApi,workspacePageStyle} from '../../../../components/workspace/client';
import ResourceStatus from '../../../../components/workspace/ResourceStatus';
type Job={id:string;kind:string;status:string;progress:number;attempts:number;errorCode:string|null;createdAt:string;finishedAt:string|null;cancelRequestedAt:string|null};
type Schedule={id:string;kind:string;intervalSeconds:number;nextRunAt:string;enabled:boolean;lastErrorCode:string|null};
type Connector={id:string;sourceId:string;enabled:boolean;source:{name:string;datasets:{id:string;name:string}[]}};
const jobErrorMessages:Record<string,string>={
 REPORT_IMAGE_LIMIT:'Image output exceeds 12 pages. Choose PDF or narrow the report filters.',
 REPORT_PAGE_LIMIT:'Report exceeds 100 pages. Narrow the report filters.',
 REPORT_OUTPUT_LIMIT:'Report exceeds 32 MB. Narrow the report filters.',
 LEASE_EXPIRED:'The worker stopped before finishing this attempt. The job has been queued for automatic retry.',
 JOB_TIMEOUT:'The job exceeded its execution time limit and will be retried when attempts remain.',
 WORKER_SHUTDOWN:'The worker stopped during shutdown. The job will be retried automatically.',
};
export default function JobsPage(){
 const presentation=useWorkspacePresentation();
 const canManage=useCustomPermission('jobs.manage'),canReadConnections=useCustomPermission('connectors.read'),canRefresh=useCustomPermission('connectors.manage');
 const {workspaceId}=useParams<{workspaceId:string}>(),root=workspaceApi(workspaceId),resource=useDashboardResource<{jobs:Job[]}>(root+'/jobs'),schedules=useDashboardResource<{jobs:Schedule[]}>(root+'/jobs/schedules'),connectors=useDashboardResource<{connectors:Connector[]}>(canReadConnections?root+'/connectors':null);
 const [selection,setSelection]=useState(''),[hours,setHours]=useState(24),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function action(operation:()=>Promise<unknown>,message:string){setBusy(true);setError('');setNotice('');try{await operation();setNotice(message);resource.reload();schedules.reload();}catch(error){setError(error instanceof Error?error.message:'Unable to update jobs.');}finally{setBusy(false);}}
 async function schedule(){const connector=connectors.data?.connectors.find(item=>item.id===selection);const dataset=connector?.source.datasets[0];if(!connector||!dataset)return;await action(()=>dashboardRequest(root+'/jobs/schedules',{method:'POST',body:JSON.stringify({type:'JOB',kind:'SOURCE_REFRESH',payload:{sourceId:connector.sourceId,datasetId:dataset.id},intervalSeconds:hours*3600,nextRunAt:new Date(Date.now()+60000).toISOString()})}),'Source refresh scheduled.');}
 return <main style={workspacePageStyle}><h1>Jobs and schedules</h1><p>View the latest 100 jobs. Refresh to see the latest progress.</p><button onClick={()=>{resource.reload();schedules.reload();}}>Refresh jobs and schedules</button><ResourceStatus {...resource}/>{error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
 {resource.data?.jobs.length===0?<p>No background jobs yet.</p>:null}<ul style={{padding:0,listStyle:'none'}}>{resource.data?.jobs.map(job=><li key={job.id} style={{padding:16,borderBottom:'1px solid #ccd4de'}}><h2>{job.kind.replaceAll('_',' ')}</h2><p>{job.status} · Attempt {job.attempts} · Created {displayDate(job.createdAt,presentation)}</p><progress aria-label={job.kind+' progress'} max={100} value={job.progress}/>{' '}{job.progress}%{job.errorCode?<p role="status">{jobErrorMessages[job.errorCode]??job.errorCode}</p>:null}{job.cancelRequestedAt?<p>Cancellation requested.</p>:null}{['QUEUED','RUNNING'].includes(job.status)?<button disabled={!canManage||busy||!!job.cancelRequestedAt} onClick={()=>void action(()=>dashboardRequest(root+'/jobs/'+encodeURIComponent(job.id),{method:'DELETE'}),'Cancellation requested.')}>Cancel job</button>:null}</li>)}</ul>
 <section><h2>Schedule a source refresh</h2><ResourceStatus {...connectors}/><form onSubmit={event=>{event.preventDefault();void schedule();}}><fieldset disabled={!canManage||!canRefresh||busy||!connectors.data}><legend>Recurring source refresh</legend><p><label>Connection <select aria-label="Connection" required value={selection} onChange={event=>setSelection(event.target.value)}><option value="">Choose a connected source</option>{connectors.data?.connectors.filter(item=>item.enabled&&item.source.datasets.length).map(item=><option key={item.id} value={item.id}>{item.source.name}</option>)}</select></label></p><p><label>Repeat every (hours) <input required type="number" min={1} max={720} step={1} value={hours} onChange={event=>setHours(Number(event.target.value))}/></label></p><button type="submit">Schedule refresh</button></fieldset></form></section>
 <section><h2>Refresh schedules</h2><ResourceStatus {...schedules}/><ul>{schedules.data?.jobs.map(schedule=><li key={schedule.id}>{schedule.kind} · {schedule.enabled?'Enabled':'Disabled'} · Every {schedule.intervalSeconds/3600} hours · Next {displayDate(schedule.nextRunAt,presentation)}{schedule.lastErrorCode?' · '+schedule.lastErrorCode:''}{' '}{schedule.enabled?<button disabled={!canManage||busy} onClick={()=>void action(()=>dashboardRequest(root+'/jobs/schedules',{method:'DELETE',body:JSON.stringify({type:'JOB',id:schedule.id})}),'Schedule disabled.')}>Disable schedule</button>:null}</li>)}</ul></section></main>;
}
