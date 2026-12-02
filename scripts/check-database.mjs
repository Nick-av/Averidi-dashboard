import prismaInternals from '@prisma/internals';
const {getDMMF}=prismaInternals;
import {createDashboardPrismaClient} from '../src/server/prisma-client.ts';
import {readdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as boundaryModule from '../src/server/data-boundary.ts';
const {requireDashboardDatabaseUrl}=boundaryModule.default??boundaryModule;
const ownerMode=process.env.DASHBOARD_DATABASE_CHECK_MODE==='owner'||process.argv.includes('--owner');
const url=requireDashboardDatabaseUrl(ownerMode?process.env.DASHBOARD_MIGRATION_DATABASE_URL:process.env.DASHBOARD_DATABASE_URL);
const runtimeUrl=ownerMode?new URL(requireDashboardDatabaseUrl(process.env.DASHBOARD_RUNTIME_DATABASE_URL)):null;
const db=createDashboardPrismaClient(url);
try{
 const identity=await db.$queryRaw`SELECT current_database() AS name,current_user AS role`;
 if(identity[0]?.name!==decodeURIComponent(new URL(url).pathname.slice(1)))throw new Error('RELEASE_DATABASE_IDENTITY_REJECTED');
 if(ownerMode&&(!runtimeUrl||runtimeUrl.hostname!==new URL(url).hostname||runtimeUrl.port!==new URL(url).port||runtimeUrl.pathname!==new URL(url).pathname||decodeURIComponent(runtimeUrl.username)===identity[0]?.role))throw new Error('RELEASE_DATABASE_ROLE_SEPARATION_REJECTED');
 const schemaPermissions=await db.$queryRaw`SELECT has_schema_privilege(current_user,current_schema(),'USAGE') AS can_use,has_schema_privilege(current_user,current_schema(),'CREATE') AS can_create`;
 if(schemaPermissions.length!==1||schemaPermissions[0].can_use!==true)throw new Error('RELEASE_DATABASE_SCHEMA_USAGE_REJECTED');
 if(schemaPermissions[0].can_create!==ownerMode)throw new Error(ownerMode?'RELEASE_DATABASE_OWNER_SCHEMA_CREATE_REJECTED':'RELEASE_DATABASE_RUNTIME_SCHEMA_CREATE_REJECTED');
 const tables=await db.$queryRaw`SELECT table_name AS name FROM information_schema.tables WHERE table_schema=current_schema()`;
 const found=new Set(tables.map(t=>t.name));
 const dmmf=await getDMMF({datamodel:await readFile('prisma/schema.prisma','utf8')});
 const models=dmmf.datamodel.models;
 for(const model of models)if(!found.has(model.dbName??model.name))throw new Error('RELEASE_DATABASE_TABLE_MISSING');
 if([...found].some(n=>n!=='_prisma_migrations'&&!models.some(m=>(m.dbName??m.name)===n)))throw new Error('RELEASE_DATABASE_UNEXPECTED_TABLE');
 const columns=await db.$queryRaw`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema()`;
 for(const model of models)for(const field of model.fields.filter(f=>f.kind!=='object')){
  if(!columns.some(c=>c.table_name===(model.dbName??model.name)&&c.column_name===(field.dbName??field.name)))throw new Error('RELEASE_DATABASE_COLUMN_MISSING');
 }
 const migrations=await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name`;
 if(migrations.some(m=>!m.finished_at&&!m.rolled_back_at))throw new Error('RELEASE_DATABASE_MIGRATION_INCOMPLETE');
 const expected=(await readdir('prisma/migrations',{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>e.name).sort();
 const applied=migrations.filter(m=>m.finished_at&&!m.rolled_back_at);
 for(let i=0;i<expected.length;i++){
  const name=expected[i],row=applied[i];
  const checksum=createHash('sha256').update(await readFile(`prisma/migrations/${name}/migration.sql`)).digest('hex');
  if(!row||row.migration_name!==name||row.checksum!==checksum)throw new Error('RELEASE_DATABASE_MIGRATION_HISTORY_REJECTED');
 }
 if(applied.length!==expected.length)throw new Error('RELEASE_DATABASE_MIGRATION_HISTORY_REJECTED');
 const tablePermissions=await db.$queryRaw`SELECT table_name AS name,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'SELECT') AS can_select,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'INSERT') AS can_insert,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'UPDATE') AS can_update,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'DELETE') AS can_delete FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' AND table_name<>'_prisma_migrations'`;
 if(tablePermissions.length!==models.length||tablePermissions.some(p=>!p.can_select||!p.can_insert||!p.can_update||!p.can_delete))throw new Error(ownerMode?'RELEASE_DATABASE_OWNER_TABLE_PERMISSIONS_REJECTED':'RELEASE_DATABASE_RUNTIME_PERMISSIONS_REJECTED');
 const ledgerPermissions=await db.$queryRaw`SELECT has_table_privilege(current_user,format('%I.%I',current_schema(),'_prisma_migrations'),'SELECT') AS can_select,has_table_privilege(current_user,format('%I.%I',current_schema(),'_prisma_migrations'),'INSERT') AS can_insert,has_table_privilege(current_user,format('%I.%I',current_schema(),'_prisma_migrations'),'UPDATE') AS can_update,has_table_privilege(current_user,format('%I.%I',current_schema(),'_prisma_migrations'),'DELETE') AS can_delete`;
 if(ledgerPermissions.length!==1||!ledgerPermissions[0].can_select||(ownerMode?(!ledgerPermissions[0].can_insert||!ledgerPermissions[0].can_update||!ledgerPermissions[0].can_delete):(ledgerPermissions[0].can_insert||ledgerPermissions[0].can_update||ledgerPermissions[0].can_delete)))throw new Error(ownerMode?'RELEASE_DATABASE_OWNER_LEDGER_PERMISSIONS_REJECTED':'RELEASE_DATABASE_LEDGER_PERMISSIONS_REJECTED');
 console.log(JSON.stringify({database:identity[0].name,role:identity[0].role,account:ownerMode?'migration-owner':'runtime',checkedTables:models.length,migrations:expected.length,status:'ok'}));
}catch(error){console.error(error instanceof Error&&/^RELEASE_[A-Z_]+$/.test(error.message)?error.message:'RELEASE_DATABASE_SCHEMA_PREFLIGHT_FAILED');process.exitCode=1;}finally{await db.$disconnect();}
