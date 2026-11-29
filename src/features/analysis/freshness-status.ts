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
