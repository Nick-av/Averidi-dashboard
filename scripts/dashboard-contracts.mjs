import {readFile,writeFile,mkdir} from 'node:fs/promises';
import * as manifestModule from '../src/contracts/manifest.ts';
const {dashboardContractArtifacts}=manifestModule.default??manifestModule;
const args=process.argv.slice(2);
const write=args.includes('--write');
if(args.length!==1||!['--write','--check'].includes(args[0]))throw Error('Use --write or --check');
const {schemas}=dashboardContractArtifacts();
const path='contracts/v1/schemas.json';
const expected=JSON.stringify(schemas,null,2)+'\\n';
if(write){
 await mkdir('contracts/v1',{recursive:true});
 await writeFile(path,expected);
}else{
 let actual;
 try{actual=await readFile(path,'utf8');}
 catch(error){if(error?.code==='ENOENT')throw Error('Missing generated contract artifact: '+path);throw error;}
 if(actual!==expected)throw Error('Contract artifact drift: '+path);
}
console.log(write?'Dashboard v1 JSON Schema artifact generated.':'Dashboard v1 JSON Schema artifact matches runtime Zod validators.');
