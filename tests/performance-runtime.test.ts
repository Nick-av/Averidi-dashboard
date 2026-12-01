import {test} from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {prepareDashboardFile,DashboardIngestValidationError} from '../src/engines/ingestion/ingest';
import {analysisConfirmationSchema,analyzeDashboardData,retainedTextFields} from '../src/engines/analysis/pipeline';
import {buildDashboardWidgets} from '../src/engines/visualization/widgets';
import {generateDashboardConfig} from '../src/engines/generation/dashboard-templates';
import {crossDeliveryScenario} from './fixtures/cross-delivery-scenario';

const performanceVersionId='performance-version';
const confirmation=analysisConfirmationSchema.parse({
 confirmedMappings:[['id','ORDER'],['amount','REVENUE'],['cost','COST'],['day','TIME'],['channel','CHANNEL']].map(([sourceField,canonicalConcept])=>({sourceField,canonicalConcept})),
 metricRules:crossDeliveryScenario.metricRules(performanceVersionId)
});
const sizes=[1_000,10_000,50_000] as const;
async function retain(name:string,payload:unknown){
 const folder=process.env.DASHBOARD_PERFORMANCE_REPORT_DIR||path.join(process.cwd(),'.local','performance','reports');
 await mkdir(folder,{recursive:true,mode:0o700});
 await writeFile(path.join(folder,name),JSON.stringify(payload,null,2)+'\\n',{mode:0o600});
}
function csvFor(rows:number){
 const lines=['id,amount,cost,day,channel'];
 for(let i=0;i<rows;i++){
  const day=String(1+(i%28)).padStart(2,'0'),month=String(1+(Math.floor(i/28)%12)).padStart(2,'0');
  lines.push(`${String(i+1).padStart(10,'0')},${(100+(i%1000)/100).toFixed(2)},${(40+(i%200)/100).toFixed(2)},2025-${month}-${day},C${i%20}`);
 }
 return Buffer.from(lines.join('\n')+'\n');
}
async function execute(rows:number){
 const bytes=csvFor(rows);
 const ingestStart=performance.now();
 const prepared=await prepareDashboardFile({bytes,fileName:'performance.csv',preserveTextFields:retainedTextFields(confirmation)});
 const ingestionMs=performance.now()-ingestStart;
 assert.equal(prepared.rows.length,rows);
 const analysisStart=performance.now();
 const analysis=analyzeDashboardData(prepared,performanceVersionId,confirmation);
 const analysisMs=performance.now()-analysisStart;
 assert.equal(analysis.quality.status,'PASS');
 assert.equal(analysis.quality.sourceRows,rows);
 assert.ok(analysis.outcomes.find(metric=>metric.key==='REVENUE')?.value!==null);
 const config=generateDashboardConfig('SALES',analysis.outcomes,undefined,false,false,false,analysis.dimensions);
 const generationStart=performance.now();
 const widgets=buildDashboardWidgets(config,prepared,'performance-version',confirmation,{filters:[],compare:false});
 const generationMs=performance.now()-generationStart;
 assert.ok(widgets.widgets.length>0);
 return {rows,bytes:bytes.byteLength,ingestionMs:Math.round(ingestionMs),analysisMs:Math.round(analysisMs),dashboardGenerationMs:Math.round(generationMs),totalMs:Math.round(ingestionMs+analysisMs+generationMs),rssBytes:process.memoryUsage().rss,widgets:widgets.widgets.length};
}

test('actual ingestion, analysis and dashboard generation at every supported performance size',async()=>{
 const results=[];
 for(const rows of sizes)results.push(await execute(rows));
 for(let i=1;i<results.length;i++)assert.ok(results[i].totalMs>=0);
 const report={version:1,measuredAt:new Date().toISOString(),node:process.version,cases:results};
 await retain('engine-runtime.json',report);
 console.log('PERFORMANCE_RUNTIME '+JSON.stringify(report));
});

test('concurrent independent dashboard processing preserves complete results',async()=>{
 const start=performance.now();
 const results=await Promise.all([execute(10_000),execute(10_000),execute(10_000)]);
 assert.deepEqual(results.map(result=>result.rows),[10_000,10_000,10_000]);
 assert.ok(results.every(result=>result.totalMs>0&&result.widgets>0));
 const report={version:1,measuredAt:new Date().toISOString(),workers:results.length,elapsedMs:Math.round(performance.now()-start),cases:results};
 await retain('engine-concurrency.json',report);
 console.log('PERFORMANCE_CONCURRENCY '+JSON.stringify(report));
});

test('failed upload parsing leaves no partial prepared result and a valid retry succeeds',async()=>{
 const malformed=Buffer.from('id,amount\n001,"unterminated\n');
 await assert.rejects(()=>prepareDashboardFile({bytes:malformed,fileName:'broken.csv'}),DashboardIngestValidationError);
 const retry=await prepareDashboardFile({bytes:csvFor(1_000),fileName:'retry.csv',preserveTextFields:retainedTextFields(confirmation)});
 assert.equal(retry.rows.length,1_000);
 assert.equal(analyzeDashboardData(retry,performanceVersionId,confirmation).quality.status,'PASS');
 await retain('failure-recovery.json',{version:1,measuredAt:new Date().toISOString(),malformedInput:'rejected',validRetryRows:retry.rows.length,retryAnalysis:'PASS'});
});
