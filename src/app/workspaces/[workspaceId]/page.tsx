'use client';
import Link from 'next/link';
import {dashboardAuthenticatedFetch} from '../../../lib/dashboard-authenticated-fetch';
import {useParams} from 'next/navigation';
import {useEffect,useState} from 'react';
import {useWorkspacePermission} from '../../../components/workspace/WorkspacePermissions';
type View={id:string;name:string;datasetId?:string;updatedAt:string;definition?:{template?:string;widgets?:{kind:string;title:string}[]}};
type RecentDataset={id:string;name:string;status:string;updatedAt?:string;metricConfirmationRequired?:boolean};
export default function WorkspaceHome(){
 const {workspaceId}=useParams<{workspaceId:string}>();
 const [views,setViews]=useState<View[]>([]);
 const [recentDatasets,setRecentDatasets]=useState<RecentDataset[]>([]),[recentViewIds,setRecentViewIds]=useState<string[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const canCreate=useWorkspacePermission('views.manage'),canUpload=useWorkspacePermission('datasets.write'),canReadData=useWorkspacePermission('datasets.read');
 const root='/dashboard/app/api/workspaces/'+encodeURIComponent(workspaceId),pageRoot='/workspaces/'+encodeURIComponent(workspaceId);
 useEffect(()=>{
  let active=true;
  fetch('/dashboard/app/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).then(user=>{if(user?.userId){try{const key='averidi-dashboard-context:'+user.userId;const previous=JSON.parse(localStorage.getItem(key)||'{}');localStorage.setItem(key,JSON.stringify({...previous,workspaceId}));setRecentViewIds(Array.isArray(previous.recentViewIds)?previous.recentViewIds.filter((id:unknown):id is string=>typeof id==='string'):[]);}catch{}}}).catch(()=>{});
  dashboardAuthenticatedFetch(root+'/views',{credentials:'same-origin',cache:'no-store'})
   .then(async r=>{if(!r.ok)throw Error(r.status===402?'An active Dashboard subscription is needed to open saved dashboards.':r.status===403?'You do not have permission to open dashboards.':r.status===401?'Please sign in again.':'Your dashboards could not be loaded.');return r.json() as Promise<{views:View[]}>;})
   .then(data=>{if(active){setViews(data.views);setError('');}})
   .catch(e=>{if(active)setError(e instanceof Error?e.message:'Unable to load dashboards.');})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false};
 },[root,retry]);
 useEffect(()=>{if(!canReadData)return;let active=true;dashboardAuthenticatedFetch(root+'/datasets',{credentials:'same-origin',cache:'no-store'}).then(async response=>response.ok?response.json() as Promise<{datasets:RecentDataset[]}>:null).then(data=>{if(active&&data)setRecentDatasets([...data.datasets].sort((a,b)=>new Date(b.updatedAt??0).getTime()-new Date(a.updatedAt??0).getTime()).slice(0,3));}).catch(()=>{});return()=>{active=false;};},[root,canReadData]);
 const setupDataset=recentDatasets[0];
 const setupReady=setupDataset?.status==='READY';
 const setupConfirmed=setupDataset?.metricConfirmationRequired===false;
 const setupHref=setupDataset?(setupReady?(setupConfirmed?pageRoot+'/studio?create=1':pageRoot+'/studio?section=data'):pageRoot+'/data?dataset='+encodeURIComponent(setupDataset.id)):pageRoot+'/studio?create=1';
 return <main className="av-page" style={{minHeight:'65vh'}}>
   <header className="av-page-header">
     <div><h1>My Dashboards</h1><p>Open your dashboards to see your business performance, or create a new one.</p></div>
     {canCreate||canUpload?<Link href={pageRoot+'/studio?create=1'} className="av-button-primary">{canCreate?'Create a dashboard':'Start dashboard setup'}</Link>:null}
   </header>
   {loading?<section className="av-card" role="status" aria-live="polite"><h2>Loading your dashboards</h2><p>We’re retrieving your saved dashboards and checking access.</p></section>:null}
   {error?<section className="av-card" role="alert"><h2>Dashboards could not be loaded</h2><p>{error}</p><button type="button" onClick={()=>{setError('');setLoading(true);setRetry(value=>value+1);}}>Try again</button></section>:null}
   {!loading&&!error&&views.length===0?<section className="av-card">
     <h2>Your first dashboard starts here</h2><p>This workspace does not have a dashboard yet. Choose a business objective, then upload a file or connect a data source. Your dashboard will use your own data; no sample business results are shown.</p>
     {canCreate?<Link className="av-button-primary" href={pageRoot+'/studio?create=1'}>Create my first dashboard</Link>:<p>Ask a workspace editor to create and share a dashboard with you.</p>}
     </section>:null}
   {!loading&&!error&&views.length>0?<><section className="av-card" aria-label="Recent dashboards"><h2>Recent dashboards</h2><p>Continue with a dashboard you opened recently.</p><ul>{(recentViewIds.map(id=>views.find(view=>view.id===id)).filter((view):view is View=>Boolean(view)).concat(views.filter(view=>!recentViewIds.includes(view.id)).slice(0,3))).slice(0,3).map(view=><li key={'recent-'+view.id}><Link href={pageRoot+'/views/'+encodeURIComponent(view.id)}>{view.name}</Link></li>)}</ul></section><p role="status">{views.length} saved dashboard{views.length===1?'':'s'} available to you. Choose a dashboard to view your results.</p><section aria-label="Saved dashboards" className="av-card-grid">
     {views.map(view=><article key={view.id} className="av-card">
       <h2 style={{fontSize:20}}>{view.name}</h2><p>{({SALES:'Sales',MARKETING:'Marketing',FINANCIAL:'Finance',OPERATIONS:'Operations'} as Record<string,string>)[view.definition?.template??'']??(view.definition?.template?view.definition.template.charAt(0)+view.definition.template.slice(1).toLowerCase().replaceAll('_',' '):'Custom')} dashboard</p><p style={{color:'#526779',fontSize:14}}>Last saved: {new Date(view.updatedAt).toLocaleDateString()}</p>
       <Link href={pageRoot+'/views/'+encodeURIComponent(view.id)} style={{display:'inline-block',marginTop:8,color:'#174f76',fontWeight:700}}>View dashboard</Link>{view.definition?.template==='SALES'&&canUpload?<Link href={pageRoot+'/studio?sales=1&view='+encodeURIComponent(view.id)} style={{display:'inline-block',marginLeft:16,fontWeight:700}}>Update Sales data</Link>:null}
     </article>)}
   </section></>:null}
   {canReadData&&recentDatasets.length>0?<section className="av-card" aria-label="Recent data sources"><h2>Recent data sources</h2><p>Return to a dataset you have used recently.</p><ul>{recentDatasets.map(dataset=><li key={dataset.id}><Link href={pageRoot+'/data?dataset='+encodeURIComponent(dataset.id)}>{dataset.name}</Link> — {dataset.status==='READY'?'Ready':dataset.status==='ARCHIVED'?'Archived':'Processing'}</li>)}</ul></section>:null}
   {!loading&&!error&&views.length===0&&setupDataset?<section className="av-card" aria-label="Dashboard setup progress"><h2>Continue setting up your dashboard</h2><p>Your previous setup is still here. Continue from the next step.</p><ol><li>{setupReady?'Data is ready':'Prepare and validate your data'}</li><li>{setupReady?(setupConfirmed?'Business details confirmed':'Confirm business details'):'Confirm business details after data preparation'}</li><li>Generate your dashboard</li></ol><Link className="av-button-primary" href={setupHref}>Continue setup</Link></section>:null}
 </main>;
}
