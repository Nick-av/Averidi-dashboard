export type PreparationStepStatus='waiting'|'active'|'complete'|'attention';
type Step={status:PreparationStepStatus;detail:string};
type Props={upload?:Step;uploadProgress?:number|null;validation:Step;preparation?:Step;calculation?:Step;generation:Step};
const LABELS:Record<PreparationStepStatus,string>={waiting:'Not started',active:'In progress',complete:'Complete',attention:'Needs attention'};
export default function DashboardPreparationProgress({upload,uploadProgress,validation,preparation,calculation,generation}:Props){
 const steps=[['Uploading',upload??{status:'complete' as const,detail:'Your file is ready.'}],['Validating data',validation],['Preparing data',preparation??{status:'waiting' as const,detail:'Starts after validation.'}],['Calculating metrics',calculation??{status:'waiting' as const,detail:'Starts after data preparation.'}],['Generating dashboard',generation]] as const;
 return <ol aria-label="Dashboard preparation stages" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10,paddingLeft:22,margin:'16px 0'}}>
  {steps.map(([label,step])=><li key={label} data-status={step.status} aria-current={step.status==='active'?'step':undefined}><strong>{label}</strong><small style={{display:'block'}}>{LABELS[step.status]} — {step.detail}{label==='Uploading'&&step.status==='active'&&uploadProgress!==null&&uploadProgress!==undefined? ` (${uploadProgress}% uploaded)`:''}</small></li>)}
 </ol>;
}
