'use client';

const STEPS=['Choose business objective','Add data','Review data','Confirm data meaning','Generate dashboard','View dashboard'];

export default function DashboardJourney({currentStep,objective}:{currentStep:number;objective?:string}){
 const active=Math.max(0,Math.min(STEPS.length-1,currentStep));
 return <nav aria-label="Dashboard creation progress" style={{margin:'18px 0 22px',padding:'14px 16px',border:'1px solid #d6e1eb',borderRadius:12,background:'#fff'}}>
  <p style={{margin:'0 0 10px',fontWeight:650}}>{objective?objective+' dashboard setup':'Your dashboard setup'}</p>
  <ol style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:10,listStyle:'none',padding:0,margin:0}}>
   {STEPS.map((step,index)=><li key={step} aria-current={index===active?'step':undefined} style={{display:'flex',alignItems:'center',gap:8,minWidth:0,color:index===active?'#174f76':index<active?'#276749':'#526779',fontWeight:index===active?700:500,fontSize:13}}>
    <span aria-hidden="true" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',flex:'0 0 25px',height:25,borderRadius:'50%',border:'1px solid currentColor',fontSize:12}}>{index<active?'✓':index+1}</span>
    <span>{step}</span>
   </li>)}
  </ol>
 </nav>;
}
