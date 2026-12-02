import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,chmod,lstat} from 'node:fs/promises';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {sealRelease,verifyRelease,initializeHost,installRelease,inventory} from '../scripts/releases/artifact.mjs';
import {runtimeSettings,validateProductionRuntimeEnv,validateProductionConfiguration,releaseHost,hostRequest} from '../scripts/releases/host.mjs';
const validEnv=(storage:string)=>({DASHBOARD_DATABASE_URL:'postgresql://dashboard_runtime:test@127.0.0.1:5432/dashboard_test',DASHBOARD_STORAGE_BACKEND:'local',DASHBOARD_STORAGE_ROOT:storage,DASHBOARD_PUBLIC_URL:'https://dashboard.example.test',DASHBOARD_PUBLIC_ORIGIN:'https://dashboard.example.test',DASHBOARD_SESSION_SECRET:'a'.repeat(64),DASHBOARD_SESSION_VERSION:'1',DASHBOARD_EMAIL_API_KEY:'re_test_key',DASHBOARD_EMAIL_FROM:'Dashboard <accounts@example.test>',DASHBOARD_STORAGE_BACKUP_KEY:'b'.repeat(64),DASHBOARD_RELEASE_MODE:'OFF',DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'false',DASHBOARD_ADMIN_BRIDGE_ENABLED:'false',DASHBOARD_BILLING_ENABLED:'false',DASHBOARD_BILLING_SELF_SERVICE_ENABLED:'false',DASHBOARD_DATA_CONNECTORS_ENABLED:'false',DASHBOARD_RATE_LIMIT_TRUST_PROXY:'true',DASHBOARD_RATE_LIMIT_IP_HEADER:'x-dashboard-client-ip'});
async function fixture(){
 const root=await mkdtemp(path.join(tmpdir(),'dashboard-release-unit-')),artifact=path.join(root,'artifact');await mkdir(artifact,{mode:0o700});
 const files={'package.json':JSON.stringify({name:'averidi-dashboard'}),'package-lock.json':'{}','next.config.ts':'export default {};','.next/BUILD_ID':'fixture','.next/required-server-files.json':JSON.stringify({config:{basePath:'/dashboard/app'}}),'.next/routes-manifest.json':JSON.stringify({basePath:'/dashboard/app'}),'.next/server/app-paths-manifest.json':JSON.stringify({'/api/health/ready/route':'app/api/health/ready/route.js'}),'.next/server/app/api/health/ready/route.js':'fixture','node_modules/next/dist/bin/next':'fixture','scripts/releases/worker.mjs':'fixture','scripts/check-database.mjs':'fixture','scripts/check-storage.mjs':'fixture','prisma/schema.prisma':'fixture','prisma.config.ts':'fixture','prisma/migrations/20260101000000_fixture/migration.sql':'SELECT 1;'};
 for(const [p,value] of Object.entries(files)){await mkdir(path.dirname(path.join(artifact,p)),{recursive:true});await writeFile(path.join(artifact,p),value);}
 return {root,artifact,cleanup:()=>rm(root,{recursive:true,force:true})};
}
test('release inventory detects content/mode/addition/removal drift and validates the reviewed digest',async()=>{
 const f=await fixture();try{
  const result=await sealRelease(f.artifact,{version:'v1',revision:'a'.repeat(40)});assert.equal((await verifyRelease(f.artifact,result.digest)).migrationDigest,result.migrationDigest);
  await assert.rejects(verifyRelease(f.artifact,'b'.repeat(64)),/DIGEST_MISMATCH/);
  await writeFile(path.join(f.artifact,'package-lock.json'),'changed');await assert.rejects(verifyRelease(f.artifact,result.digest),/INTEGRITY/);await writeFile(path.join(f.artifact,'package-lock.json'),'{}');
  await writeFile(path.join(f.artifact,'unexpected.txt'),'changed');await assert.rejects(verifyRelease(f.artifact,result.digest),/INTEGRITY/);await rm(path.join(f.artifact,'unexpected.txt'));
  const originalMode=(await lstat(path.join(f.artifact,'package-lock.json'))).mode&0o777;await chmod(path.join(f.artifact,'package-lock.json'),0o700);await assert.rejects(verifyRelease(f.artifact,result.digest),/INTEGRITY/);await chmod(path.join(f.artifact,'package-lock.json'),originalMode);
  await mkdir(path.join(f.artifact,'.next/cache'),{recursive:true});await writeFile(path.join(f.artifact,'.next/cache/runtime'),'cache');assert.equal((await verifyRelease(f.artifact,result.digest)).digest,result.digest);
  await rm(path.join(f.artifact,'.next/BUILD_ID'));await assert.rejects(verifyRelease(f.artifact,result.digest),/INTEGRITY/);
 }finally{await f.cleanup();}
});
test('artifacts refuse secret files, external links, manifest links and cache links',async()=>{
 const f=await fixture();try{
  await writeFile(path.join(f.artifact,'.env.production'),'secret');await assert.rejects(inventory(f.artifact),/SECRET_OR_GIT/);await rm(path.join(f.artifact,'.env.production'));
  await symlink('../outside',path.join(f.artifact,'escape'));await assert.rejects(inventory(f.artifact),/LINK_ESCAPE/);await rm(path.join(f.artifact,'escape'));
  await symlink('/tmp',path.join(f.artifact,'.next/cache'));await assert.rejects(inventory(f.artifact),/CACHE_REJECTED/);await rm(path.join(f.artifact,'.next/cache'));
  await symlink('package-lock.json',path.join(f.artifact,'release.json'));await assert.rejects(verifyRelease(f.artifact),/MANIFEST_REJECTED/);
 }finally{await f.cleanup();}
});
test('installation is private, content addressed, idempotent and cannot select an unrelated host directory',async()=>{
 const f=await fixture();try{
  const host=path.join(f.root,'host');await initializeHost(host);const release=await sealRelease(f.artifact,{version:'v1',revision:'a'.repeat(40)});
  await installRelease(host,f.artifact,release.digest);await installRelease(host,f.artifact,release.digest);assert.equal((await verifyRelease(path.join(host,'releases',release.digest),release.digest)).digest,release.digest);
  const foreign=path.join(f.root,'foreign');await mkdir(foreign,{mode:0o700});await writeFile(path.join(foreign,'existing-app'),'existing');await assert.rejects(initializeHost(foreign),/FOREIGN_RELEASE_HOST/);assert.equal(await readFile(path.join(foreign,'existing-app'),'utf8'),'existing');
  await chmod(host,0o755);await assert.rejects(installRelease(host,f.artifact,release.digest),/PRIVATE_DIRECTORY/);
 }finally{await f.cleanup();}
});
test('runtime credentials remain outside builds; unsafe environment keys, other-product targets and owner leakage are rejected',async()=>{
 const f=await fixture();try{
  const host=path.join(f.root,'host');await initializeHost(host);const file=path.join(host,'runtime.json'),settings={port:39001,env:validEnv(path.join(path.dirname(f.root),'dashboard-storage-'+path.basename(f.root)))};
  await writeFile(file,JSON.stringify(settings),{mode:0o600});const config=await runtimeSettings(host);assert.equal(config.env.DASHBOARD_RELEASE_MODE,'OFF');assert.equal(config.env.DASHBOARD_MIGRATION_DATABASE_URL,'');assert.equal(config.env.DASHBOARD_WORKER_ENABLED,'true');assert.equal(Reflect.get(config.env,'DATABASE_URL'),undefined);assert.equal(Reflect.get(config.env,'NODE_OPTIONS'),undefined);
  for(const extra of [{NODE_OPTIONS:'--require evil'},{DASHBOARD_MIGRATION_DATABASE_URL:'postgresql://owner:secret@db/dashboard'},{DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'true'},{DASHBOARD_DATABASE_URL:'postgresql://website:secret@db/sales_solutions'},{DASHBOARD_STORAGE_ROOT:path.join(host,'releases','uploads')},{DASHBOARD_SESSION_SECRET:'short'},{DASHBOARD_PUBLIC_ORIGIN:'http://dashboard.example.test'},{DASHBOARD_BILLING_ENABLED:'true'},{DASHBOARD_DATA_CONNECTORS_ENABLED:'true'},{DASHBOARD_EMAIL_API_KEY:'missing'}]){await writeFile(file,JSON.stringify({...settings,env:{...settings.env,...extra}}));await assert.rejects(runtimeSettings(host),/RELEASE_/);}
  await writeFile(file,JSON.stringify(settings));await chmod(file,0o644);await assert.rejects(runtimeSettings(host),/PRIVATE_CONFIG/);
  await assert.rejects(releaseHost(host,new AbortController().signal),/HOST_LOCK_REQUIRED/);
 }finally{await f.cleanup();}
});

