import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const server=createServer();
const port=await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));});
await new Promise(resolve=>server.close(resolve));
const started=performance.now();
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{
 cwd:process.cwd(),
 env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',DASHBOARD_WORKER_ENABLED:'false'},
 stdio:['ignore','pipe','pipe']
});
let output='';
child.stdout.on('data',chunk=>{output+=chunk;});
child.stderr.on('data',chunk=>{output+=chunk;});
let ready=false;
try{
 for(let attempt=0;attempt<225;attempt++){
  if(child.exitCode!==null)throw Error('PERFORMANCE_STARTUP_PROCESS_EXITED:'+child.exitCode+'\\n'+output);
  try{
   const response=await fetch('http://127.0.0.1:'+port+'/dashboard/app/api/health',{signal:AbortSignal.timeout(1500)});
   if(response.ok){ready=true;break;}
  }catch{}
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 if(!ready)throw Error('PERFORMANCE_STARTUP_TIMEOUT\\n'+output);
 const startupMs=Math.round(performance.now()-started);
 if(startupMs>45000)throw Error('PERFORMANCE_STARTUP_BUDGET_EXCEEDED:'+startupMs);
 const report={version:1,measuredAt:new Date().toISOString(),node:process.version,startupMs,healthPath:'/dashboard/app/api/health',status:'READY'};
 const folder=process.env.DASHBOARD_PERFORMANCE_REPORT_DIR||path.join(process.cwd(),'.local','performance','reports');
 await mkdir(folder,{recursive:true,mode:0o700});
 await writeFile(path.join(folder,'application-startup.json'),JSON.stringify(report,null,2)+'\\n',{mode:0o600});
 console.log('PERFORMANCE_STARTUP '+JSON.stringify(report));
}catch(error){
 console.error(error instanceof Error?error.message:String(error));
 process.exitCode=1;
}finally{
 child.kill('SIGTERM');
 await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,5000))]);
 if(child.exitCode===null)child.kill('SIGKILL');
}
