import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {dashboardDb as db} from '../src/server/db';
after(()=>db.$disconnect());
test('runtime role can use Dashboard data without DDL, ownership or migration-ledger writes',async()=>{
 const roles=await db.$queryRaw<Array<Record<string,boolean>>>`SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user`;
 assert.equal(Object.values(roles[0]).some(Boolean),false);
 const permissions=await db.$queryRaw<Array<{create:boolean,read:boolean,write:boolean}>>`SELECT has_schema_privilege(current_user,current_schema(),'CREATE') AS create,has_table_privilege(current_user,'"_prisma_migrations"','SELECT') AS read,has_table_privilege(current_user,'"_prisma_migrations"','UPDATE') AS write`;
 assert.deepEqual(permissions[0],{create:false,read:true,write:false});
 const owners=await db.$queryRaw<Array<{tablename:string}>>`SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND pg_has_role(current_user,tableowner,'MEMBER')`;
 assert.equal(owners.length,0);
 const tables=await db.$queryRaw<Array<{name:string,can_select:boolean,can_insert:boolean,can_update:boolean,can_delete:boolean}>>`SELECT table_name AS name,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'SELECT') AS can_select,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'INSERT') AS can_insert,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'UPDATE') AS can_update,has_table_privilege(current_user,format('%I.%I',current_schema(),table_name),'DELETE') AS can_delete FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' AND table_name<>'_prisma_migrations'`;
 assert.ok(tables.length>0);
 const isPostgresPermissionDenied=(e:any)=>e.code==='42501'||e.meta?.code==='42501'||/permission denied for (?:schema public|table _prisma_migrations)/i.test(e.message??'');
 assert.equal(tables.every(t=>t.can_select&&t.can_insert&&t.can_update&&t.can_delete),true);
 await assert.rejects(db.$transaction(async tx=>{await tx.$executeRawUnsafe('CREATE TABLE "DashboardRuntimeDenied" (id text)');throw Error('DDL_WAS_ALLOWED');}),isPostgresPermissionDenied);
 await assert.rejects(db.$executeRawUnsafe('UPDATE "_prisma_migrations" SET checksum=checksum WHERE false'),isPostgresPermissionDenied);
});
