import {access,readFile} from 'node:fs/promises';
import path from 'node:path';

const requiredFiles=[
 '.next/BUILD_ID',
 '.next/required-server-files.json',
 '.next/routes-manifest.json',
 '.next/server/app-paths-manifest.json',
 '.next/server/app/api/health/ready/route.js',
];
export async function verifyNextBuildOutput(folder){
 try{
  for(const file of requiredFiles)await access(path.join(folder,file));
  const buildId=(await readFile(path.join(folder,'.next/BUILD_ID'),'utf8')).trim();
  if(!buildId||buildId.length>256||/[\\r\\n]/.test(buildId))throw Error();
  const required=JSON.parse(await readFile(path.join(folder,'.next/required-server-files.json'),'utf8'));
  const routes=JSON.parse(await readFile(path.join(folder,'.next/routes-manifest.json'),'utf8'));
  const appPaths=JSON.parse(await readFile(path.join(folder,'.next/server/app-paths-manifest.json'),'utf8'));
  if(required.config?.basePath!== '/dashboard/app'||routes.basePath!== '/dashboard/app')throw Error();
  const health=appPaths['/api/health/ready/route'];
  if(typeof health!=='string'||health.replaceAll('\\\\','/').replace(/^\\/+/, '')!=='app/api/health/ready/route.js')throw Error();
  return {buildId,basePath:'/dashboard/app',readinessRoute:true};
 }catch{throw Error('RELEASE_BUILD_OUTPUT_INCOMPLETE');}
}
