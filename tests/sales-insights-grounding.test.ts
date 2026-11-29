import {test} from 'node:test';
import assert from 'node:assert/strict';
import {salesInsights} from '../src/components/sales/sales-model';
import type {SalesDashboardData} from '../src/components/sales/contracts';

function fixture(patch:Record<string,unknown>={}):SalesDashboardData{
 const revenue={key:'REVENUE',status:'READY',value:126.9,reason:null,definition:{label:'Revenue',format:'CURRENCY'},lineage:{fields:['Net Sales'],rowCount:12,currency:'USD'}};
 return {
  analysis:{
   outcomes:[revenue],
   comparison:{REVENUE:{current:126.9,previous:100,absolute:26.9,percentage:0.269}},
   comparisonPeriods:{current:{start:'2026-02-01',end:'2026-02-28'},previous:{start:'2026-01-04',end:'2026-01-31'}},
  },
  widgets:[{id:'sales-region-map',metricKey:'REVENUE',dimensionField:'Region',series:[
   {label:'Central',missing:false,value:269,rowCount:10},
   {label:'East',missing:false,value:731,rowCount:20},
   {label:'(Missing)',missing:true,value:100,rowCount:4},
  ]}],
  ...patch,
 } as unknown as SalesDashboardData;
}

test('Sales findings expose exact comparison values, periods, metric and source fields',()=>{
 const [finding]=salesInsights(fixture());
 assert.ok(finding);
 assert.match(finding.title,/Revenue increased by/);
 assert.match(finding.detail,/2026-02-01 to 2026-02-28/);
 assert.match(finding.detail,/2026-01-04 to 2026-01-31/);
 assert.match(finding.detail,/Current period/);
 assert.match(finding.detail,/Previous period/);
 assert.match(finding.detail,/Metric: Revenue/);
 assert.match(finding.detail,/Source fields: Net Sales/);
});

test('group-share findings show numerator, denominator and exclude unassigned records from the stated population',()=>{
 const findings=salesInsights(fixture());
 const regional=findings.find(item=>item.icon===1);
 assert.ok(regional);
 assert.match(regional.title,/Central accounts for 26\.9%/);
 assert.match(regional.title,/records with a Region/);
 assert.match(regional.detail,/1,000/);
 assert.match(regional.detail,/30 records with a Region/);
 assert.doesNotMatch(regional.detail,/÷|=/);
 assert.doesNotMatch(regional.detail,/1,100/);
 assert.match(regional.detail,/Grouping field: Region/);
});

test('unavailable metrics do not generate claims and zero-baseline comparisons do not invent percentage changes',()=>{
 const unavailable=fixture({analysis:{
  outcomes:[{key:'REVENUE',status:'UNAVAILABLE',value:null,reason:'Missing revenue',definition:{label:'Revenue'},lineage:{fields:[],rowCount:0}}],
  comparison:{REVENUE:{current:null,previous:0,absolute:null,percentage:null}},
  comparisonPeriods:{current:{start:'2026-02-01',end:'2026-02-28'},previous:{start:'2026-01-04',end:'2026-01-31'}},
 }});
 const noRevenue=salesInsights(unavailable);
 assert.equal(noRevenue.some(item=>item.icon===0),false);
 const zeroBaseline=fixture({analysis:{
  outcomes:[{key:'REVENUE',status:'READY',value:20,reason:null,definition:{label:'Revenue',format:'CURRENCY'},lineage:{fields:['Net Sales'],rowCount:2,currency:'USD'}}],
  comparison:{REVENUE:{current:20,previous:0,absolute:20,percentage:null}},
  comparisonPeriods:{current:{start:'2026-02-01',end:'2026-02-28'},previous:{start:'2026-01-04',end:'2026-01-31'}},
 }});
 const finding=salesInsights(zeroBaseline).find(item=>item.icon===0);
 assert.ok(finding);
 assert.match(finding.detail,/percentage change is not shown because the previous value was zero/);
});
