import test from 'node:test';
import assert from 'node:assert/strict';
import {computeAutoDashboard,parseNumber,parseDate,dayToIso,detectAutoCurrency,currencyOfText} from '../src/engines/auto/auto-dashboards';
import {orderAutoMetrics} from '../src/features/auto/dashboard-customization';

const cols=(rows:Record<string,unknown>[])=>Object.keys(rows[0]).map(name=>({name,dataType:'TEXT'}));
const value=(r:ReturnType<typeof computeAutoDashboard>,key:string)=>r.metrics.find(m=>m.key===key)?.value;

test('numbers from accounting and ad exports are parsed',()=>{
 assert.equal(parseNumber(' $ 32,370.00 '),32370);
 assert.equal(parseNumber(' $ -   '),0);
 assert.equal(parseNumber('(1,200)'),-1200);
 assert.equal(parseNumber('$ (4,533.75)'),-4533.75);
 assert.equal(parseNumber('-$5.5'),-5.5);
 assert.equal(parseNumber('Rs. 1,500'),1500);
 assert.equal(parseNumber('12%'),12);
 assert.equal(parseNumber('1.234,56',true),1234.56);
 assert.equal(parseNumber('n/a'),null);
});

test('dates in common formats are parsed',()=>{
 const iso=(v:string,dayFirst=false)=>{const d=parseDate(v,dayFirst);return d==null?null:dayToIso(d);};
 assert.equal(iso('6/1/2014'),'2014-06-01');
 assert.equal(iso('25/03/2024',true),'2024-03-25');
 assert.equal(iso('2024-03-05T10:00:00Z'),'2024-03-05');
 assert.equal(iso('Mar 5, 2024'),'2024-03-05');
 assert.equal(iso('5-Mar-2024'),'2024-03-05');
 assert.equal(iso('2/30/2024'),null);
});

test('finance: revenue, cost, profit and margin from typical column names',()=>{
 const rows=[
  {Segment:'Government',Date:'1/1/2014',Sales:' $ 1,000.00 ',COGS:' $ 600.00 ',Profit:' $ 400.00 ',Discounts:' $ -   '},
  {Segment:'Enterprise',Date:'2/1/2014',Sales:' $ 3,000.00 ',COGS:' $ 2,100.00 ',Profit:' $ 900.00 ',Discounts:' $ 50.00 '},
  {Segment:'Government',Date:'3/1/2014',Sales:' $ 1,000.00 ',COGS:' $ 1,100.00 ',Profit:' $ (100.00)',Discounts:' $ 10.00 '},
 ];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'REVENUE'),5000);
 assert.equal(value(r,'COGS'),3800);
 assert.equal(value(r,'PROFIT'),1200);
 assert.equal(value(r,'MARGIN'),0.24);
 assert.equal(value(r,'DISCOUNTS'),60);
 assert.equal(r.trend, null);
 assert.equal(r.dateOrder?.status,'ASSUMED');
 assert.equal(r.breakdown?.field,'Segment');
 assert.match(r.metrics.find(m=>m.key==='REVENUE')!.source,/"Sales" column/);
});

test('finance: profit is calculated when there is no profit column',()=>{
 const rows=[{Revenue:'100',Expenses:'30','Cost of goods sold':'20'},{Revenue:'200',Expenses:'50','Cost of goods sold':'40'}];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'PROFIT'),160);
 assert.equal(value(r,'EXPENSE_RATIO'),80/300);
});

test('marketing: derived rates and return on spend; per-unit columns are not treated as spend',()=>{
 const rows=[
  {date:'2026-03-01',channel:'Search',budget:'1000','cost_per_click':'2',impressions:'10000',clicks:'500',conversions:'50',conversion_value:'5000'},
  {date:'2026-03-02',channel:'Social',budget:'500','cost_per_click':'1',impressions:'20000',clicks:'500',conversions:'10',conversion_value:'1000'},
 ];
 const r=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows});
 assert.equal(value(r,'SPEND'),undefined); // budget is never treated as actual spend
 assert.equal(value(r,'CTR'),1000/30000);
 assert.equal(value(r,'CPC'),undefined);
 assert.equal(value(r,'CPA'),undefined);
 assert.equal(value(r,'ROAS'),undefined);
 assert.equal(r.breakdown?.field,'channel');
 assert.ok(r.missing.some(m=>m.key==='LEADS'));
});

