import {createHash,randomBytes,scrypt as scryptCb,timingSafeEqual} from 'node:crypto';
import {dashboardDb} from './db';
import {dashboardPublicOrigin} from './request-origin';
import {dashboardRateLimitSettings,dashboardRateLimitNetwork} from './rate-limit';

function deriveKey(password:string,salt:Buffer,options:{N:number;r:number;p:number;maxmem:number}){
 return new Promise<Buffer>((resolve,reject)=>scryptCb(password,salt,64,options,(error,key)=>error?reject(error):resolve(key as Buffer)));
}
const SCRYPT={N:131072,r:8,p:1,maxmem:256*1024*1024};

export const normalizeEmail=(v:unknown)=>typeof v==='string'?v.trim().toLowerCase():'';
export const validEmail=(v:string)=>v.length>=5&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export const validPassword=(v:unknown):v is string=>typeof v==='string'&&v.length>=12&&v.length<=128;

export async function hashPassword(password:string){
 const salt=randomBytes(16);
 const key=await deriveKey(password,salt,SCRYPT);
 return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function passwordHashNeedsUpgrade(stored:string){
 const parts=stored.split('$');
 return parts.length!==6||parts[0]!=='scrypt'||parts[1]!==String(SCRYPT.N)||parts[2]!==String(SCRYPT.r)||parts[3]!==String(SCRYPT.p);
}

export async function verifyPassword(password:string,stored:string){
 const parts=stored.split('$');
 let salt:string,hash:string,options:{N:number;r:number;p:number;maxmem:number};
 if(parts.length===3&&parts[0]==='scrypt'&&/^[a-f0-9]{32}$/.test(parts[1])&&/^[a-f0-9]{128}$/.test(parts[2])){
  // Existing accounts remain verifiable and are upgraded after their next successful login.
  salt=parts[1];hash=parts[2];options={N:16384,r:8,p:1,maxmem:64*1024*1024};
 }else if(parts.length===6&&parts[0]==='scrypt'&&parts[1]===String(SCRYPT.N)&&parts[2]===String(SCRYPT.r)&&parts[3]===String(SCRYPT.p)&&/^[a-f0-9]{32}$/.test(parts[4])&&/^[a-f0-9]{128}$/.test(parts[5])){
  salt=parts[4];hash=parts[5];options=SCRYPT;
 }else return false;
 const actual=await deriveKey(password,Buffer.from(salt,'hex'),options);
 return timingSafeEqual(actual,Buffer.from(hash,'hex'));
}

export const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const newToken=()=>randomBytes(32).toString('hex');

/** Accept only the internal invitation route and its well-formed token as an auth return destination. */
export function safeInvitationReturnPath(value:unknown):string|undefined{
 if(typeof value!=='string'||value.length>512||!value.startsWith('/'))return undefined;
 try{
  const url=new URL(value,'https://averidi.invalid');
  const entries=[...url.searchParams.entries()];
  if(url.origin!=='https://averidi.invalid'||url.pathname!=='/dashboard/app/invitations/accept'||url.hash||url.username||url.password||entries.length!==1||entries[0][0]!=='token'||!/^[A-Za-z0-9_-]{43}$/.test(entries[0][1]))return undefined;
  return url.pathname+'?token='+encodeURIComponent(entries[0][1]);
 }catch{return undefined;}
}

export async function rateLimit(request:Request,action:string,identifier:string,max=8){
 // Only trust a client address supplied by an explicitly configured, exclusive ingress.
 const network=dashboardRateLimitNetwork(request,dashboardRateLimitSettings());
 const key=tokenHash('local:'+action+':'+network+':'+identifier),now=new Date(),until=new Date(Date.now()+900000);
 return dashboardDb.$transaction(async tx=>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
  const row=await tx.dashboardRequestBucket.findUnique({where:{key}});
  if(!row||row.expiresAt<now){
   await tx.dashboardRequestBucket.upsert({where:{key},create:{key,count:1,windowStart:now,expiresAt:until},update:{count:1,windowStart:now,expiresAt:until}});
   return true;
  }
  if(row.count>=max)return false;
  await tx.dashboardRequestBucket.update({where:{key},data:{count:{increment:1}}});
  return true;
 });
}

/** Development only: without an email provider, print account links to the server terminal instead of emailing them. */
// Only honoured against the isolated development database, so it can never apply to a deployed environment.
export const developmentEmailConsole=()=>process.env.DASHBOARD_DEVELOPMENT_EMAIL_CONSOLE==='true'&&/\/dashboard_dev\?/.test(process.env.DASHBOARD_DATABASE_URL??'');
export const credentialEmailConfigured=()=>developmentEmailConsole()||Boolean(process.env.DASHBOARD_EMAIL_API_KEY&&process.env.DASHBOARD_EMAIL_FROM&&process.env.DASHBOARD_PUBLIC_URL);

