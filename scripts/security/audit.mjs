import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
export function summarizeAudit(input){
 if(!input||typeof input!=='object'||input.error||!input.metadata?.vulnerabilities||!input.vulnerabilities||typeof input.vulnerabilities!=='object'||Array.isArray(input.vulnerabilities))throw Error('DEPENDENCY_AUDIT_INVALID');
 const findings=Object.entries(input.vulnerabilities).map(([name,v])=>{
  if(!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(name)||!v||!['info','low','moderate','high','critical'].includes(v.severity)||typeof v.range!=='string'||!Array.isArray(v.via)||!Array.isArray(v.nodes))throw Error('DEPENDENCY_AUDIT_INVALID');
  const fix=v.fixAvailable&&typeof v.fixAvailable==='object'?{name:typeof v.fixAvailable.name==='string'?v.fixAvailable.name:null,version:typeof v.fixAvailable.version==='string'?v.fixAvailable.version:null,isSemVerMajor:v.fixAvailable.isSemVerMajor===true}:Boolean(v.fixAvailable);
  return {name,severity:v.severity,direct:v.isDirect===true,range:v.range,fixAvailable:fix,advisories:v.via.map(x=>typeof x==='string'?{dependency:x}:x&&typeof x==='object'?{id:x.source,severity:x.severity,title:typeof x.title==='string'?x.title.slice(0,300):'',url:typeof x.url==='string'&&(x.url.startsWith('https://github.com/advisories/')||x.url.startsWith('https://www.npmjs.com/advisories/'))?x.url:null}:null).filter(Boolean),paths:v.nodes.filter(x=>typeof x==='string'&&/^node_modules\/[a-zA-Z0-9@_./-]+$/.test(x)).slice(0,50)};
 });
 return {version:1,product:'averidi-dashboard',checkedAt:new Date().toISOString(),status:findings.some(f=>['high','critical'].includes(f.severity))?'BLOCKED':'PASSED',blockingSeverities:['high','critical'],findings};
}
export async function runDependencyAudit(destination='.local/security/dependency-audit.json'){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 const targets=[{workspace:'application',cwd:root},{workspace:'desktop-app',cwd:path.join(root,'desktop/app')}];
 const results=[];
 for(const target of targets){
  const result=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['audit','--json','--ignore-scripts'],{cwd:target.cwd,encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024,shell:process.platform==='win32'});
  try{
   if(result.error||result.signal||result.status===null||result.status>1)throw Error('DEPENDENCY_AUDIT_UNAVAILABLE');
   results.push({workspace:target.workspace,report:summarizeAudit(JSON.parse(result.stdout))});
  }catch{
   results.push({workspace:target.workspace,report:{status:'ERROR',findings:[]}});
  }
 }
 const findings=results.flatMap(x=>x.report.findings.map(f=>({...f,workspace:x.workspace})));
 const status=results.some(x=>x.report.status==='ERROR')?'ERROR':findings.some(f=>['high','critical'].includes(f.severity))?'BLOCKED':'PASSED';
 const report={version:2,product:'averidi-dashboard',checkedAt:new Date().toISOString(),status,blockingSeverities:['high','critical'],workspaces:results.map(x=>({workspace:x.workspace,status:x.report.status,findings:x.report.findings.length})),findings};
 await mkdir(path.dirname(destination),{recursive:true});await writeFile(destination,JSON.stringify(report,null,2)+'\\n');
 console.log(JSON.stringify({status,workspaces:report.workspaces,findings:findings.length,report:destination}));return status==='PASSED'?0:1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void runDependencyAudit(process.argv[2]).then(code=>{process.exitCode=code;}).catch(()=>{console.error('DEPENDENCY_AUDIT_UNAVAILABLE');process.exitCode=1;});
