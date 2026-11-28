import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {prepareDashboardFile} from '../src/engines/ingestion/ingest';
import {computeAutoDashboard} from '../src/engines/auto/auto-dashboards';

async function loadFixture(name:string){
 const bytes=await readFile(new URL(`./fixtures/messy/${name}`,import.meta.url));
 return prepareDashboardFile({bytes,fileName:name});
}
function metric(result:ReturnType<typeof computeAutoDashboard>,key:string){
 return result.metrics.find(item=>item.key===key)?.value;
}
function close(actual:number|undefined,expected:number){
 assert.ok(actual!==undefined&&Math.abs(actual-expected)<1e-10,`${actual} is not ${expected}`);
}

test('messy finance CSV keeps revenue, profit, currencies, totals and ambiguous dates distinct',async()=>{
 const data=await loadFixture('finance-mixed-currency.csv');
 const result=computeAutoDashboard({
  category:'FINANCE',columns:data.columns,rows:data.rows,rawRows:data.rawRows,query:{currency:'USD'},
 });

 close(metric(result,'REVENUE'),2000);
 close(metric(result,'PROFIT'),450);
 close(metric(result,'EXPENSES'),150);
 close(metric(result,'MARGIN'),0.225);
 assert.equal(result.totalRowsExcluded,2);
 assert.equal(result.dateOrder?.status,'ASSUMED');
 assert.deepEqual(result.currencyTotals.map(item=>item.code).sort(),['EUR','USD']);
 close(result.currencyTotals.find(item=>item.code==='EUR')?.metrics.find(item=>item.key==='REVENUE')?.value,1000);
 close(result.currencyTotals.find(item=>item.code==='EUR')?.metrics.find(item=>item.key==='PROFIT')?.value,190);
 assert.ok(result.notes.some(note=>/Planned Revenue Budget/.test(note)));
});

test('messy operations CSV calculates a volume-weighted rate from parsed percent cells',async()=>{
 const data=await loadFixture('operations-percent-rates.csv');
 assert.deepEqual(data.rows.slice(0,3).map(row=>row['Defect rate (%)']),[0.01,0.5,0.02]);
 const result=computeAutoDashboard({category:'OPERATIONS',columns:data.columns,rows:data.rows,rawRows:data.rawRows});
 const expected=17/1110;

 close(metric(result,'VOLUME'),1110);
 close(metric(result,'DEFECT_RATE_COLUMN'),expected);
 close(metric(result,'DEFECT_RATE'),expected);
 assert.equal(result.totalRowsExcluded,1);
 assert.ok(result.metrics.find(item=>item.key==='DEFECT_RATE_COLUMN')?.source.includes('weighted by the "Order Quantity" column'));
 assert.ok(!result.notes.some(note=>/read as fractions/.test(note)));
 assert.ok(result.notes.some(note=>/Planned Volume/.test(note)));
});

test('messy marketing CSV uses actual spend and revenue, not budgets or net income',async()=>{
 const data=await loadFixture('marketing-actuals-vs-plan.csv');
 const result=computeAutoDashboard({category:'MARKETING',columns:data.columns,rows:data.rows,rawRows:data.rawRows});

 close(metric(result,'SPEND'),200);
 close(metric(result,'REVENUE'),800);
 close(metric(result,'CTR'),1000/55000);
 close(metric(result,'CONVERSION_RATE'),0.05);
 close(metric(result,'ROAS'),4);
 assert.equal(result.totalRowsExcluded,1);
 assert.match(result.metrics.find(item=>item.key==='REVENUE')!.source,/Revenue/);
 assert.ok(!result.metrics.find(item=>item.key==='REVENUE')!.source.includes('Net Income'));
 assert.ok(result.notes.some(note=>/Budgeted Spend/.test(note)));
});
