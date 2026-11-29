import {dashboardDb} from '../../server/db';
import {authorizedView} from '../sharing/access';
import {requireAnalysisAccess} from './service';

type Job={kind:string;status:string;progress:number;createdAt:Date;finishedAt:Date|null;payload:unknown};
type StateInput={dataJobStatus?:string|null;sourceJobStatus?:string|null;calculationJobStatus?:string|null;analysisStatus?:string|null;pendingDataVersion?:boolean;sourceNeedsProcessing?:boolean};
const active=(status?:string|null)=>status==='QUEUED'||status==='RUNNING';
const failed=(status?:string|null)=>status==='FAILED'||status==='EXPIRED';
export function deriveDashboardFreshnessStatus(input:StateInput){
 if(input.pendingDataVersion||input.sourceNeedsProcessing||active(input.dataJobStatus)||active(input.sourceJobStatus))return 'UPDATING' as const;
 if(active(input.calculationJobStatus))return 'CALCULATING' as const;
 if(failed(input.dataJobStatus)||failed(input.sourceJobStatus))return 'REFRESH_FAILED' as const;
 if(failed(input.calculationJobStatus))return 'CALCULATION_FAILED' as const;
 if(input.analysisStatus==='BLOCKED')return 'NEEDS_REVIEW' as const;
 if(input.analysisStatus==='READY')return 'READY' as const;
 return 'NOT_CALCULATED' as const;
}

function payload(job:Job){return job.payload&&typeof job.payload==='object'&&!Array.isArray(job.payload)?job.payload as Record<string,unknown>:{};}
function latest(jobs:Job[]){return [...jobs].sort((a,b)=>b.createdAt.getTime()-a.createdAt.getTime())[0]??null;}
function isAfter(value:Date|null,reference:Date|null){return Boolean(value&&(!reference||value.getTime()>reference.getTime()));}

export async function readDashboardFreshness(actor:Parameters<typeof requireAnalysisAccess>[0],workspaceId:string,viewId:string){
 await requireAnalysisAccess(actor,workspaceId,'VIEWER');
 const view=await authorizedView(actor,workspaceId,viewId,'VIEW');
 if(!view)throw Error('NOT_FOUND');
 const dataset=await dashboardDb.dashboardDataset.findFirst({where:{id:view.datasetId,workspaceId},select:{
  id:true,name:true,source:{select:{id:true,name:true,kind:true,status:true,lastSyncedAt:true,connectorConfigurationRecords:{select:{id:true,enabled:true}}}},
  activeVersion:{select:{id:true,version:true,status:true,createdAt:true,profiledAt:true,semanticRevision:true}},
  versions:{orderBy:{createdAt:'desc'},take:1,select:{id:true,status:true,createdAt:true}}
 }});
 if(!dataset)throw Error('NOT_FOUND');
 const sourceId=dataset.source?.id;
 const jobs=await dashboardDb.dashboardJob.findMany({where:{workspaceId,OR:[
  {kind:{in:['DATASET_INGEST','DATASET_PROFILE','DATASET_ANALYZE','METRICS_CALCULATE']},payload:{path:['datasetId'],equals:dataset.id}},
  ...(sourceId?[{kind:'SOURCE_REFRESH',payload:{path:['sourceId'],equals:sourceId}}]:[])
 ]},select:{kind:true,status:true,progress:true,createdAt:true,finishedAt:true,payload:true},orderBy:{createdAt:'desc'},take:50}) as Job[];
 const versionId=dataset.activeVersion?.id;
 const latestVersion=dataset.versions[0]??null;
 const trackedVersionId=latestVersion?.id??versionId;
 const forVersion=(kind:string[])=>jobs.filter(job=>kind.includes(job.kind)&&payload(job).versionId===trackedVersionId);
 const dataJob=latest(forVersion(['DATASET_INGEST','DATASET_PROFILE']));
 const calculationJob=latest(forVersion(['DATASET_ANALYZE','METRICS_CALCULATE']));
 const sourceJob=latest(jobs.filter(job=>job.kind==='SOURCE_REFRESH'));
 const run=versionId?await dashboardDb.dashboardAnalysisRun.findFirst({where:{workspaceId,datasetId:dataset.id,versionId,semanticRevision:dataset.activeVersion!.semanticRevision},orderBy:{createdAt:'desc'},select:{status:true,createdAt:true}}):null;
 const lastDataUpdate=dataset.activeVersion?.profiledAt??dataset.activeVersion?.createdAt??null;
 const lastSourceSync=dataset.source?.lastSyncedAt??null;
 const dataFailure=dataJob&&failed(dataJob.status)?dataJob.finishedAt??dataJob.createdAt:latestVersion?.status==='FAILED'?latestVersion.createdAt:null;
 const sourceFailure=sourceJob&&failed(sourceJob.status)?sourceJob.finishedAt??sourceJob.createdAt:null;
 const failedAt=[isAfter(dataFailure,lastDataUpdate)?dataFailure:null,isAfter(sourceFailure,lastSourceSync)?sourceFailure:null].filter((v):v is Date=>Boolean(v)).sort((a,b)=>b.getTime()-a.getTime())[0]??null;
 const effectiveSourceJobStatus=sourceJob&&failed(sourceJob.status)&&!isAfter(sourceFailure,lastSourceSync)?'COMPLETED':sourceJob?.status;
 const sourceNeedsProcessing=Boolean(lastSourceSync&&lastDataUpdate&&lastSourceSync.getTime()>lastDataUpdate.getTime());
 const state=deriveDashboardFreshnessStatus({dataJobStatus:dataJob?.status??(latestVersion?.status==='FAILED'?'FAILED':null),sourceJobStatus:effectiveSourceJobStatus,calculationJobStatus:calculationJob?.status,analysisStatus:run?.status,pendingDataVersion:latestVersion?.status==='PENDING',sourceNeedsProcessing});
 const connector=dataset.source?.connectorConfigurationRecords[0]??null;
 return {
  dataset:{name:dataset.name,version:dataset.activeVersion?.version??null,status:dataset.activeVersion?.status??'MISSING'},
  source:dataset.source?{name:dataset.source.name,kind:dataset.source.kind,status:dataset.source.status,lastSyncedAt:dataset.source.lastSyncedAt?.toISOString()??null,connectorId:connector?.enabled?connector.id:null}:null,
  lastDataUpdateAt:lastDataUpdate?.toISOString()??null,
  lastSourceSyncAt:lastSourceSync?.toISOString()??null,
  lastCalculationAt:run?.createdAt.toISOString()??null,
  calculationStatus:run?.status??'NOT_CALCULATED',
  processingStatus:state,
  progress:state==='UPDATING'?dataJob?.progress??sourceJob?.progress??null:state==='CALCULATING'?calculationJob?.progress??null:null,
  refreshFailedAt:failedAt?.toISOString()??null,
  calculationFailedAt:calculationJob&&failed(calculationJob.status)&&isAfter(calculationJob.createdAt,run?.createdAt??null)?(calculationJob.finishedAt??calculationJob.createdAt).toISOString():null,
  connectorId:connector?.enabled?connector.id:null
 };
}
