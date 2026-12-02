import {randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const separator=process.argv.indexOf('--');
if(separator<0||separator===process.argv.length-1){
 console.error('Usage: node scripts/with-upload-test-database.mjs -- <command> [args...]');
 process.exit(2);
}
if(process.versions.node.split('.')[0]!=='22'){
 console.error('Upload HTTP acceptance requires Node 22.');
 process.exit(2);
}
const [command,...args]=process.argv.slice(separator+1);
const project='dashboard-upload-'+randomUUID().replaceAll('-','').slice(0,12);
const compose=['compose','--project-name',project,'-f',path.join(root,'infrastructure/development/compose.test.yaml')];
const baseEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>
 !key.startsWith('DASHBOARD_')&&!['DATABASE_URL','COMPOSE_FILE','COMPOSE_PROJECT_NAME','NODE_EXTRA_CA_CERTS'].includes(key)
));
Object.assign(baseEnv,{CHECKPOINT_DISABLE:'1',NEXT_TELEMETRY_DISABLED:'1'});
let provisioned=false,child=null,exitCode=1;

function run(command,args,env=baseEnv,timeout=600000,capture=false){
 const result=spawnSync(command,args,{cwd:root,env,encoding:'utf8',stdio:capture?'pipe':'inherit',timeout});
 if(result.error||result.signal||result.status!==0){
  if(capture&&result.stdout)process.stderr.write(result.stdout);
  if(capture&&result.stderr)process.stderr.write(result.stderr);
  throw Error('Upload test database command failed: '+command+' '+args[0]);
 }
 return capture?result.stdout.trim():undefined;
}

try{
 run('docker',['compose','version'],baseEnv,30000);
 provisioned=true;
 run('docker',[...compose,'up','-d','--wait'],baseEnv,180000);
 const address=run('docker',[...compose,'port','postgres','5432'],baseEnv,30000,true);
 const match=/^127\.0\.0\.1:(\d+)$/.exec(address);
 if(!match)throw Error('Upload tests require a loopback-only disposable PostgreSQL port.');
 const port=match[1];
 const ownerUrl='postgresql://dashboard:dashboard-test-only@127.0.0.1:'+port+'/dashboard_test?schema=public';
 const runtimePassword=randomBytes(32).toString('hex');
 const runtimeUrl='postgresql://dashboard_upload_runtime:'+runtimePassword+'@127.0.0.1:'+port+'/dashboard_test?schema=public';
 const migrationEnv={...baseEnv,DASHBOARD_DATABASE_URL:ownerUrl,DASHBOARD_MIGRATION_DATABASE_URL:ownerUrl};
 run(process.execPath,['node_modules/prisma/build/index.js','generate','--schema','prisma/schema.prisma'],migrationEnv);
 run(process.execPath,['--import','tsx','scripts/migrate-database.mjs'],migrationEnv);
 const runtimeEnv={...baseEnv,DASHBOARD_DATABASE_URL:runtimeUrl,DASHBOARD_MIGRATION_DATABASE_URL:ownerUrl};
 run(process.execPath,['--import','tsx','scripts/create-verification-role.mjs'],runtimeEnv);
 run(process.execPath,['--import','tsx','scripts/grant-database-access.mjs'],runtimeEnv);
 run(process.execPath,['--import','tsx','scripts/check-database.mjs'],runtimeEnv);
 const testEnv={...baseEnv,DASHBOARD_DATABASE_URL:runtimeUrl};
 child=spawn(command,args,{cwd:root,env:testEnv,stdio:'inherit',shell:false});
 exitCode=await new Promise(resolve=>{
  let settled=false;
  const finish=code=>{if(settled)return;settled=true;child=null;resolve(code);};
  child.once('error',()=>finish(1));
  child.once('exit',code=>finish(code??1));
 });
}catch(error){
 console.error(error instanceof Error?error.message:'UPLOAD_HTTP_TEST_DATABASE_FAILED');
 exitCode=1;
}finally{
 if(child&&child.exitCode===null){
  child.kill('SIGTERM');
  await new Promise(resolve=>child.once('exit',resolve));
 }
 if(provisioned){
  try{run('docker',[...compose,'down','--volumes','--remove-orphans'],baseEnv,120000);}
  catch{console.error('Upload test disposable database cleanup failed.');exitCode=1;}
 }
}
process.exitCode=exitCode;
