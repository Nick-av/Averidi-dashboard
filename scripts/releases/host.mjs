import {readFile,lstat,chmod,unlink,appendFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {hostRoot,hostChannel,verifyRelease,atomicJson,digestPattern,within} from './artifact.mjs';
const settings=z.object({port:z.number().int().min(1024).max(65535),readyTimeoutSeconds:z.number().int().min(5).max(180).default(60),stopTimeoutSeconds:z.number().int().min(1).max(600).default(45),env:z.record(z.string(),z.string())}).strict();
const stateSchema=z.object({format:z.literal(1),current:z.string().regex(digestPattern).nullable(),previous:z.string().regex(digestPattern).nullable(),migrationDigest:z.string().regex(digestPattern).nullable(),maintenance:z.boolean()}).strict();
const requestSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('status')}).strict(),
 z.object({action:z.literal('activate'),release:z.string().regex(digestPattern),expectedCurrent:z.string().regex(digestPattern).nullable(),migrate:z.boolean().default(false)}).strict(),
 z.object({action:z.literal('rollback'),expectedCurrent:z.string().regex(digestPattern)}).strict(),
]);
const safe=error=>error instanceof Error&&/^RELEASE_[A-Z_]+$/.test(error.message)?error.message:'RELEASE_OPERATION_FAILED';
async function privateJson(file){const s=await lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>32768)throw Error('RELEASE_PRIVATE_CONFIG_REQUIRED');return JSON.parse(await readFile(file,'utf8'));}
export async function runtimeSettings(root){
 const channel=await hostChannel(root);
 const config=settings.parse(await privateJson(path.join(root,'runtime.json')));
 for(const key of Object.keys(config.env))if(!/^DASHBOARD_[A-Z0-9_]+$/.test(key)||/DASHBOARD_(?:MIGRATION|PRISMA_|DEV_|TEST_|BROWSER|PG_BIN)/.test(key))throw Error('RELEASE_RUNTIME_KEY_REJECTED');
 if(config.env.DASHBOARD_RELEASE_CHANNEL!==undefined&&config.env.DASHBOARD_RELEASE_CHANNEL!==channel)throw Error('RELEASE_RUNTIME_CHANNEL_MISMATCH');
 if(channel!=='production'&&config.env.DASHBOARD_RELEASE_CHANNEL!==channel)throw Error('RELEASE_RUNTIME_CHANNEL_REQUIRED');
 validateProductionRuntimeEnv(config.env,root,channel);
 const env={PATH:process.env.PATH,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',CHECKPOINT_DISABLE:'1',...config.env,...((config.env.DASHBOARD_RELEASE_CHANNEL===undefined&&channel==='production')?{}:{DASHBOARD_RELEASE_CHANNEL:channel}),DASHBOARD_MIGRATION_DATABASE_URL:'',DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'false',DASHBOARD_ADMIN_BRIDGE_ENABLED:'false',DASHBOARD_WORKER_ENABLED:'true',DASHBOARD_RELEASE_MODE:config.env.DASHBOARD_RELEASE_MODE??'OFF'};
 return {...config,channel,env};
}
export function validateProductionRuntimeEnv(env,hostDirectory,channel=env.DASHBOARD_RELEASE_CHANNEL??'production'){
 const required=["DASHBOARD_DATABASE_URL","DASHBOARD_STORAGE_BACKEND","DASHBOARD_PUBLIC_URL","DASHBOARD_PUBLIC_ORIGIN","DASHBOARD_SESSION_SECRET","DASHBOARD_SESSION_VERSION","DASHBOARD_EMAIL_API_KEY","DASHBOARD_EMAIL_FROM","DASHBOARD_STORAGE_BACKUP_KEY","DASHBOARD_RELEASE_MODE","DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED","DASHBOARD_ADMIN_BRIDGE_ENABLED","DASHBOARD_BILLING_ENABLED","DASHBOARD_BILLING_SELF_SERVICE_ENABLED","DASHBOARD_DATA_CONNECTORS_ENABLED"];
 if(required.some(key=>typeof env[key]!=="string"||!env[key].trim()))throw Error("RELEASE_REQUIRED_SETTING_MISSING");
 if(!['development','preview','production'].includes(channel)||(env.DASHBOARD_RELEASE_CHANNEL!==undefined&&env.DASHBOARD_RELEASE_CHANNEL!==channel)||(channel!=='production'&&env.DASHBOARD_RELEASE_CHANNEL!==channel))throw Error('RELEASE_RUNTIME_CHANNEL_MISMATCH');
 const publicUrl=new URL(env.DASHBOARD_PUBLIC_URL),origin=new URL(env.DASHBOARD_PUBLIC_ORIGIN);
 const validOrigin=url=>url.protocol==="https:"&&!!url.hostname&&!url.username&&!url.password&&url.pathname==="/"&&!url.search&&!url.hash;
 if(!validOrigin(publicUrl)||!validOrigin(origin)||publicUrl.origin!==origin.origin||(channel==="production"&&(origin.hostname.endsWith(".invalid")||origin.hostname.endsWith(".example"))))throw Error("RELEASE_PUBLIC_ORIGIN_REJECTED");
 if(!/^[a-f0-9]{64}$/.test(env.DASHBOARD_SESSION_SECRET)||!/^[a-f0-9]{64}$/.test(env.DASHBOARD_STORAGE_BACKUP_KEY))throw Error("RELEASE_SECRET_FORMAT_REJECTED");
 if(!/^[1-9][0-9]*$/.test(env.DASHBOARD_SESSION_VERSION))throw Error("RELEASE_SESSION_VERSION_REJECTED");
 if(!/^re_[A-Za-z0-9_]+$/.test(env.DASHBOARD_EMAIL_API_KEY)||env.DASHBOARD_EMAIL_API_KEY.includes("REPLACE"))throw Error("RELEASE_EMAIL_CREDENTIAL_REJECTED");
 const sender=(env.DASHBOARD_EMAIL_FROM.match(/<([^<>]+)>/)?.[1]??env.DASHBOARD_EMAIL_FROM).trim();
 if(!/^[A-Za-z0-9.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(sender))throw Error("RELEASE_EMAIL_SENDER_REJECTED");
 if(!["OFF","BETA","GENERAL"].includes(env.DASHBOARD_RELEASE_MODE))throw Error("RELEASE_MODE_REQUIRED");
 if(env.DASHBOARD_RELEASE_MODE==="BETA"&&!(env.DASHBOARD_BETA_WORKSPACE_IDS??"").trim())throw Error("RELEASE_BETA_ALLOWLIST_REQUIRED");
 for(const key of ["DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED","DASHBOARD_ADMIN_BRIDGE_ENABLED","DASHBOARD_BILLING_ENABLED","DASHBOARD_BILLING_SELF_SERVICE_ENABLED","DASHBOARD_DATA_CONNECTORS_ENABLED"])if(!["true","false"].includes(env[key]))throw Error("RELEASE_FEATURE_FLAG_INVALID");
 if(env.DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED!=="false"||env.DASHBOARD_ADMIN_BRIDGE_ENABLED!=="false")throw Error("RELEASE_CROSS_PRODUCT_INTEGRATION_DISABLED");
 if(env.DASHBOARD_BILLING_SELF_SERVICE_ENABLED==="true"&&env.DASHBOARD_BILLING_ENABLED!=="true")throw Error("RELEASE_BILLING_DEPENDENCY_REQUIRED");
 if(env.DASHBOARD_BILLING_ENABLED==="true"){
  const mode=env.DASHBOARD_BILLING_STRIPE_MODE,key=env.DASHBOARD_BILLING_STRIPE_SECRET_KEY??"",webhook=env.DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET??"";
  if(!["test","live"].includes(mode)||!new RegExp("^(?:sk|rk)_"+mode+"_[A-Za-z0-9]{8,}$").test(key)||!/^whsec_[A-Za-z0-9]{16,}$/.test(webhook))throw Error("RELEASE_STRIPE_CONFIGURATION_REJECTED");
 }
 const paypalKeys=["DASHBOARD_BILLING_PAYPAL_MODE","DASHBOARD_BILLING_PAYPAL_CLIENT_ID","DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET","DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID"];
 const paypalConfigured=paypalKeys.some(key=>(env[key]??"").trim()!=="");
 if(paypalConfigured&&(!["sandbox","live"].includes(env.DASHBOARD_BILLING_PAYPAL_MODE??"")||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_ID??"").length<10||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_ID??"").length>256||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_ID??"").includes("REPLACE")||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET??"").length<16||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET??"").length>256||(env.DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET??"").includes("REPLACE")||!/^([A-Z0-9-]{8,128})$/.test(env.DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID??"")||(env.DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID??"").includes("REPLACE")))throw Error("RELEASE_PAYPAL_CONFIGURATION_REJECTED");
 if(env.DASHBOARD_BILLING_ENABLED==="true"&&!paypalConfigured)throw Error("RELEASE_PAYPAL_CONFIGURATION_REQUIRED");
 if(env.DASHBOARD_BILLING_ENABLED==="true"&&env.DASHBOARD_BILLING_PAYPAL_MODE!==(env.DASHBOARD_BILLING_STRIPE_MODE==="test"?"sandbox":"live"))throw Error("RELEASE_BILLING_PROVIDER_MODE_MISMATCH");
 if(env.DASHBOARD_DATA_CONNECTORS_ENABLED==="true"&&!/^[a-fA-F0-9]{64}$/.test(env.DASHBOARD_CONNECTOR_ENCRYPTION_KEY??""))throw Error("RELEASE_CONNECTOR_ENCRYPTION_KEY_REJECTED");
 for(const provider of ["GOOGLE_SHEETS","SHOPIFY","STRIPE","QUICKBOOKS","HUBSPOT","SQUARE","XERO"]){
  const client=env["DASHBOARD_CONNECTOR_"+provider+"_CLIENT_ID"]??"",secret=env["DASHBOARD_CONNECTOR_"+provider+"_CLIENT_SECRET"]??"";
  if(!!client!==!!secret||client.includes("REPLACE")||secret.includes("REPLACE"))throw Error("RELEASE_CONNECTOR_CREDENTIAL_PAIR_REJECTED");
 }
 if(env.DASHBOARD_DATA_CONNECTORS_ENABLED==="true"&&(env.DASHBOARD_CONNECTOR_WOOCOMMERCE_ORIGINS??"").trim()){
  const origins=env.DASHBOARD_CONNECTOR_WOOCOMMERCE_ORIGINS.split(",");
  if(origins.some(value=>{try{const url=new URL(value.trim());return url.protocol!=="https:"||!url.hostname||url.username||url.password||url.pathname!=="/"||url.search||url.hash||url.port;}catch{return true;}}))throw Error("RELEASE_WOOCOMMERCE_ORIGINS_REJECTED");
 }
 if(!["local","object"].includes(env.DASHBOARD_STORAGE_BACKEND))throw Error("RELEASE_STORAGE_BACKEND_REJECTED");
 if(env.DASHBOARD_STORAGE_BACKEND==="local"){
  if(typeof env.DASHBOARD_STORAGE_ROOT!=="string"||!env.DASHBOARD_STORAGE_ROOT.trim())throw Error("RELEASE_STORAGE_REJECTED");
  const storage=path.resolve(env.DASHBOARD_STORAGE_ROOT);
  if(!path.isAbsolute(env.DASHBOARD_STORAGE_ROOT)||within(storage,hostDirectory)||storage===path.parse(storage).root)throw Error("RELEASE_STORAGE_REJECTED");
 }else{
  const endpoint=new URL(env.DASHBOARD_OBJECT_ENDPOINT??"");
  const objectValues=[env.DASHBOARD_OBJECT_BUCKET,env.DASHBOARD_OBJECT_REGION,env.DASHBOARD_OBJECT_ACCESS_KEY_ID,env.DASHBOARD_OBJECT_SECRET_ACCESS_KEY];
  if(endpoint.protocol!=="https:"||!endpoint.hostname||endpoint.hostname.endsWith(".invalid")||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||
      objectValues.some(value=>typeof value!=="string"||!value.trim()||value.includes("REPLACE")))throw Error("RELEASE_OBJECT_STORAGE_CONFIG_REJECTED");
 }
 const database=new URL(env.DASHBOARD_DATABASE_URL);
 if(!["postgres:","postgresql:"].includes(database.protocol)||!database.hostname||!database.username||!database.password||database.password.includes("REPLACE")||database.pathname.length<2||/^(averidi|averidi_dev|sales_solutions|analyst|postgres|template0|template1)$/i.test(decodeURIComponent(database.pathname.slice(1))))throw Error("RELEASE_DATABASE_REJECTED");
 const databaseName=decodeURIComponent(database.pathname.slice(1));
 const hostName=origin.hostname.toLowerCase();
 const originPattern=channel==='development'?/(?:^|[.-])(?:dev|development)(?:[.-]|$)/:/(?:^|[.-])(?:preview|staging)(?:[.-]|$)/;
 if(channel!=='production'&&!originPattern.test(hostName))throw Error('RELEASE_CHANNEL_ORIGIN_ISOLATION_REJECTED');
 if(channel==='production'&&env.DASHBOARD_RELEASE_CHANNEL==='production'&&/(?:^|[.-])(?:dev|development|preview|staging)(?:[.-]|$)/i.test(hostName))throw Error('RELEASE_CHANNEL_ORIGIN_ISOLATION_REJECTED');
 const storageIdentity=env.DASHBOARD_STORAGE_BACKEND==='local'?path.resolve(env.DASHBOARD_STORAGE_ROOT):env.DASHBOARD_OBJECT_BUCKET;
 const channelPattern=channel==='development'?/(?:^|[-_])(?:dev|development)(?:[-_]|$)/:/(?:^|[-_])(?:preview|staging)(?:[-_]|$)/;
 if(channel!=='production'&&(!channelPattern.test(databaseName.toLowerCase())||!channelPattern.test(storageIdentity.toLowerCase())))throw Error('RELEASE_CHANNEL_DATA_ISOLATION_REJECTED');
 if(channel==='production'&&env.DASHBOARD_RELEASE_CHANNEL==='production'&&/(?:^|[-_])(?:dev|development|preview|staging|test)(?:[-_]|$)/i.test(databaseName+' '+storageIdentity))throw Error('RELEASE_CHANNEL_DATA_ISOLATION_REJECTED');
 if(env.DASHBOARD_RATE_LIMIT_TRUST_PROXY==="true"&&env.DASHBOARD_RATE_LIMIT_IP_HEADER!=="x-dashboard-client-ip")throw Error("RELEASE_TRUSTED_PROXY_HEADER_REJECTED");
 return {channel,publicOrigin:origin.origin,database:databaseName,storageBackend:env.DASHBOARD_STORAGE_BACKEND,releaseMode:env.DASHBOARD_RELEASE_MODE};
}
export async function validateProductionConfiguration(folder){
 const root=await hostRoot(folder),config=await runtimeSettings(root);
 const migration=await privateJson(path.join(root,"migration.json"));
 if(Object.keys(migration).length!==1||typeof migration.DASHBOARD_MIGRATION_DATABASE_URL!=="string")throw Error("RELEASE_MIGRATION_CONFIG_REJECTED");
 const runtimeUrl=new URL(config.env.DASHBOARD_DATABASE_URL),ownerUrl=new URL(migration.DASHBOARD_MIGRATION_DATABASE_URL);
 if(!["postgres:","postgresql:"].includes(ownerUrl.protocol)||runtimeUrl.hostname!==ownerUrl.hostname||runtimeUrl.port!==ownerUrl.port||runtimeUrl.pathname!==ownerUrl.pathname||(runtimeUrl.searchParams.get("schema")??"public")!==(ownerUrl.searchParams.get("schema")??"public")||runtimeUrl.username===ownerUrl.username||!ownerUrl.password||ownerUrl.password.includes("REPLACE")||ownerUrl.username.includes("REPLACE"))throw Error("RELEASE_MIGRATION_DATABASE_REJECTED");
 return {product:"averidi-dashboard",channel:config.channel,runtime:validateProductionRuntimeEnv(config.env,root,config.channel),migrationDatabase:decodeURIComponent(ownerUrl.pathname.slice(1)),runtimeRole:decodeURIComponent(runtimeUrl.username),migrationRole:decodeURIComponent(ownerUrl.username)};
}
async function state(root){try{return stateSchema.parse(await privateJson(path.join(root,'state.json')));}catch(e){if(e.code!=='ENOENT')throw e;return {format:1,current:null,previous:null,migrationDigest:null,maintenance:false};}}
function start(command,args,cwd,env,ipc=false){
 const child=spawn(command,args,{cwd,env,stdio:['ignore','ignore','ignore',...(ipc?['ipc']:[])]});child.on('error',()=>{});return child;
}
const alive=child=>!!child&&child.exitCode===null&&child.signalCode===null&&child.pid!==undefined;
async function stop(child,seconds){if(!alive(child))return;child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),delay(seconds*1000)]);if(alive(child)){child.kill('SIGKILL');await new Promise(r=>child.once('exit',r));}}
async function run(args,cwd,env,failureCode='RELEASE_PREFLIGHT_FAILED'){const child=start(process.execPath,args,cwd,env);await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(failureCode)));});}
async function freePort(port){const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',()=>reject(Error('RELEASE_PORT_IN_USE')));server.listen(port,'127.0.0.1',resolve);});await new Promise(r=>server.close(r));}
export async function releaseHost(folder,signal){
 const root=await hostRoot(folder);
 // The internal entry point must actually own the kernel flock, not merely claim an environment flag.
 let locked=false;for(const fd of await readdir('/proc/self/fd')){try{const detail=await readFile('/proc/self/fdinfo/'+fd,'utf8');const stat=await import('node:fs/promises').then(fs=>fs.stat('/proc/self/fd/'+fd));const lock=await lstat(path.join(root,'host.lock'));if(stat.ino===lock.ino&&stat.dev===lock.dev&&/FLOCK\s+ADVISORY\s+WRITE\s+/.test(detail))locked=true;}catch{}}
 if(!locked)throw Error('RELEASE_HOST_LOCK_REQUIRED');await chmod(path.join(root,'host.lock'),0o600);
 const config=await runtimeSettings(root),channel=config.channel;let current=await state(root),web=null,worker=null,transitioning=false,closing=false,failed=false,queue=Promise.resolve();
 const configHash=createHash('sha256').update(await readFile(path.join(root,'runtime.json'))).digest('hex');
 const save=async value=>{await atomicJson(path.join(root,'state.json'),value);current=value;};
 const audit=async(event,details={})=>appendFile(path.join(root,'events.jsonl'),JSON.stringify({at:new Date().toISOString(),event,...details})+'\n',{mode:0o600});
 async function halt(){await stop(worker,config.stopTimeoutSeconds);await stop(web,config.stopTimeoutSeconds);worker=null;web=null;}
 async function launch(id){
  const release=path.join(root,'releases',id);await verifyRelease(release,id,channel);
  await run(['--import','tsx','scripts/releases/preflight.mjs'],release,config.env,'RELEASE_DATABASE_PREFLIGHT_FAILED');
  await run(['--import','tsx','scripts/check-database.mjs'],release,config.env,'RELEASE_DATABASE_SCHEMA_PREFLIGHT_FAILED');
  await run(['--import','tsx','scripts/check-storage.mjs'],release,{...config.env,DASHBOARD_STORAGE_WRITE_CHECK:'true'});
  if(signal.aborted)throw Error('RELEASE_STOPPING');await freePort(config.port);
  worker=start(process.execPath,['--import','tsx','scripts/releases/worker.mjs'],release,config.env,true);
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('RELEASE_WORKER_NOT_READY')),config.readyTimeoutSeconds*1000);
   const done=fn=>value=>{clearTimeout(timer);fn(value);};worker.once('error',done(reject));worker.once('exit',done(()=>reject(Error('RELEASE_WORKER_NOT_READY'))));worker.once('message',done(value=>value?.product==='averidi-dashboard'&&value?.ready===true?resolve():reject(Error('RELEASE_WORKER_NOT_READY'))));
  });
  web=start(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(config.port)],release,config.env);
  const deadline=Date.now()+config.readyTimeoutSeconds*1000;let successes=0;
  while(Date.now()<deadline&&!signal.aborted){
   if(!alive(web)||!alive(worker))throw Error('RELEASE_PROCESS_FAILED');
   try{const r=await fetch('http://127.0.0.1:'+config.port+'/dashboard/app/api/health/ready',{signal:AbortSignal.timeout(2000),redirect:'error',cache:'no-store'}),body=await r.json();if(r.ok&&body.product==='averidi-dashboard'&&body.ready===true&&body.checks?.database===true&&body.checks?.worker===true&&body.checks?.storage===true){if(++successes===2)return;}else successes=0;}catch{successes=0;}await delay(300);
  }
  throw Error('RELEASE_NOT_READY');
 }
 async function apply(request){
  if(closing||signal.aborted)throw Error('RELEASE_STOPPING');
  if(request.action==='status')return {...current,running:alive(web)&&alive(worker),transitioning,degraded:failed};
  if(request.expectedCurrent!==current.current)throw Error('RELEASE_STALE_STATE');
  if(configHash!==createHash('sha256').update(await readFile(path.join(root,'runtime.json'))).digest('hex'))throw Error('RELEASE_CONFIG_CHANGED_RESTART_REQUIRED');
  const next=request.action==='rollback'?current.previous:request.release;if(!next)throw Error('RELEASE_NO_ROLLBACK');
  const candidate=await verifyRelease(path.join(root,'releases',next),next,channel);
  if(!current.maintenance&&next===current.current&&alive(web)&&alive(worker))return {...current,running:true,unchanged:true};
  const schemaChange=current.migrationDigest!==candidate.migrationDigest;
  if(request.action==='rollback'&&(schemaChange||current.maintenance))throw Error('RELEASE_SCHEMA_ROLLBACK_REJECTED');
  if((schemaChange||current.maintenance)&&!request.migrate)throw Error('RELEASE_MIGRATION_REQUIRED');
  if(schemaChange&&current.current){const previous=await verifyRelease(path.join(root,'releases',current.current),current.current,channel);if(previous.manifest.migrations.some((m,i)=>JSON.stringify(m)!==JSON.stringify(candidate.manifest.migrations[i])))throw Error('RELEASE_MIGRATION_HISTORY_REJECTED');}
  let migrationEnv=null;
  if(schemaChange||current.maintenance){const owner=await privateJson(path.join(root,'migration.json'));if(Object.keys(owner).length!==1||typeof owner.DASHBOARD_MIGRATION_DATABASE_URL!=='string')throw Error('RELEASE_MIGRATION_CONFIG_REJECTED');migrationEnv={...config.env,DASHBOARD_MIGRATION_DATABASE_URL:owner.DASHBOARD_MIGRATION_DATABASE_URL};await run(['--import','tsx','scripts/releases/migration-preflight.mjs'],path.join(root,'releases',next),migrationEnv);}
  const old={...current};await audit('transition_requested',{from:old.current,to:next,migrate:!!request.migrate});transitioning=true;
  try{
   if(schemaChange||current.maintenance){
    // Persist the fence BEFORE stopping services or running forward-only migrations. A crash cannot boot an old incompatible release.
    await save({...old,previous:null,maintenance:true});await halt();
    const env=migrationEnv,release=path.join(root,'releases',next);
    await run(['--import','tsx','scripts/migrate-database.mjs'],release,env);
    await run(['--import','tsx','scripts/grant-database-access.mjs'],release,env);
   }else await halt();
   await launch(next);await save({format:1,current:next,previous:schemaChange||old.maintenance?null:old.current,migrationDigest:candidate.migrationDigest,maintenance:false});failed=false;await audit('activated',{release:next});return {...current,running:true};
  }catch(error){
   await halt();await audit('activation_failed',{release:next,error:safe(error)});
   if(!schemaChange&&!old.maintenance&&old.current&&!signal.aborted){try{await launch(old.current);await save(old);failed=false;await audit('restored',{release:old.current});}catch{await halt();await save(old);failed=true;await audit('restore_failed',{release:old.current});}}
   else if(schemaChange||old.maintenance){if(!current.maintenance)await save({...old,previous:null,maintenance:true});}else{await save(old);failed=true;}
   throw Error(safe(error));
  }finally{transitioning=false;}
 }
 const controlFile=path.join(root,'control.json'),token=randomBytes(32).toString('hex');
 const server=net.createServer(connection=>{
  let bytes=0,input='',handled=false;connection.setTimeout(15_000,()=>{if(!handled)connection.destroy();});connection.on('error',()=>{});
  connection.on('data',chunk=>{if(handled)return;bytes+=chunk.length;if(bytes>4096){connection.destroy();return;}input+=chunk.toString();if(!input.includes('\n'))return;handled=true;connection.setTimeout(0);
   let request;try{const envelope=JSON.parse(input);if(typeof envelope.token!=='string'||!/^[a-f0-9]{64}$/.test(envelope.token)||!timingSafeEqual(Buffer.from(token,'hex'),Buffer.from(envelope.token,'hex')))throw Error('RELEASE_CONTROL_FORBIDDEN');request=requestSchema.parse(envelope.body);}catch{connection.end(JSON.stringify({ok:false,error:'RELEASE_INVALID_REQUEST'})+'\n');return;}
   queue=queue.then(async()=>{try{connection.end(JSON.stringify({ok:true,result:await apply(request)})+'\n');}catch(e){connection.end(JSON.stringify({ok:false,error:safe(e)})+'\n');}});
  });
 });
 server.maxConnections=32;
 const abort=()=>{closing=true;if(server.listening)server.close();};signal.addEventListener('abort',abort,{once:true});
 try{
  if(current.current&&!current.maintenance){try{await launch(current.current);}catch{await halt();failed=true;await audit('startup_failed');}}
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});await atomicJson(controlFile,{port:server.address().port,token});await audit('host_ready');
  const monitor=setInterval(()=>{if(current.current&&!current.maintenance&&!failed&&!transitioning&&(!alive(web)||!alive(worker))){transitioning=true;queue=queue.then(async()=>{try{await halt();failed=true;await audit('process_lost');}finally{transitioning=false;}});}},500);
  try{if(!signal.aborted)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));}finally{clearInterval(monitor);}
 }finally{closing=true;signal.removeEventListener('abort',abort);if(server.listening)server.close();await queue;await halt();await unlink(controlFile).catch(()=>{});}
}
export async function hostRequest(folder,request){const root=await hostRoot(folder),control=z.object({port:z.number().int().min(1).max(65535),token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(await privateJson(path.join(root,'control.json')));return new Promise((resolve,reject)=>{const socket=net.createConnection({host:'127.0.0.1',port:control.port});let data='';socket.setTimeout(900_000,()=>socket.destroy(Error('RELEASE_CONTROL_TIMEOUT')));socket.once('error',reject);socket.once('connect',()=>socket.write(JSON.stringify({token:control.token,body:requestSchema.parse(request)})+'\n'));socket.on('data',chunk=>{data+=chunk;if(data.length>32768)socket.destroy(Error('RELEASE_INVALID_RESPONSE'));});socket.once('end',()=>{try{const r=JSON.parse(data);if(!r.ok)throw Error(r.error);resolve(r.result);}catch(e){reject(e);}});});}
