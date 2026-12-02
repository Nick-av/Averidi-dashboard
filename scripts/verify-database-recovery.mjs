import {createDashboardPrismaClient} from '../src/server/prisma-client.ts';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {verificationDatabases} from './verification/contracts.mjs';
import * as fixtureModule from '../tests/fixtures/database-domains.ts';
const {databaseDomainFixture}=fixtureModule.default??fixtureModule;
const {runtime,owner}=verificationDatabases(process.env.DASHBOARD_DATABASE_URL,process.env.DASHBOARD_MIGRATION_DATABASE_URL);
const db=createDashboardPrismaClient(owner.toString());
const folder=await mkdtemp(path.join(tmpdir(),'dashboard-database-recovery-')),target='dashboard_restore_'+randomUUID().replaceAll('-','');
let created=false,fixture;
const baseEnv={...process.env,PGPASSWORD:decodeURIComponent(owner.password),PGCONNECT_TIMEOUT:'5'};
const connection=['--host',owner.hostname.replace(/^\[|\]$/g,''),'--port',owner.port||'5432','--username',decodeURIComponent(owner.username)];
const tool=name=>process.env.DASHBOARD_PG_BIN?path.join(process.env.DASHBOARD_PG_BIN,name):name;
function run(command,args,env=baseEnv){
 const r=spawnSync(command,args,{env,encoding:'utf8',maxBuffer:16*1024*1024});
 if(r.error||r.status!==0)throw Error('DATABASE_RECOVERY_COMMAND_FAILED');
 return r.stdout.trim();
}
const node=(args,env)=>run(process.execPath,args,env);
try{
 const version=Number((await db.$queryRaw`SHOW server_version_num`)[0].server_version_num);
 if(version<170000||version>=180000)throw Error('DATABASE_RECOVERY_REQUIRES_POSTGRESQL_17');
 const storageRoot=path.join(folder,'source-storage'),backupRoot=path.join(folder,'backups'),recoveryRoot=path.join(folder,'recovery-storage');
 await mkdir(storageRoot,{recursive:true,mode:0o700});
 process.env.DASHBOARD_STORAGE_BACKEND='local';process.env.DASHBOARD_STORAGE_ROOT=storageRoot;
 fixture=await db.$transaction(tx=>databaseDomainFixture(tx),{timeout:30000});
 const storageModule=await import('../src/server/storage.ts');
 for(const object of fixture.storageObjects)await storageModule.writeDashboardObject(object.key,object.bytes);
 const before=node(['--import','tsx','scripts/database-fingerprint.mjs'],{...baseEnv,DASHBOARD_DATABASE_URL:runtime.toString()});
 const backupEnv={
  ...process.env,
  DASHBOARD_DATABASE_URL:runtime.toString(),
  DASHBOARD_MIGRATION_DATABASE_URL:owner.toString(),
  DASHBOARD_BACKUP_DATABASE_URL:owner.toString(),
  DASHBOARD_BACKUP_ROOT:backupRoot,
  DASHBOARD_DATABASE_BACKUP_KEY:randomBytes(32).toString('hex'),
  DASHBOARD_STORAGE_BACKUP_KEY:randomBytes(32).toString('hex'),
  DASHBOARD_STORAGE_BACKEND:'local',
  DASHBOARD_STORAGE_ROOT:storageRoot,
  DASHBOARD_WORKER_ENABLED:'false',
  DASHBOARD_BACKUP_RETENTION_DAYS:'30',
 };
 const backup=spawnSync(process.execPath,['--import','tsx','scripts/dashboard-backup.mjs','backup'],{cwd:process.cwd(),env:backupEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:2*1024*1024});
 if(backup.error||backup.status!==0)throw Error('DATABASE_BACKUP_RUN_FAILED');
 const backupResult=JSON.parse(backup.stdout.trim().split('\n').at(-1));
 const backupDirectory=path.join(backupRoot,backupResult.backup);
 run(tool('createdb'),[...connection,target]);created=true;
 const restoredOwner=new URL(owner);restoredOwner.pathname='/'+target;
 const restoredRuntime=new URL(runtime);restoredRuntime.pathname='/'+target;
 const recoveryEnv={
  ...backupEnv,
  DASHBOARD_RECOVERY_MIGRATION_DATABASE_URL:restoredOwner.toString(),
  DASHBOARD_RECOVERY_DATABASE_URL:restoredRuntime.toString(),
  DASHBOARD_RECOVERY_STORAGE_ROOT:recoveryRoot,
 };
 node(['--import','tsx','scripts/dashboard-backup.mjs','restore',backupDirectory],recoveryEnv);
 node(['--import','tsx','scripts/check-database.mjs'],{...recoveryEnv,DASHBOARD_DATABASE_URL:restoredRuntime.toString(),DASHBOARD_MIGRATION_DATABASE_URL:restoredOwner.toString()});
 const after=node(['--import','tsx','scripts/database-fingerprint.mjs'],{...recoveryEnv,DASHBOARD_DATABASE_URL:restoredRuntime.toString()});
 if(before!==after)throw Error('DATABASE_RECOVERY_FINGERPRINT_MISMATCH');
 const fingerprint=JSON.parse(after),result={passed:true,tables:Object.keys(fingerprint).length,fixtureDomains:Object.keys(fixture.ids).length,encryptedDatabaseBackup:true,storageBackup:true,separateEnvironmentRestore:true};
 const report=process.env.DASHBOARD_DATABASE_RECOVERY_REPORT;if(report)await writeFile(report,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}catch(error){console.error(error instanceof Error?error.message:'DATABASE_RECOVERY_FAILED');process.exitCode=1;}
finally{
 try{
  if(created)run(tool('dropdb'),[...connection,'--if-exists',target]);
  if(fixture){
   await db.dashboardObservationBucket.deleteMany({where:fixture.observationBucketKey});
   await db.dashboardWorkspace.delete({where:{id:fixture.workspace.id}});
   await db.dashboardOrganization.delete({where:{id:fixture.org.id}});
   await db.dashboardUser.delete({where:{id:fixture.user.id}});
   await db.dashboardBillingPlan.deleteMany({where:{id:fixture.ids.dashboardBillingPlan}});
   await db.dashboardConfiguration.deleteMany({where:{id:fixture.ids.dashboardConfiguration}});
  }
 }finally{await db.$disconnect();await rm(folder,{recursive:true,force:true});}
}
