import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('automatic dashboards explain missing metrics, invalid values and temporary processing failures with recovery routes',()=>{
 const dashboard=read('../src/components/auto/AutoDashboard.tsx');
 assert.match(dashboard,/>Metrics not shown</);
 assert.match(dashboard,/<strong>Data needed:<\/strong>/);
 assert.match(dashboard,/<strong>Why it matters:<\/strong>/);
 assert.match(dashboard,/<strong>What would you like to do\?<\/strong>/);
 assert.match(dashboard,/Review data and field meanings in Studio/);
 assert.match(dashboard,/invalidValuesExcluded/);
 assert.match(dashboard,/DATASET_UNAVAILABLE/);
 assert.match(dashboard,/View processing status/);
});

test('Sales unavailable metrics identify the blocker type and show a correction route',()=>{
 const insights=read('../src/components/sales/SalesInsights.tsx');
 for(const label of ['Missing data','More than one possible column','Business details need confirmation','Source data needs correction','No matching records','Calculation not supported by the available data'])assert.ok(insights.includes(label),label);
 assert.match(insights,/salesRecoveryTarget\[availability\.action\]/);
 assert.match(insights,/remains unavailable rather than being estimated/);
});

test('custom metric inputs explain unavailable states and link to the relevant correction areas',()=>{
 const page=read('../src/app/workspaces/[workspaceId]/metrics/page.tsx');
 assert.match(page,/Confirm the required field meanings and business rules/);
 assert.match(page,/Review the required source fields and correct invalid or incomplete data/);
 assert.match(page,/Confirm field meanings/);
 assert.match(page,/Clean dataset with Averidi/);
});


test('unavailable metrics offer guided data cleaning, business-rule confirmation, or leaving the metric unavailable',()=>{
 const dashboard=read('../src/components/auto/AutoDashboard.tsx');
 assert.match(dashboard,/Clean this dataset/);
 assert.match(dashboard,/engine-backed transformation workflow/);
 assert.match(dashboard,/Confirm field meanings/);
 assert.match(dashboard,/Continue without this metric/);
 assert.match(dashboard,/href="#dashboard-results"/);
 const dataPage=read('../src/app/workspaces/[workspaceId]/data/page.tsx');
 assert.match(dataPage,/<section id="clean-dataset">/);
 assert.match(dataPage,/Create cleaned version/);
 const sales=read('../src/components/sales/SalesInsights.tsx');
 assert.match(sales,/Clean source data with Averidi/);
 assert.match(sales,/Clean this dataset with Averidi/);
 assert.match(sales,/Confirm field meanings or business details/);
 assert.match(sales,/preserves the original/);
 const metrics=read('../src/app/workspaces/[workspaceId]/metrics/page.tsx');
 assert.match(metrics,/Clean dataset with Averidi/);
});

test('Sales insights state the verified metric, comparison periods and denominator behind every finding',()=>{
 const model=read('../src/components/sales/sales-model.ts');
 assert.match(model,/Current period/);
 assert.match(model,/Previous period/);
 assert.match(model,/Source fields/);
 assert.match(model,/accounts for/);
 assert.match(model,/top\.value!\/denominator/);
 assert.match(model,/records with a/);
 assert.match(model,/metric\.status!=='READY'/);
 assert.match(model,/point\.missing/);
 assert.match(model,/comparison\.current===revenue\.value/);
 const dashboard=read('../src/components/auto/AutoDashboard.tsx');
 assert.match(dashboard,/formatAuto\(m\.previous,m\.format,currency,true\)/);
 assert.match(dashboard,/result\.comparison\.start/);
 assert.match(dashboard,/result\.selectedRange\.start/);
});
