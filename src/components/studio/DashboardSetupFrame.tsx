import type {ReactNode} from 'react';
import DashboardJourney from './DashboardJourney';
type Props={title:string;description:string;objective?:string;currentStep?:number;actions?:ReactNode;className?:string;children:ReactNode};
export default function DashboardSetupFrame({title,description,objective,currentStep,actions,className='av-page',children}:Props){
 return <main className={className} style={{maxWidth:1080,margin:'0 auto',padding:'32px 20px',fontFamily:'system-ui,sans-serif',overflowWrap:'anywhere'}}>
  <header className="av-studio-header" style={{gap:16}}><div><h1>{title}</h1><p>{description}</p></div>{actions}</header>
  {currentStep!==undefined?<DashboardJourney currentStep={currentStep} objective={objective}/>:null}
  {children}
 </main>;
}