test('operations: averages for times and rates given in percent points',()=>{
 const rows=[
  {Carrier:'A','Order quantities':'10','Lead times':'4','Shipping costs':'5','Defect rates':'2.0','Stock levels':'40',Availability:'90'},
  {Carrier:'B','Order quantities':'30','Lead times':'8','Shipping costs':'15','Defect rates':'4.0','Stock levels':'60',Availability:'80'},
 ];
 const r=computeAutoDashboard({category:'OPERATIONS',columns:cols(rows),rows});
 assert.equal(value(r,'VOLUME'),40);
 assert.equal(value(r,'LEAD_TIME'),6);
 assert.equal(value(r,'SHIPPING_COST'),20);
 assert.equal(value(r,'DEFECT_RATE_COLUMN'),0.035); // weighted by order quantity: (2*10 + 4*30) / 40
 assert.equal(value(r,'STOCK'),50);
 assert.ok(r.notes.some(n=>/No date column/.test(n)));
});

test('date range compares with the previous period of the same length, and filters apply',()=>{
 const rows=[
  {Date:'2026-01-10',Region:'North',Revenue:'100'},{Date:'2026-01-20',Region:'South',Revenue:'50'},
  {Date:'2026-02-10',Region:'North',Revenue:'150'},{Date:'2026-02-20',Region:'South',Revenue:'90'},
 ];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows,query:{start:'2026-02-01',end:'2026-02-28'}});
 assert.equal(value(r,'REVENUE'),240);
 assert.equal(r.metrics.find(m=>m.key==='REVENUE')!.previous,150);
 const north=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows,query:{filterField:'Region',filterValue:'North'}});
 assert.equal(value(north,'REVENUE'),250);
});

test('customer settings change card order and the breakdown column',()=>{
 const rows=[{Channel:'A',Campaign:'X',Spend:'10',Clicks:'5'},{Channel:'B',Campaign:'Y',Spend:'20',Clicks:'5'}];
 const r=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows,settings:{order:['CLICKS','SPEND'],breakdown:'Campaign'}});
 assert.deepEqual(r.metrics.slice(0,2).map(m=>m.key),['CLICKS','SPEND']);
 assert.equal(r.breakdown?.field,'Campaign');
});

test('unrecognised data produces a helpful note instead of empty charts',()=>{
 const rows=[{Name:'A',Colour:'red'},{Name:'B',Colour:'blue'}];
 const r=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows});
 assert.equal(r.metrics.length,0);
 assert.ok(r.notes.some(n=>/could not find/.test(n)));
});

test('currency is detected from money columns',()=>{
 assert.equal(detectAutoCurrency([{Sales:'€ 1.200'}],['Sales']),'EUR');
 assert.equal(detectAutoCurrency([{Sales:'Rs. 1,200'}],['Sales']),'PKR');
 assert.equal(detectAutoCurrency([{Sales:'1200'}],['Sales'],'GBP'),'GBP');
});

test('refunded, cancelled and pending orders are not counted, and the note says so',()=>{
 const rows=[{created_at:'2026-09-01',financial_status:'PAID',total_amount_major:'100'},{created_at:'2026-09-02',financial_status:'REFUNDED',total_amount_major:'50'},{created_at:'2026-09-03',financial_status:'PENDING',total_amount_major:'25'},{created_at:'2026-09-04',financial_status:'PARTIALLY_REFUNDED',total_amount_major:'40'}];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'REVENUE'),140);
 assert.ok(r.notes.some(n=>/2 rows marked as refunded/.test(n)));
});

const close=(a:number|undefined,b:number)=>assert.ok(a!=null&&Math.abs(a-b)<1e-9,`${a} is not ${b}`);

test('fix 1: revenue is never taken from a net income or profit column',()=>{
 const rows=[{Month:'2026-01-01','Net Income':'300',Revenue:'1000',Expenses:'500'},{Month:'2026-02-01','Net Income':'200',Revenue:'800',Expenses:'450'}];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'REVENUE'),1800);
 assert.equal(value(r,'PROFIT'),500); // Net Income is the profit column
 // With only a net income column there is no revenue at all, instead of a wrong one.
 const only=[{Month:'2026-01-01','Net Income':'300',Expenses:'100'},{Month:'2026-02-01','Net Income':'200',Expenses:'50'}];
 const o=computeAutoDashboard({category:'FINANCE',columns:cols(only),rows:only});
 assert.equal(value(o,'REVENUE'),undefined);
 for(const category of ['MARKETING','OPERATIONS'] as const){
  const m=[{Date:'2026-01-01',Spend:'10',Clicks:'5',Quantity:'4','Net profit':'99','Operating income':'77'}];
  const x=computeAutoDashboard({category,columns:cols(m),rows:m});
  assert.equal(value(x,'REVENUE'),undefined);
 }
});

