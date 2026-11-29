'use client';
import {dashboardAuthenticatedFetch} from '../../lib/dashboard-authenticated-fetch';
import {customerErrorMessage} from '../../features/errors/customer-message';
import SourceQualitySummary from '../data/SourceQualitySummary';
import DashboardPreparationProgress from './DashboardPreparationProgress';
import type {SourceQualityAssessment} from '../../features/data-model/source-quality';
import {useWorkspacePresentation,formatWorkspaceDate} from '../workspace/WorkspacePresentation';
import {useWorkspacePermission} from '../workspace/WorkspacePermissions';
import {useEffect,useRef,useState} from 'react';
import {recommendDashboardTemplates,type DashboardTemplateKey} from '../../engines/generation/dashboard-templates';
import type {DashboardAnalysis} from '../../engines/analysis/pipeline';
import type {OnboardingAnalysis} from '../../features/onboarding/progress';
type Run=DashboardAnalysis&{id:string;versionId:string;createdAt:string;status:string};
export default function DatasetAnalysis({workspaceId,datasetId,versionId,reloadKey,onCreated,onProgress,preferredTemplate,onChooseTemplate,onPrepare}:{workspaceId:string;datasetId:string;versionId:string;reloadKey:number;onCreated:(id:string)=>void;onProgress?:(analysis:OnboardingAnalysis)=>void;preferredTemplate?:DashboardTemplateKey|null;onChooseTemplate?:()=>void;onPrepare:()=>Promise<boolean>}){
 const presentation=useWorkspacePresentation();
 const canCalculate=useWorkspacePermission('analysis.manage'),canCreate=useWorkspacePermission('views.manage');
 const api=`/dashboard/app/api/workspaces/${encodeURIComponent(workspaceId)}`;
 const deliveredView=useRef<string|null>(null),requestedCreationJob=useRef<string|null>(null);
 const [qualityAssessment,setQualityAssessment]=useState<SourceQualityAssessment>();
 const [run,setRun]=useState<Run|null>(null),[job,setJob]=useState<{id:string;status:string;progress:number;result?:{viewId?:string;templateUnavailable?:boolean};payload?:{template?:DashboardTemplateKey}}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true,timer:ReturnType<typeof setTimeout>;
  setRun(null);setJob(null);setQualityAssessment(undefined);
  async function load(){try{
   const response=await dashboardAuthenticatedFetch(`${api}/datasets/${encodeURIComponent(datasetId)}/analysis`,{cache:'no-store'});const body=await response.json();if(!response.ok)throw Error(customerErrorMessage(typeof body.error==='string'?body.error:'',response.status,'analysis'));
   if(active){setRun(body.analysis);setJob(body.job);setQualityAssessment(body.qualityAssessment);if(['QUEUED','RUNNING'].includes(body.job?.status))timer=setTimeout(load,2000);else if(body.job?.status==='COMPLETED'&&body.job.id===requestedCreationJob.current&&body.job.result?.viewId&&deliveredView.current!==body.job.result.viewId){deliveredView.current=body.job.result.viewId;setMessage('Dashboard created.');onCreated(body.job.result.viewId);}else if(body.job?.status==='COMPLETED'&&body.job.result?.templateUnavailable){setMessage('Analysis completed, but the selected dashboard template requires metrics that are not available. Review the missing metrics below, correct the confirmed fields or rules, and analyze again.');}else if(['FAILED','CANCELLED'].includes(body.job?.status)){setMessage('Analysis did not finish successfully. Review the job status and try again.');}}
  }catch(error){if(active)setMessage(error instanceof Error&&error.name!=='TypeError'?error.message:customerErrorMessage('NETWORK_ERROR',0,'analysis'));}}
  load();return()=>{active=false;clearTimeout(timer);};
 },[api,datasetId,versionId,reloadKey,refresh]);
 useEffect(()=>{onProgress?.(run?{datasetId,versionId:run.versionId,id:run.id,status:run.status,qualityPass:run.quality.status==='PASS',readyMetrics:run.outcomes.some(m=>m.status==='READY')}:null);},[run,datasetId,onProgress]);
 async function calculate(){
  if(!canCalculate||busy)return;
  if(!preferredTemplate||!canCreate){setMessage('Choose a dashboard type and ensure you have permission to create it.');return;}
  setBusy(true);setMessage('');
  try{
   const confirmationsReady=await onPrepare();
   if(!confirmationsReady){setMessage('Review the highlighted data confirmations above. Complete any missing choices, then select Prepare my dashboard again.');return;}
   const response=await dashboardAuthenticatedFetch(`${api}/datasets/${encodeURIComponent(datasetId)}/analysis`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({versionId,template:preferredTemplate})});
   const body=await response.json();
   if(!response.ok)throw Error(body.error==='CONFIRMATION_REQUIRED'?'Some business details still need confirmation. Review the highlighted sections above.':customerErrorMessage(typeof body.error==='string'?body.error:'',response.status,'analysis'));
   requestedCreationJob.current=body.jobId;
   setMessage('Your business details are saved. We’re checking your data and will generate the dashboard when validation is complete.');
   setRefresh(v=>v+1);
  }catch(error){setMessage(error instanceof Error&&error.name!=='TypeError'?error.message:customerErrorMessage('NETWORK_ERROR',0,'analysis'));}
  finally{setBusy(false);}
 }
 return <section id="calculate-metrics" tabIndex={-1} aria-label="Calculate and generate dashboard" style={{marginTop:20}}>
  <h3>Prepare your dashboard</h3><p>We’ll save your confirmed business details, validate the data, explain anything missing and generate the selected dashboard when it is ready.</p>
  <DashboardPreparationProgress
   upload={{status:'complete',detail:'The selected dataset version is saved and ready.'}}
   validation={{status:'complete',detail:'The uploaded dataset passed file processing and is ready for analysis.'}}
   preparation={{status:job?.status==='QUEUED'||job?.status==='RUNNING'?((job?.progress??0)<35?'active':'complete'):job?.status==='COMPLETED'?'complete':job?.status==='FAILED'||job?.status==='CANCELLED'?'attention':'waiting',detail:job?.status==='QUEUED'&&(job?.progress??0)<35?'Waiting for a worker to prepare the data.':job?.status==='RUNNING'&&(job?.progress??0)<35?'Preparing the confirmed data for analysis.':'Data preparation completed.'}}
   calculation={{status:job?.status==='QUEUED'&&(job?.progress??0)>=35||job?.status==='RUNNING'&&(job?.progress??0)>=35&&(job?.progress??0)<85?'active':job?.status==='COMPLETED'?(run?.quality.status==='PASS'?'complete':'attention'):job?.status==='FAILED'||job?.status==='CANCELLED'?'attention':(job?.progress??0)>=85?'complete':'waiting',detail:job?.status==='QUEUED'&&(job?.progress??0)>=35?'Waiting for metric calculation.':job?.status==='RUNNING'&&(job?.progress??0)>=35&&(job?.progress??0)<85?'Calculating and checking supported metrics.':job?.status==='COMPLETED'?(run?.quality.status==='PASS'?'Metric calculations completed.':'Data checks need attention; unsupported results remain unavailable.'):job?.status==='FAILED'||job?.status==='CANCELLED'?'Calculation did not finish. Retry to resume safely.':'Starts after data preparation.'}}
   generation={{status:job?.result?.viewId?'complete':job?.result?.templateUnavailable?'attention':job?.status==='RUNNING'&&(job?.progress??0)>=85?'active':job?.status==='FAILED'||job?.status==='CANCELLED'?'attention':'waiting',detail:job?.result?.viewId?'Your dashboard is ready.':job?.result?.templateUnavailable?'The selected dashboard needs more information.':job?.status==='RUNNING'&&(job?.progress??0)>=85?'Finishing the dashboard from the completed calculations.':'Starts after successful metric calculation.'}}
  />
  {preferredTemplate&&canCreate?<button type="button" className="av-button-primary" disabled={!canCalculate||busy||['QUEUED','RUNNING'].includes(job?.status??'')} onClick={()=>void calculate()}>{busy?'Preparing…':'Prepare my dashboard'}</button>:null}
  {!canCalculate?<p role="status">Your workspace role does not allow data checks. Ask an administrator for data analysis access.</p>:null}
  {job?<p role="status" aria-live="polite">{job.status==='QUEUED'?'Your dashboard is in the processing queue':job.status==='RUNNING'?'Preparing and calculating your data':job.status==='COMPLETED'&&job.result?.templateUnavailable?'Data checks complete: the selected dashboard needs more information':job.status==='COMPLETED'?'Dashboard generation completed':'Data checks need attention'}</p>:null}
  {message?<p role="status">{message}</p>:null}
  <SourceQualitySummary assessment={qualityAssessment} label="Selected dataset source quality"/>
  {run?<><p>Calculated {formatWorkspaceDate(run.createdAt,presentation)} · {run.quality.sourceRows} source rows · data check {run.quality.status.toLowerCase()}</p>
   {run.quality.issues.map(issue=><p role="alert" key={issue.code}>{issue.message}</p>)}
   <div role="region" aria-label="Metric results table" tabIndex={0} style={{overflowX:'auto'}}><table><thead><tr><th scope="col">Metric</th><th scope="col">Result</th><th scope="col">Explanation</th></tr></thead><tbody>{run.outcomes.map(m=><tr key={m.key}><th scope="row">{m.definition.label}</th><td>{m.status==='READY'?new Intl.NumberFormat(presentation?.locale??'en-US',{maximumFractionDigits:4}).format(m.value!)+(m.lineage.unit?' '+m.lineage.unit:''):'Unavailable'}</td><td>{m.reason??m.definition.formula}</td></tr>)}</tbody></table></div>
   <h3>Selected dashboard</h3>
   {!preferredTemplate?<><p>Your data can be used to create a dashboard. Choose the type you want to build.</p>{canCreate&&onChooseTemplate?<button type="button" onClick={onChooseTemplate}>Choose dashboard type</button>:null}</>:null}
   {recommendDashboardTemplates(run.outcomes).filter(t=>t.key===preferredTemplate).map(t=><div key={t.key} style={{padding:16,border:'1px solid #ccd4de',borderRadius:8}}><strong>{t.name}</strong><p>{t.description}</p>{t.available?<p role="status">Required metrics are available. Select Prepare my dashboard to finish validation and generate this dashboard.</p>:<p role="status">This dashboard needs more information. {t.missing.length?'Required results not yet available: '+t.missing.join(', ')+'. ':''}{t.reason??'Review the highlighted data confirmations above, then prepare your dashboard again.'}</p>}</div>)}
  </>:null}
 </section>;
}
