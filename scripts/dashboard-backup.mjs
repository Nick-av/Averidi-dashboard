import {spawn,spawnSync} from 'node:child_process';
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {constants,createReadStream,createWriteStream} from 'node:fs';
import {mkdir,lstat,realpath,readdir,rm,stat,open} from 'node:fs/promises';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const aad=Buffer.from('averidi-dashboard-database-backup-v1');
const idPattern=/^dashboard-backup-\d{8}T\d{6}Z-[0-9a-f-]{36}$/;
const secret=value=>{if(!/^[a-fA-F0-9]{64}$/.test(value??''))throw Error('DATABASE_BACKUP_KEY_REQUIRED');return Buffer.from(value,'hex');};
const fail=(condition,code)=>{if(!condition)throw Error(code);};
function parsePgUrl(value){
 let url;try{url=new URL(value);}catch{throw Error('DATABASE_BACKUP_URL_INVALID');}
 fail(['postgres:','postgresql:'].includes(url.protocol)&&url.hostname&&url.username&&url.password&&/^\/[A-Za-z0-9_-]{1,63}$/.test(url.pathname)&&!url.hash,'DATABASE_BACKUP_URL_INVALID');
 const allowed=new Set(['schema','sslmode','sslrootcert','sslcert','sslkey','connect_timeout','application_name','connection_limit','pool_timeout','pgbouncer','socket_timeout','statement_cache_size']);
 for(const key of url.searchParams.keys())fail(allowed.has(key),'DATABASE_BACKUP_URL_INVALID');
 const schemas=url.searchParams.getAll('schema'),schema=schemas[0];fail(schemas.length<=1&&(!schema||schema==='public'),'DATABASE_BACKUP_URL_INVALID');
 const sslmode=url.searchParams.get('sslmode')??'prefer';fail(['disable','allow','prefer','require','verify-ca','verify-full'].includes(sslmode),'DATABASE_BACKUP_URL_INVALID');
 return url;
}
export function databaseEnvironment(value,base=process.env){
 const url=parsePgUrl(value),env={...base,PGHOST:url.hostname.replace(/^\[|\]$/g,''),PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:decodeURIComponent(url.pathname.slice(1)),PGSSLMODE:url.searchParams.get('sslmode')??'prefer'};
 for(const key of ['sslrootcert','sslcert','sslkey','connect_timeout'])if(url.searchParams.has(key))env['PG'+key.toUpperCase()]=url.searchParams.get(key);
 if(url.searchParams.has('application_name'))env.PGAPPNAME=url.searchParams.get('application_name');
 return {env,identity:{host:url.hostname,port:url.port||'5432',database:decodeURIComponent(url.pathname.slice(1)),user:decodeURIComponent(url.username)}};
}
export function backupRetentionCandidates(entries,now,days){
 fail(Number.isInteger(days)&&days>=7&&days<=3650,'BACKUP_RETENTION_INVALID');
 const cutoff=now-days*86400000;
 return entries.filter(entry=>entry.complete&&Number.isFinite(Date.parse(entry.createdAt))&&Date.parse(entry.createdAt)<cutoff).map(entry=>entry.name);
}
async function privateDirectory(folder,create=false){
 fail(path.isAbsolute(folder)&&path.normalize(folder)===folder,'BACKUP_PATH_INVALID');
 if(create)await mkdir(folder,{recursive:true,mode:0o700});
 const info=await lstat(folder);
 fail(await realpath(folder)===folder&&info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0,'BACKUP_PATH_INVALID');
 return folder;
}
async function writePrivate(file,bytes){
 const handle=await open(file,'wx',0o600);
 try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
}
async function readPrivate(file,maxBytes){
 const info=await lstat(file);fail(info.isFile()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&info.size<=maxBytes&&await realpath(file)===file,'BACKUP_FILE_INVALID');
 const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const current=await handle.stat();fail(current.dev===info.dev&&current.ino===info.ino,'BACKUP_FILE_INVALID');return await handle.readFile();}finally{await handle.close();}
}
async function encryptStream(readable,target,keyBytes){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyBytes,nonce);cipher.setAAD(aad);
 const plainDigest=createHash('sha256'),encryptedDigest=createHash('sha256');let size=0,encryptedBytes=0;
 const plainMeter=new Transform({transform(chunk,encoding,callback){size+=chunk.length;plainDigest.update(chunk);callback(null,chunk);}});
 const encryptedMeter=new Transform({transform(chunk,encoding,callback){encryptedBytes+=chunk.length;encryptedDigest.update(chunk);callback(null,chunk);}});
 await pipeline(readable,plainMeter,cipher,encryptedMeter,createWriteStream(target,{flags:'wx',mode:0o600}));
 const plainHash=plainDigest.digest('hex'),encryptedHash=encryptedDigest.digest('hex');
 await writePrivate(target+'.meta',Buffer.from(JSON.stringify({version:1,nonce:nonce.toString('hex'),tag:cipher.getAuthTag().toString('hex'),sha256:plainHash,size:String(size),encryptedSha256:encryptedHash,encryptedBytes:String(encryptedBytes)})));
 return {sha256:plainHash,size:String(size),encryptedSha256:encryptedHash,encryptedBytes:String(encryptedBytes)};
}
export async function encryptFile(source,target,keyBytes){return encryptStream(createReadStream(source),target,keyBytes);}
export async function decryptFile(source,target,keyBytes){
 const raw=JSON.parse((await readPrivate(source+'.meta',4096)).toString('utf8'));
 fail(raw?.version===1&&/^[a-f0-9]{24}$/.test(raw.nonce)&&/^[a-f0-9]{32}$/.test(raw.tag)&&/^[a-f0-9]{64}$/.test(raw.sha256)&&/^[a-f0-9]{64}$/.test(raw.encryptedSha256)&&/^\d+$/.test(raw.size)&&/^\d+$/.test(raw.encryptedBytes),'DATABASE_BACKUP_CORRUPT');
 const info=await lstat(source);fail(info.isFile()&&!info.isSymbolicLink()&&(info.mode&0o077)===0&&String(info.size)===raw.encryptedBytes&&await realpath(source)===source,'DATABASE_BACKUP_CORRUPT');
 const decipher=createDecipheriv('aes-256-gcm',keyBytes,Buffer.from(raw.nonce,'hex'));decipher.setAAD(aad);decipher.setAuthTag(Buffer.from(raw.tag,'hex'));
 const digest=createHash('sha256'),encryptedDigest=createHash('sha256');let size=0;
 const encryptedMeter=new Transform({transform(chunk,encoding,callback){encryptedDigest.update(chunk);callback(null,chunk);}});
 const meter=new Transform({transform(chunk,encoding,callback){size+=chunk.length;digest.update(chunk);callback(null,chunk);}});
 let outputCreated=false;const outputStream=createWriteStream(target,{flags:'wx',mode:0o600});outputStream.once('open',()=>{outputCreated=true;});
 try{await pipeline(createReadStream(source),encryptedMeter,decipher,meter,outputStream);}
 catch{if(outputCreated)await rm(target,{force:true});throw Error('DATABASE_BACKUP_CORRUPT');}
 const output=await stat(target);
 if(String(size)!==raw.size||String(output.size)!==raw.size||digest.digest('hex')!==raw.sha256||encryptedDigest.digest('hex')!==raw.encryptedSha256){await rm(target,{force:true});throw Error('DATABASE_BACKUP_CORRUPT');}
 return {size:String(size),sha256:raw.sha256,encryptedSha256:raw.encryptedSha256,encryptedBytes:raw.encryptedBytes};
}
function command(name){return process.env.DASHBOARD_PG_BIN?path.join(process.env.DASHBOARD_PG_BIN,name):name;}
function run(name,args,env){
 const result=spawnSync(command(name),args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:2*1024*1024});
 if(result.error||result.status!==0)throw Error(name==='pg_dump'?'DATABASE_BACKUP_FAILED':name==='pg_restore'?'DATABASE_RESTORE_FAILED':'DATABASE_BACKUP_TOOL_FAILED');
 return result.stdout.trim();
}
async function encryptCommand(name,args,env,target,keyBytes,renew){
 const child=spawn(command(name),args,{cwd:root,env,stdio:['ignore','pipe','ignore']});
 const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
 let renewalFailed=false,renewal=Promise.resolve();
 const timer=setInterval(()=>{renewal=renewal.then(()=>renew()).catch(()=>{renewalFailed=true;child.kill('SIGTERM');});},60000);timer.unref();
 try{
  const details=await encryptStream(child.stdout,target,keyBytes);
  const result=await closed;await renewal;
  if(result.code!==0||renewalFailed)throw Error('DATABASE_BACKUP_FAILED');
  return details;
 }catch{
  child.kill('SIGTERM');await closed.catch(()=>{});
  await rm(target,{force:true});await rm(target+'.meta',{force:true});
  throw Error('DATABASE_BACKUP_FAILED');
 }finally{clearInterval(timer);await renewal;}
}
function checkPgTools(){
 for(const name of ['pg_dump','pg_restore','psql']){
  const version=run(name,['--version'],process.env);
  if(!/\b17\.\d+/.test(version))throw Error('DATABASE_BACKUP_REQUIRES_POSTGRESQL_17_TOOLS');
 }
}
async function ensureSeparateRoots(rootDir){
 const storage=path.resolve(process.env.DASHBOARD_STORAGE_ROOT??path.join(root,'.local/dashboard-storage'));
 const application=path.resolve(root);
 for(const protectedRoot of [storage,application])fail(rootDir!==protectedRoot&&!rootDir.startsWith(protectedRoot+path.sep)&&!protectedRoot.startsWith(rootDir+path.sep),'BACKUP_PATH_INVALID');
}
function parseRetention(value){const n=Number(value??30);fail(Number.isInteger(n)&&n>=7&&n<=3650,'BACKUP_RETENTION_INVALID');return n;}
export async function prune(rootDir,days,now=new Date()){
 const entries=[];
 for(const item of await readdir(rootDir,{withFileTypes:true})){
  if(!idPattern.test(item.name))continue;
  const folder=path.join(rootDir,item.name),info=await lstat(folder);
  fail(item.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0,'BACKUP_PATH_INVALID');
  let manifest;try{manifest=JSON.parse((await readPrivate(path.join(folder,'manifest.json'),65536)).toString('utf8'));}catch{continue;}
  entries.push({name:item.name,complete:manifest.status==='COMPLETE',createdAt:manifest.createdAt});
 }
 const expired=backupRetentionCandidates(entries,now.getTime(),days);
 for(const name of expired)await rm(path.join(rootDir,name),{recursive:true,force:false});
 return expired.length;
}
async function backup(){
 fail(process.env.DASHBOARD_WORKER_ENABLED==='false','BACKUP_REQUIRES_WORKER_DISABLED');
 const backupModule=await import('../src/features/storage/backup.ts');
 const {createStorageBackup}=backupModule.default??backupModule;
 const rootDir=await privateDirectory(process.env.DASHBOARD_BACKUP_ROOT??'',true);
 await ensureSeparateRoots(rootDir);
 const retention=parseRetention(process.env.DASHBOARD_BACKUP_RETENTION_DAYS);
 const runtime=databaseEnvironment(process.env.DASHBOARD_DATABASE_URL),source=databaseEnvironment(process.env.DASHBOARD_BACKUP_DATABASE_URL);
 fail(runtime.identity.host===source.identity.host&&runtime.identity.port===source.identity.port&&runtime.identity.database===source.identity.database&&runtime.identity.user!==source.identity.user,'DATABASE_BACKUP_IDENTITY_MISMATCH');
 const keyBytes=secret(process.env.DASHBOARD_DATABASE_BACKUP_KEY);
 secret(process.env.DASHBOARD_STORAGE_BACKUP_KEY);
 const rpoMinutes=Number(process.env.DASHBOARD_BACKUP_RPO_MINUTES??1440),rtoMinutes=Number(process.env.DASHBOARD_BACKUP_RTO_MINUTES??240);
 fail(Number.isInteger(rpoMinutes)&&rpoMinutes>=1&&rpoMinutes<=10080&&Number.isInteger(rtoMinutes)&&rtoMinutes>=1&&rtoMinutes<=10080,'BACKUP_OBJECTIVES_INVALID');
 checkPgTools();
 const createdAt=new Date(),name='dashboard-backup-'+createdAt.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')+'-'+randomUUID();
 const folder=path.join(rootDir,name);await mkdir(folder,{mode:0o700});
 const encrypted=path.join(folder,'database.dump.enc'),storage=path.join(folder,'storage');
 let complete=false;
 try{
  await mkdir(storage,{mode:0o700});
  let database,storageResult;
  storageResult=await createStorageBackup(storage,process.env.DASHBOARD_STORAGE_BACKUP_KEY,undefined,undefined,async renew=>{
   await renew();
   database=await encryptCommand('pg_dump',['--format=custom','--no-owner','--no-privileges'],source.env,encrypted,keyBytes,renew);
   await renew();
  });
  fail(!!database,'DATABASE_BACKUP_FAILED');
  const manifest={version:1,status:'COMPLETE',createdAt:createdAt.toISOString(),objectives:{rpoMinutes,rtoMinutes},database:{file:'database.dump.enc',...database},storage:{directory:'storage',...storageResult},retentionDays:retention};
  await writePrivate(path.join(folder,'manifest.json'),Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
  complete=true;
  const pruned=await prune(rootDir,retention);
  console.log(JSON.stringify({status:'COMPLETE',backup:name,databaseBytes:database.size,storageObjects:storageResult.objects,storageBytes:storageResult.bytes,retentionDays:retention,pruned}));
 }finally{if(!complete)await rm(folder,{recursive:true,force:true});}
}
async function restore(folder){
 fail(process.env.DASHBOARD_WORKER_ENABLED==='false','BACKUP_RESTORE_REQUIRES_WORKER_DISABLED');checkPgTools();
 const directory=await privateDirectory(path.resolve(folder));
 const manifest=JSON.parse((await readPrivate(path.join(directory,'manifest.json'),65536)).toString('utf8'));
 fail(manifest?.version===1&&manifest.status==='COMPLETE'&&manifest.database?.file==='database.dump.enc'&&manifest.storage?.directory==='storage','BACKUP_MANIFEST_INVALID');
 const keyBytes=secret(process.env.DASHBOARD_DATABASE_BACKUP_KEY);
 const migration=databaseEnvironment(process.env.DASHBOARD_RECOVERY_MIGRATION_DATABASE_URL),runtime=databaseEnvironment(process.env.DASHBOARD_RECOVERY_DATABASE_URL),source=databaseEnvironment(process.env.DASHBOARD_BACKUP_DATABASE_URL);
 fail(migration.identity.host===runtime.identity.host&&migration.identity.port===runtime.identity.port&&migration.identity.database===runtime.identity.database&&migration.identity.user!==runtime.identity.user,'RECOVERY_DATABASE_IDENTITY_INVALID');
 fail(migration.identity.database!==source.identity.database||migration.identity.host!==source.identity.host||migration.identity.port!==source.identity.port,'RECOVERY_TARGET_MUST_BE_SEPARATE');
 const tables=run('psql',['--no-psqlrc','--tuples-only','--no-align','--command',"SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S')"],migration.env);
 fail(tables==='0','RECOVERY_TARGET_NOT_EMPTY');
 const temp=path.join(directory,'.database-restore-'+randomUUID()+'.dump');
 try{
  const verifiedDatabase=await decryptFile(path.join(directory,'database.dump.enc'),temp,keyBytes);
  fail(verifiedDatabase.size===manifest.database.size&&verifiedDatabase.sha256===manifest.database.sha256&&verifiedDatabase.encryptedSha256===manifest.database.encryptedSha256&&verifiedDatabase.encryptedBytes===manifest.database.encryptedBytes,'BACKUP_MANIFEST_INVALID');
  run('pg_restore',['--no-owner','--no-privileges','--exit-on-error',temp],{...migration.env,PGDATABASE:migration.identity.database,PGOPTIONS:'--statement-timeout=0'});
  // Maintenance leases are process-lifetime coordination state, never portable recovery data.
  run('psql',['--no-psqlrc','--command','DELETE FROM "DashboardStorageMaintenance"'],migration.env);
  const targetEnv={...process.env,DASHBOARD_DATABASE_URL:process.env.DASHBOARD_RECOVERY_DATABASE_URL,DASHBOARD_MIGRATION_DATABASE_URL:process.env.DASHBOARD_RECOVERY_MIGRATION_DATABASE_URL};
  const grants=spawnSync(process.execPath,['--import','tsx','scripts/grant-database-access.mjs'],{cwd:root,env:targetEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024});
  if(grants.error||grants.status!==0)throw Error('RECOVERY_DATABASE_GRANTS_FAILED');
  const storageEnv={...targetEnv,DASHBOARD_WORKER_ENABLED:'false'};
  if((process.env.DASHBOARD_STORAGE_BACKEND??'local')==='local'){
   const recoveryRoot=process.env.DASHBOARD_RECOVERY_STORAGE_ROOT;
   fail(!!recoveryRoot&&path.isAbsolute(recoveryRoot)&&path.normalize(recoveryRoot)===recoveryRoot,'RECOVERY_STORAGE_TARGET_REQUIRED');
   const sourceRoot=path.resolve(process.env.DASHBOARD_STORAGE_ROOT??path.join(root,'.local/dashboard-storage'));
   fail(recoveryRoot!==sourceRoot&&!recoveryRoot.startsWith(sourceRoot+path.sep)&&!sourceRoot.startsWith(recoveryRoot+path.sep),'RECOVERY_STORAGE_TARGET_MUST_BE_SEPARATE');
   let recoveryInfo;try{recoveryInfo=await lstat(recoveryRoot);}catch(error){if(error.code!=='ENOENT')throw error;}
   if(recoveryInfo)fail(recoveryInfo.isDirectory()&&!recoveryInfo.isSymbolicLink()&&(recoveryInfo.mode&0o077)===0&&await realpath(recoveryRoot)===recoveryRoot&&(await readdir(recoveryRoot)).length===0,'RECOVERY_STORAGE_TARGET_INVALID');
   else await mkdir(recoveryRoot,{recursive:true,mode:0o700});
   storageEnv.DASHBOARD_STORAGE_ROOT=recoveryRoot;
  }else{
   const pairs=[['DASHBOARD_RECOVERY_OBJECT_ENDPOINT','DASHBOARD_OBJECT_ENDPOINT'],['DASHBOARD_RECOVERY_OBJECT_BUCKET','DASHBOARD_OBJECT_BUCKET'],['DASHBOARD_RECOVERY_OBJECT_REGION','DASHBOARD_OBJECT_REGION'],['DASHBOARD_RECOVERY_OBJECT_ACCESS_KEY_ID','DASHBOARD_OBJECT_ACCESS_KEY_ID'],['DASHBOARD_RECOVERY_OBJECT_SECRET_ACCESS_KEY','DASHBOARD_OBJECT_SECRET_ACCESS_KEY']];
   for(const [sourceKey,targetKey] of pairs){fail(!!process.env[sourceKey],'RECOVERY_OBJECT_STORAGE_TARGET_REQUIRED');storageEnv[targetKey]=process.env[sourceKey];}
   fail(storageEnv.DASHBOARD_OBJECT_BUCKET!==process.env.DASHBOARD_OBJECT_BUCKET&&storageEnv.DASHBOARD_OBJECT_ACCESS_KEY_ID!==process.env.DASHBOARD_OBJECT_ACCESS_KEY_ID,'RECOVERY_STORAGE_TARGET_MUST_BE_SEPARATE');
  }
  const storage=spawnSync(process.execPath,['--import','tsx','scripts/storage-backup.mjs','restore',path.join(directory,'storage')],{cwd:root,env:storageEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024});
  if(storage.error||storage.status!==0)throw Error('RECOVERY_STORAGE_RESTORE_FAILED');
  let restoredStorage;try{restoredStorage=JSON.parse(storage.stdout.trim().split('\n').at(-1));}catch{throw Error('RECOVERY_STORAGE_RESTORE_FAILED');}
  fail(restoredStorage.restored===manifest.storage.objects&&restoredStorage.references===manifest.storage.references,'RECOVERY_STORAGE_RESTORE_MISMATCH');
 }finally{await rm(temp,{force:true});}
}
async function main(){
 const [action,folder]=process.argv.slice(2);
 if(action==='backup'&&folder===undefined)return backup();
 if(action==='restore'&&folder)return restore(folder);
 throw Error('Usage: dashboard-backup.mjs backup | restore BACKUP_DIRECTORY');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(error=>{console.error(error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'DASHBOARD_BACKUP_FAILED');process.exitCode=1;});
}
