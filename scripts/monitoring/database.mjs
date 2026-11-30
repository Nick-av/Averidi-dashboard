import * as dbModule from '../../src/server/db.ts';
import {monitoringConfig} from './policy.mjs';
const {dashboardDb:db}=dbModule.default??dbModule;
const config=monitoringConfig(process.env),signal=process.argv[2];
try{
 const count=await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`;
  const [clock]=await tx.$queryRaw`SELECT now() AT TIME ZONE 'UTC' AS now`;
  const now=clock.now,since=new Date(now.getTime()-config.windowSeconds*1000);
  if(signal==='failedJobs')return tx.dashboardJob.count({where:{status:'FAILED',finishedAt:{gte:since,lte:now}}});
  if(signal==='uploadFailures'){const [jobs,requests]=await Promise.all([tx.dashboardJob.count({where:{kind:{in:['DATASET_PROFILE','DATASET_INGEST']},status:'FAILED',finishedAt:{gte:since,lte:now}}}),tx.dashboardObservationBucket.aggregate({where:{kind:'REQUEST',name:'/api/workspaces/[workspaceId]/datasets/[datasetId]/versions',outcome:{in:['4xx','5xx']},window:{gte:since,lte:now}},_sum:{count:true}})]);return jobs+(requests._sum.count??0);}
  if(signal==='calculationFailures')return tx.dashboardJob.count({where:{kind:{in:['DATASET_ANALYZE','METRICS_CALCULATE']},status:'FAILED',finishedAt:{gte:since,lte:now}}});
  if(signal==='authenticationFailures'){const value=await tx.dashboardObservationBucket.aggregate({where:{kind:'REQUEST',name:{in:['/api/auth/callback','/api/auth/me','/api/auth/refresh','/api/auth/session','/api/auth/logout','/api/auth/logout-all']},outcome:{in:['4xx','5xx']},window:{gte:since,lte:now}},_sum:{count:true}});return value._sum.count??0;}
  if(signal==='paymentFailures')return tx.dashboardBillingEvent.count({where:{type:{in:['invoice.payment_failed','checkout.session.async_payment_failed']},createdAt:{gte:since,lte:now}}});
  if(signal==='queueDelay')return tx.dashboardJob.count({where:{status:'QUEUED',availableAt:{lte:new Date(now.getTime()-config.queueSeconds*1000)}}});
  if(signal==='expiredLeases')return tx.dashboardJob.count({where:{status:'RUNNING',leaseExpiresAt:{lt:now}}});
  if(signal==='operationalErrors')return tx.dashboardOperationalEvent.count({where:{severity:{in:['ERROR','CRITICAL']},createdAt:{gte:since,lte:now}}});
  if(signal==='refreshFailures')return tx.dashboardSourceIncident.count({where:{kind:'REFRESH_FAILURE',status:{in:['OPEN','ACKNOWLEDGED']}}});
  if(signal==='metricFailures')return tx.dashboardSourceIncident.count({where:{kind:'METRIC_FAILURE',status:{in:['OPEN','ACKNOWLEDGED']}}});
  if(signal==='requestErrors'){const value=await tx.dashboardObservationBucket.aggregate({where:{kind:'REQUEST',outcome:'5xx',window:{gte:since,lte:now}},_sum:{count:true}});return value._sum.count??0;}
  if(signal==='requestLatency')return tx.dashboardObservationBucket.count({where:{kind:'REQUEST',window:{gte:since,lte:now},maxMs:{gt:config.requestMaxMs}}});
  if(signal==='jobLatency')return tx.dashboardObservationBucket.count({where:{kind:'JOB',window:{gte:since,lte:now},maxMs:{gt:config.jobMaxMs}}});
  throw Error('MONITOR_SIGNAL_INVALID');
 },{timeout:7000,maxWait:2000});
 const limit=['queueDelay','requestLatency','jobLatency'].includes(signal)?1:config[signal];if(!Number.isInteger(limit)||count>=limit)process.exitCode=1;
}catch{process.exitCode=1;}finally{await db.$disconnect();}