export async function sendCredentialEmail(request:Request,to:string,kind:'verify'|'reset',token:string,next?:unknown){
 const returnTo=kind==='verify'?safeInvitationReturnPath(next):undefined;
 if(developmentEmailConsole()){
  const url=new URL('/dashboard/app/'+(kind==='verify'?'verify':'reset-password'),dashboardPublicOrigin(request));
  url.searchParams.set('token',token);
  if(returnTo)url.searchParams.set('next',returnTo);
  console.log(`\n[Averidi development] ${kind==='verify'?'Verify account':'Reset password'} for ${to}:\n${url.toString()}\n`);
  return;
 }
 const apiKey=process.env.DASHBOARD_EMAIL_API_KEY?.trim(),from=process.env.DASHBOARD_EMAIL_FROM?.trim();
 const publicUrl=process.env.DASHBOARD_PUBLIC_URL?.trim();
 if(!apiKey||!from||!publicUrl)throw Error('EMAIL_NOT_CONFIGURED');
 let canonical:URL;
 try{canonical=new URL(publicUrl);}catch{throw Error('EMAIL_URL_INVALID');}
 if(canonical.protocol!=='https:'||canonical.username||canonical.password||canonical.search||canonical.hash||canonical.pathname!=='/')throw Error('EMAIL_URL_INVALID');
 if(!/^([^<>]+<)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(from))throw Error('EMAIL_FROM_INVALID');
 const origin=dashboardPublicOrigin(request);
 if(canonical.origin!==origin)throw Error('EMAIL_ORIGIN_MISMATCH');
 const url=new URL('/dashboard/app/'+(kind==='verify'?'verify':'reset-password'),origin);
 url.searchParams.set('token',token);
 if(returnTo)url.searchParams.set('next',returnTo);
 const subject=kind==='verify'?'Verify your Averidi Dashboard account':'Reset your Averidi Dashboard password';
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({from,to:[to],subject,text:subject+'\n\n'+url.toString()}),signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw Error('EMAIL_DELIVERY_FAILED');
}

/** Sends a time-limited workspace invitation to the address bound to the invitation record. */
export async function sendWorkspaceInvitationEmail(request:Request,to:string,token:string,workspaceName:string,role:'EDITOR'|'VIEWER'|'ADMINISTRATOR'){
 if(developmentEmailConsole()){
  const url=new URL('/dashboard/app/invitations/accept',dashboardPublicOrigin(request));
  url.searchParams.set('token',token);
  console.log(`\\n[Averidi development] Workspace invitation for ${to} (${role}) to ${workspaceName}:\\n${url.toString()}\\n`);
  return;
 }
 const apiKey=process.env.DASHBOARD_EMAIL_API_KEY?.trim(),from=process.env.DASHBOARD_EMAIL_FROM?.trim();
 const publicUrl=process.env.DASHBOARD_PUBLIC_URL?.trim();
 if(!apiKey||!from||!publicUrl)throw Error('EMAIL_NOT_CONFIGURED');
 let canonical:URL;
 try{canonical=new URL(publicUrl);}catch{throw Error('EMAIL_URL_INVALID');}
 if(canonical.protocol!=='https:'||canonical.username||canonical.password||canonical.search||canonical.hash||canonical.pathname!=='/')throw Error('EMAIL_URL_INVALID');
 if(!/^([^<>]+<)?[^\\s<>@]+@[^\\s<>@]+\\.[^\\s<>@]+>?$/.test(from))throw Error('EMAIL_FROM_INVALID');
 const origin=dashboardPublicOrigin(request);
 if(canonical.origin!==origin)throw Error('EMAIL_ORIGIN_MISMATCH');
 const url=new URL('/dashboard/app/invitations/accept',origin);
 url.searchParams.set('token',token);
 const roleLabel=role==='ADMINISTRATOR'?'Administrator':role==='EDITOR'?'Editor':'Viewer';
 const subject='You are invited to '+workspaceName+' on Averidi';
 const message='You have been invited to join '+workspaceName+' on Averidi as a '+roleLabel+'.\\n\\nOpen this secure invitation link to accept: '+url.toString()+'\\n\\nThis invitation expires in seven days and can only be accepted by a verified Averidi account using '+to+'.';
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({from,to:[to],subject,text:message}),signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw Error('EMAIL_DELIVERY_FAILED');
}