test('production configuration enables billing and connectors only with valid provider credentials and independent secrets',async()=>{
 const f=await fixture();try{
  const base=validEnv(path.join(path.dirname(f.root),'dashboard-storage-'+path.basename(f.root)));
  const stripe={DASHBOARD_BILLING_ENABLED:'true',DASHBOARD_BILLING_SELF_SERVICE_ENABLED:'true',DASHBOARD_BILLING_STRIPE_MODE:'test',DASHBOARD_BILLING_STRIPE_SECRET_KEY:'sk_test_12345678',DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET:'whsec_1234567890123456'};
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe},f.root),/RELEASE_PAYPAL_CONFIGURATION_REQUIRED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_BILLING_SELF_SERVICE_ENABLED:'true'},f.root),/RELEASE_BILLING_DEPENDENCY_REQUIRED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,DASHBOARD_BILLING_STRIPE_SECRET_KEY:'sk_live_12345678'},f.root),/RELEASE_STRIPE_CONFIGURATION_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,DASHBOARD_BILLING_STRIPE_WEBHOOK_SECRET:'missing'},f.root),/RELEASE_STRIPE_CONFIGURATION_REJECTED/);
  const paypal={DASHBOARD_BILLING_PAYPAL_MODE:'sandbox',DASHBOARD_BILLING_PAYPAL_CLIENT_ID:'client_identifier_123',DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET:'client_secret_value_123',DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID:'WEBHOOK-12345678'};
  assert.equal(validateProductionRuntimeEnv({...base,...stripe,...paypal},f.root).releaseMode,'OFF');
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,...paypal,DASHBOARD_BILLING_PAYPAL_CLIENT_ID:'REPLACE_WITH_CLIENT_ID'},f.root),/RELEASE_PAYPAL_CONFIGURATION_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,...paypal,DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET:'REPLACE_WITH_CLIENT_SECRET'},f.root),/RELEASE_PAYPAL_CONFIGURATION_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,...paypal,DASHBOARD_BILLING_PAYPAL_MODE:'live'},f.root),/RELEASE_BILLING_PROVIDER_MODE_MISMATCH/);
  const liveStripe={...stripe,DASHBOARD_BILLING_STRIPE_MODE:'live',DASHBOARD_BILLING_STRIPE_SECRET_KEY:'sk_live_12345678'};
  const livePaypal={...paypal,DASHBOARD_BILLING_PAYPAL_MODE:'live'};
  assert.equal(validateProductionRuntimeEnv({...base,...liveStripe,...livePaypal},f.root).releaseMode,'OFF');
  assert.throws(()=>validateProductionRuntimeEnv({...base,...stripe,...paypal,DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID:''},f.root),/RELEASE_PAYPAL_CONFIGURATION_REJECTED/);
  const connectors={DASHBOARD_DATA_CONNECTORS_ENABLED:'true',DASHBOARD_CONNECTOR_ENCRYPTION_KEY:'c'.repeat(64)};
  assert.equal(validateProductionRuntimeEnv({...base,...connectors},f.root).releaseMode,'OFF');
  assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_DATA_CONNECTORS_ENABLED:'true'},f.root),/RELEASE_CONNECTOR_ENCRYPTION_KEY_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...connectors,DASHBOARD_CONNECTOR_SHOPIFY_CLIENT_ID:'client-only'},f.root),/RELEASE_CONNECTOR_CREDENTIAL_PAIR_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,...connectors,DASHBOARD_CONNECTOR_WOOCOMMERCE_ORIGINS:'http://insecure.example'},f.root),/RELEASE_WOOCOMMERCE_ORIGINS_REJECTED/);
  assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'true'},f.root),/RELEASE_CROSS_PRODUCT_INTEGRATION_DISABLED/);
 }finally{await f.cleanup();}
});