test('ambiguous revenue columns do not produce guessed revenue or derived profit',()=>{
 const rows=[
  {Date:'2026-01-01',Revenue:'100',Sales:'120',Expenses:'20'},
  {Date:'2026-01-02',Revenue:'200',Sales:'240',Expenses:'30'},
 ];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'REVENUE'),undefined);
 assert.equal(value(r,'PROFIT'),undefined);
 assert.equal(value(r,'MARGIN'),undefined);
 assert.ok(r.notes.some(n=>/could not safely calculate revenue/i.test(n)&&/Revenue/.test(n)&&/Sales/.test(n)));
});

test('fix 2: total and subtotal rows are not counted twice',()=>{
 const rows=[
  {Region:'North',Product:'A',Sales:'100',COGS:'60'},{Region:'North',Product:'B',Sales:'200',COGS:'120'},{Region:'North total',Product:'',Sales:'300',COGS:'180'},
  {Region:'South',Product:'A',Sales:'50',COGS:'30'},{Region:'South',Product:'B',Sales:'150',COGS:'90'},{Region:'South total',Product:'',Sales:'200',COGS:'120'},
  {Region:'Grand Total',Product:'',Sales:'500',COGS:'300'},
 ];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(value(r,'REVENUE'),500);
 assert.equal(value(r,'COGS'),300);
 assert.equal(r.totalRowsExcluded,3);
 assert.ok(r.notes.some(n=>/3 total or subtotal rows were left out/.test(n)));
 assert.ok(!r.dimensions.some(d=>d.values.some(v=>/total/i.test(v))));
});

test('fix 2: a total row with no label, or one that simply equals the rows above, is found too',()=>{
 const unlabeled=[{Month:'2026-01-01',Channel:'A',Spend:'10',Clicks:'100'},{Month:'2026-01-02',Channel:'B',Spend:'20',Clicks:'200'},{Month:'2026-01-03',Channel:'C',Spend:'30',Clicks:'300'},{Month:'2026-01-04',Channel:'D',Spend:'40',Clicks:'400'},{Month:'',Channel:'',Spend:'100',Clicks:'1000'}];
 assert.equal(value(computeAutoDashboard({category:'MARKETING',columns:cols(unlabeled),rows:unlabeled}),'SPEND'),100);
 const summed=[{Id:'x',Revenue:'10',Expenses:'4'},{Id:'y',Revenue:'20',Expenses:'6'},{Id:'z',Revenue:'30',Expenses:'10'},{Id:'w',Revenue:'60',Expenses:'20'}];
 assert.equal(value(computeAutoDashboard({category:'FINANCE',columns:cols(summed),rows:summed}),'REVENUE'),60);
 // A real customer called "Total Solutions" is not a total.
 const real=[{Customer:'Total Solutions',Revenue:'10'},{Customer:'Acme',Revenue:'20'}];
 assert.equal(value(computeAutoDashboard({category:'FINANCE',columns:cols(real),rows:real}),'REVENUE'),30);
});

test('fix 3: a rate is weighted by volume, not averaged row by row',()=>{
 const rows=[{Carrier:'A','Order quantities':'1000','Defect rates':'1%'},{Carrier:'B','Order quantities':'10','Defect rates':'50%'}];
 const r=computeAutoDashboard({category:'OPERATIONS',columns:cols(rows),rows});
 close(value(r,'DEFECT_RATE_COLUMN'),(0.01*1000+0.5*10)/1010); // 1.49%, not the 25.5% a plain average gives
 assert.match(r.metrics.find(m=>m.key==='DEFECT_RATE_COLUMN')!.source,/weighted by the "Order quantities" column/);
 // The same weighting holds inside a breakdown group.
 const grouped=[{Carrier:'A','Order quantities':'1000','Defect rates':'1%'},{Carrier:'A','Order quantities':'10','Defect rates':'50%'},{Carrier:'B','Order quantities':'100','Defect rates':'2%'}];
 const g=computeAutoDashboard({category:'OPERATIONS',columns:cols(grouped),rows:grouped});
 close(g.table!.rows.find(x=>x.label==='A')!.values[g.table!.columns.findIndex(c=>c.key==='DEFECT_RATE_COLUMN')]!,(0.01*1000+0.5*10)/1010);
 // With no volume column the file is averaged, and the note says so.
 const flat=[{Carrier:'A','Defect rates':'1%'},{Carrier:'B','Defect rates':'3%'}];
 const f=computeAutoDashboard({category:'OPERATIONS',columns:cols(flat),rows:flat});
 close(value(f,'DEFECT_RATE_COLUMN'),0.02);
 assert.ok(f.notes.some(n=>/no volume column/.test(n)));
});

