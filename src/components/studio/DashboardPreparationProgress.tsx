export type PreparationStepStatus='waiting'|'active'|'complete'|'attention';
type Step={status:PreparationStepStatus;detail:string};
type Props={confirmation:Step;validation:Step;generation:Step};
const LABELS:Record<PreparationStepStatus,string>={waiting:'Not started',active:'In progress',complete:'Complete',attention:'Needs attention'};
export default function DashboardPreparationProgress({confirmation,validation,generation}:Props){
 const steps=[['Confirm business details',confirmation],['Validate your data',validation],['Generate your dashboard',generation]] as const;
 return <ol aria-label="Dashboard preparation stages" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10,paddingLeft:22,margin:'16px 0'}}>
  {steps.map(([label,step])=><li key={label} data-status={step.status} aria-current={step.status==='active'?'step':undefined}><strong>{label}</strong><small style={{display:'block'}}>{LABELS[step.status]} — {step.detail}</small></li>)}
 </ol>;
}
