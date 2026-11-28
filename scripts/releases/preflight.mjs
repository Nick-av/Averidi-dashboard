import {PrismaClient} from '@prisma/client';
const configuredUrl=process.env.DASHBOARD_DATABASE_URL;
if(!configuredUrl||process.env.DATABASE_URL)throw Error('RELEASE_DATABASE_CONFIGURATION_REJECTED');
const url=new URL(configuredUrl);
if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||!url.username||!url.password||/^(averidi|averidi_dev|sales_solutions|analyst|postgres|template0|template1)$/i.test(decodeURIComponent(url.pathname.slice(1))))throw Error('RELEASE_DATABASE_CONFIGURATION_REJECTED');
const db=new PrismaClient({datasources:{db:{url:configuredUrl}}});
try{
 const identity=await db.$queryRaw`SELECT current_database() AS name,current_user AS role,has_schema_privilege(current_user,current_schema(),'USAGE') AS can_use,has_schema_privilege(current_user,current_schema(),'CREATE') AS can_create`;
 if(identity.length!==1||identity[0].name!==decodeURIComponent(url.pathname.slice(1))||identity[0].role!==decodeURIComponent(url.username)||!identity[0].can_use||identity[0].can_create)throw Error('RELEASE_DATABASE_IDENTITY_OR_SCHEMA_REJECTED');
 const roles=await db.$queryRaw`SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user`;
 const owners=await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND pg_has_role(current_user,tableowner,'MEMBER')`;
 if(roles.length!==1||Object.values(roles[0]).some(Boolean)||owners.length)throw Error('RELEASE_ELEVATED_RUNTIME_ROLE');
}catch(error){
 const code=error instanceof Error&&/^RELEASE_[A-Z_]+$/.test(error.message)?error.message:'RELEASE_DATABASE_CONNECTION_FAILED';
 console.error(code);process.exitCode=1;
}finally{await db.$disconnect();}