test('fix 4: percentages are read at the right scale',()=>{
 const rate=(vals:string[],header='Defect rate')=>{const rows=vals.map((v,i)=>({Carrier:'C'+i,'Order quantity':'100',[header]:v}));return value(computeAutoDashboard({category:'OPERATIONS',columns:cols(rows),rows}),'DEFECT_RATE_COLUMN');};
 close(rate(['0.5%','0.7%'])!,0.006);       // percent signs: percentage points even below 1
 close(rate(['2','4'])!,0.03);              // percentage points
 close(rate(['0.02','0.04'])!,0.03);        // fractions
 close(rate(['0.5','0.8'],'Defect rate %')!,0.0065); // the header says percent
 const ambiguous=[{Carrier:'A','Order quantity':'100','Defect rate':'0.02'},{Carrier:'B','Order quantity':'100','Defect rate':'0.04'}];
 assert.ok(computeAutoDashboard({category:'OPERATIONS',columns:cols(ambiguous),rows:ambiguous}).notes.some(n=>/read as fractions/.test(n)));
 const wrong=[{Carrier:'A','Order quantity':'100','Defect rate':'0.9'},{Carrier:'B','Order quantity':'100','Defect rate':'0.8'}];
 assert.ok(computeAutoDashboard({category:'OPERATIONS',columns:cols(wrong),rows:wrong}).notes.some(n=>/above 50%/.test(n)));
});

test('fix 5: planned budget is never mixed with actual spend',()=>{
 const rows=[{Date:'2026-03-01',Channel:'Search','Planned budget':'5000','Actual spend':'1200',Clicks:'100'},{Date:'2026-03-02',Channel:'Social','Planned budget':'4000','Actual spend':'800',Clicks:'100'}];
 const r=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows});
 assert.equal(value(r,'SPEND'),2000);
 assert.ok(r.notes.some(n=>/"Planned budget"/.test(n)&&/not mixed into the actual numbers/.test(n)));
 // Budget listed first still loses to the actual column.
 const reversed=[{Budget:'5000',Spend:'1200',Date:'2026-03-01'},{Budget:'4000',Spend:'800',Date:'2026-03-02'}];
 assert.equal(value(computeAutoDashboard({category:'MARKETING',columns:cols(reversed),rows:reversed}),'SPEND'),2000);
 // A budget-only column is never presented as actual spend.
 const only=[{Date:'2026-03-01',Budget:'1000',Clicks:'10'}];
 const o=computeAutoDashboard({category:'MARKETING',columns:cols(only),rows:only});
 assert.equal(value(o,'SPEND'),undefined);
 assert.ok(o.missing.some(m=>m.key==='SPEND'));
 // Finance and operations ignore budgets and targets too.
 const f=[{Date:'2026-01-01','Revenue target':'9000',Revenue:'1000','Budgeted expenses':'800','Actual expenses':'300'}];
 const fr=computeAutoDashboard({category:'FINANCE',columns:cols(f),rows:f});
 assert.equal(value(fr,'REVENUE'),1000);assert.equal(value(fr,'EXPENSES'),300);
});

