import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/server/local-credentials.ts';
import {privateDirectory,privateJson,readDevelopmentSettings,developmentRuntime} from './development/environment.mjs';
import {standaloneCodespacesOrigin} from './development/standalone.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),folder=path.join(root,'.local/codespaces-preview');
try{
 if(process.versions.node.split('.')[0]!=='22'||process.argv.length!==2)throw Error('Use Node 22 and npm run dev:codespaces:setup.');
 const origin=standaloneCodespacesOrigin(),settings=await readDevelopmentSettings(root),runtime=developmentRuntime(settings,root);
 await privateDirectory(folder);
 const statefile=path.join(folder,'account.json');let state;
 try{const info=await lstat(statefile);if(!info.isFile()||info.isSymbolicLink()||(info.mode&0o077))throw Error('Unsafe preview account state.');state=JSON.parse(await readFile(statefile,'utf8'));}
 catch(error){if(error.code!=='ENOENT')throw error;state={userId:randomUUID(),workspaceId:'dashboard_preview_'+randomUUID().replaceAll('-',''),email:'dashboard-developer@example.invalid',password:randomBytes(24).toString('base64url')};await privateJson(statefile,state,{create:true});}
 if(!/^[a-f0-9-]{36}$/.test(state.userId)||!/^dashboard_preview_[a-f0-9]{32}$/.test(state.workspaceId)||!/^dashboard-developer@example\.invalid$/.test(state.email)||!/^[A-Za-z0-9_-]{32}$/.test(state.password))throw Error('Invalid local preview account state.');
 const passwordHash=await hashPassword(state.password),db=new PrismaClient({datasources:{db:{url:runtime.DASHBOARD_DATABASE_URL}}});
 try{
  const identity=await db.$queryRaw`SELECT current_database() AS name,current_user AS role`;
  if(identity[0].name!=='dashboard_dev'||identity[0].role!=='dashboard_development_runtime')throw Error('Preview seed requires the dedicated development runtime.');
  await db.$transaction(async tx=>{
   const user=await tx.dashboardUser.upsert({
    where:{externalSubject:'dashboard-local|'+state.userId},
    create:{id:state.userId,externalSubject:'dashboard-local|'+state.userId,email:state.email,displayName:'Dashboard Developer',passwordHash,emailVerifiedAt:new Date()},
    update:{email:state.email,displayName:'Dashboard Developer',passwordHash,emailVerifiedAt:new Date(),erasureRequestedAt:null}
   });
   await tx.dashboardWorkspace.upsert({where:{id:state.workspaceId},create:{id:state.workspaceId,name:'Dashboard development preview'},update:{}});
   await tx.dashboardMembership.upsert({where:{userId_workspaceId:{userId:user.id,workspaceId:state.workspaceId}},create:{userId:user.id,workspaceId:state.workspaceId,role:'OWNER'},update:{role:'OWNER'}});
   await tx.dashboardSubscription.upsert({where:{workspaceId:state.workspaceId},create:{workspaceId:state.workspaceId,planCode:'STARTER',status:'ACTIVE',currentPeriodEnd:new Date(Date.now()+30*86400000)},update:{status:'ACTIVE',currentPeriodEnd:new Date(Date.now()+30*86400000)}});
  });
 }finally{await db.$disconnect();}
 await privateJson(path.join(folder,'settings.json'),{workspaceId:state.workspaceId,email:state.email,publicOrigin:origin});
 console.log('Codespaces local account and preview workspace are ready. Keep port 3000 PRIVATE.');
 console.log('Developer email: '+state.email);console.log('Developer password: '+state.password);
 console.log('Start: npm run dev:serve -- --codespaces');
 console.log('Open: '+origin+'/dashboard/app/login');
}catch(error){console.error(error.message);process.exitCode=1;}