test('production configuration requires HTTPS origin, independent strong keys, sender, dedicated database roles and isolated integration settings',async()=>{
 const f=await fixture();try{
  const env=validEnv(path.join(path.dirname(f.root),'dashboard-storage-'+path.basename(f.root)));
  assert.equal(validateProductionRuntimeEnv(env,f.root).releaseMode,'OFF');
  for(const patch of [{DASHBOARD_PUBLIC_URL:'http://dashboard.example.test'},{DASHBOARD_PUBLIC_ORIGIN:'https://other.example.test'},{DASHBOARD_SESSION_SECRET:'weak'},{DASHBOARD_STORAGE_BACKUP_KEY:'weak'},{DASHBOARD_EMAIL_API_KEY:'not-resend'},{DASHBOARD_EMAIL_FROM:'not-an-email'},{DASHBOARD_RELEASE_MODE:'GENERAL'},{DASHBOARD_DATA_CONNECTORS_ENABLED:'true'}])assert.throws(()=>validateProductionRuntimeEnv({...env,...patch},f.root),/RELEASE_/);
  const host=path.join(f.root,'host');await initializeHost(host);
  await writeFile(path.join(host,'runtime.json'),JSON.stringify({port:39003,env}),{mode:0o600});
  await writeFile(path.join(host,'migration.json'),JSON.stringify({DASHBOARD_MIGRATION_DATABASE_URL:'postgresql://dashboard_migrations:owner@127.0.0.1:5432/dashboard_test?schema=public'}),{mode:0o600});
  const config=await validateProductionConfiguration(host);assert.equal(config.runtimeRole,'dashboard_runtime');assert.equal(config.migrationRole,'dashboard_migrations');
  await writeFile(path.join(host,'migration.json'),JSON.stringify({DASHBOARD_MIGRATION_DATABASE_URL:'postgresql://dashboard_runtime:owner@127.0.0.1:5432/dashboard_test?schema=public'}),{mode:0o600});
  await assert.rejects(validateProductionConfiguration(host),/RELEASE_MIGRATION_DATABASE_REJECTED/);
  await writeFile(path.join(host,'migration.json'),JSON.stringify({DASHBOARD_MIGRATION_DATABASE_URL:'postgresql://dashboard_migrations:REPLACE_WITH_MIGRATION_PASSWORD@127.0.0.1:5432/dashboard_test?schema=public'}),{mode:0o600});
  await assert.rejects(validateProductionConfiguration(host),/RELEASE_MIGRATION_DATABASE_REJECTED/);
 }finally{await f.cleanup();}
});
test('native supervisor owns an exclusive kernel lock and authenticates its loopback control endpoint',async()=>{
 const f=await fixture();let child:ReturnType<typeof spawn>|undefined;try{
  const host=path.join(f.root,'host');await initializeHost(host);await writeFile(path.join(host,'runtime.json'),JSON.stringify({port:39002,env:validEnv(path.join(path.dirname(f.root),'dashboard-storage-'+path.basename(f.root)))}),{mode:0o600});
  child=spawn(process.execPath,['scripts/dashboard-release.mjs','serve',host],{stdio:['ignore','pipe','pipe']});let output='';child.stdout?.on('data',d=>{output+=d});child.stderr?.on('data',d=>{output+=d});
  let ready=false;for(let i=0;i<50;i++){try{const result=await hostRequest(host,{action:'status'});assert.equal(result.current,null);assert.equal(result.running,false);ready=true;break;}catch{}if(child.exitCode!==null)throw Error(output);await delay(100);}assert.equal(ready,true,output);
  const control=JSON.parse(await readFile(path.join(host,'control.json'),'utf8'));
  const forbidden=await new Promise<string>((resolve,reject)=>{const socket=net.createConnection({host:'127.0.0.1',port:control.port});let body='';socket.once('error',reject);socket.once('connect',()=>socket.write(JSON.stringify({token:'0'.repeat(64),body:{action:'status'}})+'\n'));socket.on('data',data=>{body+=data});socket.once('end',()=>resolve(body));});assert.equal(JSON.parse(forbidden).ok,false);assert.equal(JSON.parse(forbidden).result,undefined);
  const duplicate=spawn(process.execPath,['scripts/dashboard-release.mjs','serve',host],{stdio:'ignore'});assert.notEqual(await new Promise(r=>duplicate.once('exit',r)),0);
  assert.equal((await hostRequest(host,{action:'status'})).maintenance,false);
 }finally{if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>child!.once('exit',r));}await f.cleanup();}
});