test('fix 6: different currencies are never added together',()=>{
 const rows=[
  {Date:'2026-03-01',Channel:'A',Spend:'$100',Revenue:'$400',Clicks:'10'},{Date:'2026-03-02',Channel:'A',Spend:'$50',Revenue:'$100',Clicks:'10'},
  {Date:'2026-03-01',Channel:'B',Spend:'€70',Revenue:'€210',Clicks:'10'},
 ];
 const r=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows});
 assert.deepEqual(r.currencies.map(c=>c.code),['USD','EUR']);
 assert.equal(r.selectedCurrency,'USD');assert.equal(r.currency,'USD');
 assert.equal(value(r,'SPEND'),150);assert.equal(value(r,'REVENUE'),500);
 const usd=r.currencyTotals.find(c=>c.code==='USD')!,eur=r.currencyTotals.find(c=>c.code==='EUR')!;
 assert.equal(usd.metrics.find(m=>m.key==='SPEND')!.value,150);
 assert.equal(eur.metrics.find(m=>m.key==='SPEND')!.value,70);
 assert.equal(eur.metrics.find(m=>m.key==='ROAS'),undefined); // a ratio is not money
 const euro=computeAutoDashboard({category:'MARKETING',columns:cols(rows),rows,query:{currency:'eur'}});
 assert.equal(euro.selectedCurrency,'EUR');assert.equal(value(euro,'SPEND'),70);assert.equal(value(euro,'ROAS'),3);
 assert.ok(r.notes.some(n=>/never added together/.test(n)));
 // A currency column works too, and so does raw text when the parsed cells lost their symbols.
 const column=[{Date:'2026-03-01',Revenue:'100',Currency:'GBP'},{Date:'2026-03-02',Revenue:'200',Currency:'PKR'},{Date:'2026-03-03',Revenue:'300',Currency:'PKR'}];
 const c=computeAutoDashboard({category:'FINANCE',columns:cols(column),rows:column});
 assert.equal(c.selectedCurrency,'PKR');assert.equal(value(c,'REVENUE'),500);
 const parsed=[{Date:'2026-03-01',Revenue:100},{Date:'2026-03-02',Revenue:50}],raw=[{Date:'2026-03-01',Revenue:'£100'},{Date:'2026-03-02',Revenue:'$50'}];
 const p=computeAutoDashboard({category:'FINANCE',columns:cols(parsed),rows:parsed,rawRows:raw});
 assert.equal(p.currencies.length,2);
 // One currency only: nothing changes.
 const one=[{Date:'2026-03-01',Revenue:'$1'},{Date:'2026-03-02',Revenue:'$2'}];
 const s=computeAutoDashboard({category:'FINANCE',columns:cols(one),rows:one});
 assert.equal(s.currencies.length,0);assert.equal(s.detectedCurrency,'USD');assert.equal(value(s,'REVENUE'),3);
 assert.equal(currencyOfText('Rs. 5'),'PKR');assert.equal(currencyOfText('12'),null);
});

test('money fields with conflicting currencies in one row are excluded from currency totals',()=>{
 const rows=[
  {Date:'2026-03-01',Revenue:'$100',Expenses:'€20'},
  {Date:'2026-03-02',Revenue:'€200',Expenses:'$30'},
  {Date:'2026-03-03',Revenue:'$50',Expenses:'$5'},
  {Date:'2026-03-04',Revenue:'€80',Expenses:'€10'},
 ];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.deepEqual(r.currencies.map(c=>c.code),['EUR','USD']);
 assert.equal(value(r,'REVENUE'),80);
 assert.equal(value(r,'EXPENSES'),10);
 assert.equal(value(r,'PROFIT'),70);
 assert.deepEqual(r.currencyTotals.map(c=>[c.code,c.rows]),[['EUR',1],['USD',1]]);
 assert.ok(r.notes.some(n=>/2 rows.*more than one currency.*excluded/i.test(n)));
 const allConflicting=computeAutoDashboard({category:'FINANCE',columns:cols(rows.slice(0,2)),rows:rows.slice(0,2)});
 assert.equal(value(allConflicting,'REVENUE'),undefined);
 assert.equal(value(allConflicting,'PROFIT'),undefined);
 assert.ok(allConflicting.notes.some(n=>/No rows with a single identifiable currency remain/.test(n)));
 const unknown=[...rows.slice(0,2),{Date:'2026-03-05',Revenue:'100',Expenses:'20'}];
 const unresolved=computeAutoDashboard({category:'FINANCE',columns:cols(unknown),rows:unknown});
 assert.equal(value(unresolved,'REVENUE'),undefined);
 assert.ok(unresolved.notes.some(n=>/1 row shows no currency and was excluded/.test(n)));
 const oneCurrency=[{Date:'2026-03-06',Revenue:'$10'},{Date:'2026-03-07',Revenue:'20'}];
 const inferred=computeAutoDashboard({category:'FINANCE',columns:cols(oneCurrency),rows:oneCurrency});
 assert.equal(value(inferred,'REVENUE'),30);
 assert.ok(inferred.notes.some(n=>/counted as USD, the only identified currency/.test(n)));
});

