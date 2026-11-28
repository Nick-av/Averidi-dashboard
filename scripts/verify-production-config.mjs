import {validateProductionConfiguration} from './releases/host.mjs';
const root=process.argv[2];
if(!root){console.error('Usage: npm run release:config:check -- /absolute/dashboard-host');process.exit(2);}
try{
 const result=await validateProductionConfiguration(root);
 console.log(JSON.stringify({product:result.product,publicOrigin:result.runtime.publicOrigin,database:result.runtime.database,storageBackend:result.runtime.storageBackend,releaseMode:result.runtime.releaseMode,runtimeRole:result.runtimeRole,migrationRole:result.migrationRole,configuration:'valid'}));
}catch(error){console.error(error instanceof Error&&/^RELEASE_[A-Z_]+$/.test(error.message)?error.message:'RELEASE_CONFIGURATION_INVALID');process.exitCode=1;}