test('production artifacts reject incomplete Next build output and missing readiness route',async()=>{
 const f=await fixture();try{
  const release=await sealRelease(f.artifact,{version:'v1',revision:'a'.repeat(40)});
  await rm(path.join(f.artifact,'.next/server/app/api/health/ready/route.js'));
  await assert.rejects(verifyRelease(f.artifact,release.digest),/BUILD_OUTPUT_INCOMPLETE/);
 }finally{await f.cleanup();}
});


test('hosted release artifacts and host roots are isolated by release channel',async()=>{
 const f=await fixture();try{
  const development=await sealRelease(f.artifact,{version:'v1-dev.1',revision:'a'.repeat(40),channel:'development'});
  assert.equal((await verifyRelease(f.artifact,development.digest,'development')).manifest.channel,'development');
  await assert.rejects(verifyRelease(f.artifact,development.digest,'production'),/RELEASE_CHANNEL_MISMATCH/);
  const devHost=path.join(f.root,'host-development');await initializeHost(devHost,'development');
  await installRelease(devHost,f.artifact,development.digest);
  await assert.rejects(initializeHost(devHost,'preview'),/RELEASE_HOST_CHANNEL_MISMATCH/);
  const productionHost=path.join(f.root,'host-production');await initializeHost(productionHost,'production');
  await assert.rejects(installRelease(productionHost,f.artifact,development.digest),/RELEASE_CHANNEL_MISMATCH/);
 }finally{await f.cleanup();}
});
test('non-production hosted runtime requires channel-matched database and storage',()=>{
 const development={...validEnv('/var/lib/averidi-dashboard-development-data'),DASHBOARD_DATABASE_URL:'postgresql://dashboard_runtime:test@127.0.0.1:5432/averidi_dashboard_development',DASHBOARD_PUBLIC_URL:'https://dashboard-development.example.invalid',DASHBOARD_PUBLIC_ORIGIN:'https://dashboard-development.example.invalid',DASHBOARD_RELEASE_CHANNEL:'development'};
 assert.equal(validateProductionRuntimeEnv(development,'/var/lib/averidi-host','development').channel,'development');
 assert.throws(()=>validateProductionRuntimeEnv({...development,DASHBOARD_DATABASE_URL:'postgresql://dashboard_runtime:test@127.0.0.1:5432/averidi_dashboard_prod'},'/var/lib/averidi-host','development'),/RELEASE_CHANNEL_DATA_ISOLATION_REJECTED/);
 assert.throws(()=>validateProductionRuntimeEnv({...development,DASHBOARD_STORAGE_ROOT:'/var/lib/averidi-dashboard-data'},'/var/lib/averidi-host','development'),/RELEASE_CHANNEL_DATA_ISOLATION_REJECTED/);
 assert.throws(()=>validateProductionRuntimeEnv({...development,DASHBOARD_PUBLIC_URL:'https://dashboard.example.invalid',DASHBOARD_PUBLIC_ORIGIN:'https://dashboard.example.invalid'},'/var/lib/averidi-host','development'),/RELEASE_CHANNEL_ORIGIN_ISOLATION_REJECTED/);
 assert.throws(()=>validateProductionRuntimeEnv(development,'/var/lib/averidi-host','preview'),/RELEASE_RUNTIME_CHANNEL_MISMATCH/);
});