test('fix 7: ambiguous dates like 03/04/2026 are flagged, and the customer\'s answer is used',()=>{
 const rows=[{Date:'03/04/2026',Revenue:'10'},{Date:'03/05/2026',Revenue:'20'},{Date:'03/04/2026',Revenue:'5'}];
 const r=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows});
 assert.equal(r.dateOrder?.status,'ASSUMED');
 assert.equal(r.dateOrder?.example,'03/04/2026');
 assert.ok(r.notes.some(n=>/can be read two ways/.test(n)));
 const dmy=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows,query:{dateOrder:'DMY'}});
 assert.equal(dmy.dateOrder?.status,'CHOSEN');assert.equal(dmy.dateRange?.start,'2026-04-03');assert.equal(dmy.dateRange?.end,'2026-05-03');
 const mdy=computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows,settings:{dateOrder:'MDY'}});
 assert.equal(mdy.dateRange?.start,'2026-03-04');assert.equal(mdy.dateRange?.end,'2026-03-05');
 // A query choice beats a saved one.
 assert.equal(computeAutoDashboard({category:'FINANCE',columns:cols(rows),rows,query:{dateOrder:'DMY'},settings:{dateOrder:'MDY'}}).dateRange?.start,'2026-04-03');
 // Any unambiguous date settles the whole file.
 const settled=[...rows,{Date:'25/03/2026',Revenue:'1'}];
 const s=computeAutoDashboard({category:'FINANCE',columns:cols(settled),rows:settled});
 assert.equal(s.dateOrder?.status,'CERTAIN');assert.equal(s.dateOrder?.value,'DMY');
 // Rows in date order settle it when only one reading keeps them in order.
 const march=(month:string,first:boolean)=>Array.from({length:12},(_,i)=>({Date:first?`${String(i+1).padStart(2,'0')}/${month}/2026`:`${month}/${String(i+1).padStart(2,'0')}/2026`,Revenue:'1'}));
 const monthFirst=[...march('03',false),...march('04',false)];
 const a1=computeAutoDashboard({category:'FINANCE',columns:cols(monthFirst),rows:monthFirst});
 assert.equal(a1.dateOrder?.status,'INFERRED');assert.equal(a1.dateOrder?.value,'MDY');assert.equal(a1.dateRange?.start,'2026-03-01');
 const dayFirst=[...march('03',true),...march('04',true)];
 const a2=computeAutoDashboard({category:'FINANCE',columns:cols(dayFirst),rows:dayFirst});
 assert.equal(a2.dateOrder?.status,'INFERRED');assert.equal(a2.dateOrder?.value,'DMY');assert.equal(a2.dateRange?.end,'2026-04-12');
 // Days 1 to 12 of one month read the same either way in order, so the customer is asked.
 const oneMonth=march('03',true);
 assert.equal(computeAutoDashboard({category:'FINANCE',columns:cols(oneMonth),rows:oneMonth}).dateOrder?.status,'ASSUMED');
 // Mixed files are flagged, and a day above 12 is read correctly even under the wrong order.
 const mixed=[{Date:'25/03/2026',Revenue:'1'},{Date:'03/25/2026',Revenue:'1'},{Date:'03/04/2026',Revenue:'1'}];
 const m=computeAutoDashboard({category:'FINANCE',columns:cols(mixed),rows:mixed});
 assert.equal(m.dateOrder?.status,'MIXED');assert.equal(m.dateRange?.start,'2026-03-25');assert.equal(m.dateRange?.end,'2026-04-03'); // both 25ths are March 25; 03/04 follows the majority (day first)
 // Files with ISO dates are untouched.
 const iso=[{Date:'2026-03-04',Revenue:'1'},{Date:'2026-03-05',Revenue:'1'}];
 assert.equal(computeAutoDashboard({category:'FINANCE',columns:cols(iso),rows:iso}).dateOrder,null);
});

test('saved automatic dashboard order is restored and newly available metrics are appended',()=>{
 const metrics=[{key:'REVENUE',label:'Revenue'},{key:'ORDERS',label:'Orders'},{key:'PROFIT',label:'Profit'}];
 assert.deepEqual(orderAutoMetrics(metrics,['PROFIT','REVENUE']).map(m=>m.key),['PROFIT','REVENUE','ORDERS']);
 assert.deepEqual(orderAutoMetrics(metrics,['MISSING','ORDERS']).map(m=>m.key),['ORDERS','REVENUE','PROFIT']);
});
