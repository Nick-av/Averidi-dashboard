import {spawnSync} from 'node:child_process';

const unit=process.env.DASHBOARD_BACKUP_WORKER_UNIT??'';
if(!/^[A-Za-z0-9_.@:-]{1,128}\.service$/.test(unit)){
 console.error('BACKUP_WORKER_UNIT_INVALID');process.exitCode=1;
}else{
 const systemctl=args=>spawnSync('systemctl',args,{stdio:'ignore'});
 const active=systemctl(['is-active','--quiet',unit]);
 if(active.error||![0,3].includes(active.status??-1)){
  console.error('BACKUP_WORKER_STATUS_UNAVAILABLE');process.exitCode=1;
 }else{
  const wasActive=active.status===0;
  let stopped=false;
  try{
   if(wasActive){
    stopped=true;
    const result=systemctl(['stop',unit]);
    if(result.error||result.status!==0)throw Error('BACKUP_WORKER_STOP_FAILED');
   }
   const result=spawnSync('npm',['run','backup:run'],{stdio:'inherit',env:{...process.env,DASHBOARD_WORKER_ENABLED:'false'}});
   if(result.error||result.status!==0)throw Error('BACKUP_RUN_FAILED');
  }catch(error){
   console.error(error instanceof Error&&/^[A-Z_]+$/.test(error.message)?error.message:'BACKUP_SCHEDULE_FAILED');
   process.exitCode=1;
  }finally{
   if(stopped){
    const result=systemctl(['start',unit]);
    if(result.error||result.status!==0){console.error('BACKUP_WORKER_RESTART_FAILED');process.exitCode=1;}
   }
  }
 }
}