test('hosted runtime validates provider-backed storage and channel-specific buckets',()=>{
 const base={...validEnv('/unused-local-path'),DASHBOARD_STORAGE_BACKEND:'object',DASHBOARD_DATABASE_URL:'postgresql://dashboard_runtime:test@127.0.0.1:5432/averidi_dashboard_prod',DASHBOARD_PUBLIC_URL:'https://www.averidi.com',DASHBOARD_PUBLIC_ORIGIN:'https://www.averidi.com',DASHBOARD_RELEASE_CHANNEL:'production',DASHBOARD_OBJECT_ENDPOINT:'https://objects.example.test',DASHBOARD_OBJECT_BUCKET:'averidi-dashboard-production-files',DASHBOARD_OBJECT_REGION:'auto',DASHBOARD_OBJECT_ACCESS_KEY_ID:'averidi-dashboard-access-key',DASHBOARD_OBJECT_SECRET_ACCESS_KEY:'strong-object-secret-value'};
 delete (base as Record<string,unknown>).DASHBOARD_STORAGE_ROOT;
 assert.equal(validateProductionRuntimeEnv(base,'/var/lib/averidi-host').storageBackend,'object');
 const development={...base,DASHBOARD_RELEASE_CHANNEL:'development',DASHBOARD_DATABASE_URL:'postgresql://dashboard_runtime:test@127.0.0.1:5432/averidi_dashboard_development',DASHBOARD_PUBLIC_URL:'https://dashboard-development.example.invalid',DASHBOARD_PUBLIC_ORIGIN:'https://dashboard-development.example.invalid',DASHBOARD_OBJECT_BUCKET:'averidi-dashboard-development-files'};
 assert.equal(validateProductionRuntimeEnv(development,'/var/lib/averidi-host','development').channel,'development');
 assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_OBJECT_BUCKET:'averidi-dashboard-development-files'},'/var/lib/averidi-host'),/RELEASE_CHANNEL_DATA_ISOLATION_REJECTED/);
 assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_OBJECT_ENDPOINT:'https://objects.example.invalid'},'/var/lib/averidi-host'),/RELEASE_OBJECT_STORAGE_CONFIG_REJECTED/);
 assert.throws(()=>validateProductionRuntimeEnv({...base,DASHBOARD_OBJECT_SECRET_ACCESS_KEY:'REPLACE_WITH_SECRET'},'/var/lib/averidi-host'),/RELEASE_OBJECT_STORAGE_CONFIG_REJECTED/);
});
