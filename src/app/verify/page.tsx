'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';

export default function Verify(){
 const [message,setMessage]=useState('Verifying your email…');
 const [email,setEmail]=useState('');
 const [busy,setBusy]=useState(false);
 const [verified,setVerified]=useState(false);
 const [next,setNext]=useState('');
 const loginHref=next?'/login?next='+encodeURIComponent(next):'/login';
 useEffect(()=>{
  try{setEmail(sessionStorage.getItem('averidi-pending-email')??'');}catch{}
  setNext(new URLSearchParams(window.location.search).get('next')??'');
  const token=new URLSearchParams(window.location.search).get('token');
  if(!token){setMessage('This verification link is missing or invalid. Request a new link below.');return;}
  void fetch('/dashboard/app/api/auth/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})})
   .then(response=>{
    if(response.ok){setVerified(true);setMessage('Email verified. Your account is ready. Sign in to continue.');try{sessionStorage.removeItem('averidi-pending-email');}catch{}}
    else setMessage('This verification link has expired or is invalid. Enter your email below to request a new one.');
   })
   .catch(()=>setMessage('We could not verify your email right now. Please try again or request a new link.'));
 },[]);
 async function resend(event:React.FormEvent){
  event.preventDefault();setBusy(true);setMessage('');
  try{
   const response=await fetch('/dashboard/app/api/auth/resend-verification',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,next})});
   const data=await response.json().catch(()=>({}));
   setMessage(response.ok?'If verification is still pending, a new link has been sent. Check your inbox and spam folder.':data.error==='RATE_LIMITED'?'Too many requests. Please wait 15 minutes before trying again.':'We could not send a verification link. Please try again later.');
  }catch{setMessage('We could not connect to the verification service. Please try again.');}
  finally{setBusy(false);}
 }
 return <main className="av-auth"><section className="av-card">
  <h1>Verify your email</h1>
  <p role="status" aria-live="polite">{message}</p>
  {verified?<p><Link href={loginHref}>Continue to sign in</Link></p>:<>
   <h2>Need a new verification link?</h2>
   <form className="av-form" onSubmit={resend}>
    <label>Email<input required type="email" autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <button disabled={busy||!email}>{busy?'Sending…':'Resend verification email'}</button>
   </form>
   <p>Already verified? <Link href={loginHref}>Sign in</Link></p>
  </>}
  <p>Having a problem? Contact Averidi support.</p>
 </section></main>;
}
