'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {dashboardAuthenticatedFetch} from '../../lib/dashboard-authenticated-fetch';
import {useWorkspacePermission} from './WorkspacePermissions';
import {useWorkspacePresentation} from './WorkspacePresentation';
import {displayDate,workspaceApi} from './client';
type Freshness={dataset:{name:string;version:number|null;status:string};source:{name:string;kind:string;status:string;lastSyncedAt:string|null;connectorId:string|null}|null;lastDataUpdateAt:string|null;lastSourceSyncAt:string|null;lastCalculationAt:string|null;calculationStatus:string;processingStatus:string;progress:number|null;refreshFailedAt:string|null;calculationFailedAt:string|null;connectorId:string|null};
const labels:Record<string,string>={UPDATING:'Updating data',CALCULATING:'Calculating metrics',REFRESH_FAILED:'Data refresh failed',CALCULATION_FAILED:'Calculation failed',NEEDS_REVIEW:'Needs review',READY:'Calculations complete',NOT_CALCULATED:'Not calculated yet'};
export default function DashboardFreshness({workspaceId,viewId}:{workspaceId:string;viewId:string}){
 const root=workspaceApi(workspaceId),canRefresh=useWorkspacePermission('connectors.manage'),canUpdate=useWorkspacePermission('datasets.write'),presentation=useWorkspacePresentation();
 const [data,setData]=useState<Freshness|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async()=>{try{const response=await dashboardAuthenticatedFetch(root+'/views/'+encodeURIComponent(viewId)+'/freshness',{cache:'no-store'});const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error??'Unable to check dashboard status.');setData(body as Freshness);setError('');}catch(e){setError(e instanceof Error?e.message:'Unable to check dashboard status.');}finally{setLoading(false);}},[root,viewId]);
 useEffect(()=>{void load();const interval=setInterval(()=>void load(),30000);return()=>clearInterval(interval);},[load]);
 async function refreshSource(){if(!data?.connectorId)return;setBusy(true);setError('');setNotice('');try{const response=await dashboardAuthenticatedFetch(root+'/connectors/'+encodeURIComponent(data.connectorId)+'/refresh',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()}});const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.message??body.error??'The source refresh could not be started.');setNotice('Source refresh queued. This dashboard will show the new data after processing and calculation finish.');await load();}catch(e){setError(e instanceof Error?e.message:'The source refresh could not be started.');}finally{setBusy(false);}}
 if(loading&&!data)return <section aria-label="Dashboard freshness" style={{margin:'12px 0',padding:12,border:'1px solid #d8e1ed',borderRadius:10}}><p role="status">Checking data and calculation status…</p></section>;
 return <section aria-label="Dashboard freshness" style={{margin:'12px 0',padding:12,border:'1px solid #d8e1ed',borderRadius:10,background:'#fff'}}>
  <div style={{display:'flex',gap:12,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between'}}>
   <div><strong>Data status: {data?labels[data.processingStatus]??data.processingStatus:'Unavailable'}</strong>{data?.progress!==null&&data?.progress!==undefined?' · '+data.progress+'%':''}<p style={{margin:'6px 0 0'}}>Last successful data update: {data?.lastDataUpdateAt?displayDate(data.lastDataUpdateAt,presentation):'Not recorded'} · Last calculation: {data?.lastCalculationAt?displayDate(data.lastCalculationAt,presentation):'Not calculated'}</p>{data?.lastSourceSyncAt?<p style={{margin:'4px 0 0'}}>Last successful source sync: {displayDate(data.lastSourceSyncAt,presentation)}</p>:null}</div>
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{data?.connectorId&&canRefresh?<button type="button" disabled={busy} onClick={()=>void refreshSource()}>{busy?'Starting refresh…':'Refresh source'}</button>:null}{!data?.connectorId&&canUpdate?<Link href={'/workspaces/'+encodeURIComponent(workspaceId)+'/data'}>Update dataset</Link>:null}<button type="button" disabled={loading||busy} onClick={()=>void load()}>Check for updates</button></div>
  </div>
  {data?.refreshFailedAt?<p role="alert">The latest data refresh failed ({displayDate(data.refreshFailedAt,presentation)}). The dashboard continues to show the last successfully processed data.</p>:null}
  {data?.calculationFailedAt?<p role="alert">The latest calculation failed ({displayDate(data.calculationFailedAt,presentation)}). The previous successful calculation time remains shown above.</p>:null}
  {error?<p role="alert">{error}</p>:null}{notice?<p role="status">{notice}</p>:null}
  {data?.processingStatus==='UPDATING'||data?.processingStatus==='CALCULATING'?<p role="status">Processing is still underway. The figures shown remain from the last completed calculation.</p>:null}
  <p style={{margin:'6px 0 0'}}><Link href={'/workspaces/'+encodeURIComponent(workspaceId)+'/jobs'}>View processing history</Link>{' · '}<Link href={'/workspaces/'+encodeURIComponent(workspaceId)+'/monitoring'}>View source health</Link></p>
 </section>;
}
