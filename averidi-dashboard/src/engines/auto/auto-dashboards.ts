/**
 * Averidi automatic dashboards for Marketing, Finance and Operations.
 *
 * Customers bring data from many tools and industries, so column names vary ("Spend", "Amount spent",
 * "Cost"; "Lead time", "Lead days"). This engine recognises common business columns by name and content,
 * calculates the standard metrics for each dashboard type, and reports exactly which column fed each
 * metric so the customer can see how every number was produced. Metrics whose inputs are missing are
 * left out rather than guessed.
 */

export type AutoCategory='MARKETING'|'FINANCE'|'OPERATIONS';
export type AutoFormat='CURRENCY'|'NUMBER'|'PERCENT'|'DAYS'|'HOURS'|'MULTIPLE';
export type AutoCell=string|number|boolean|null|undefined;
export type AutoRow=Record<string,AutoCell>;
export type AutoColumn={name:string;dataType:string};

type BaseMetric={kind:'base';key:string;label:string;patterns:RegExp[];/** Used only when nothing else fits, and always reported to the customer. */fallback?:RegExp[];exclude?:RegExp[];agg:'SUM'|'AVG';format:AutoFormat;better:'UP'|'DOWN';rate?:boolean;/** Metric whose values weight this average (a rate is weighted by volume, never averaged row by row). */weightBy?:string};
type RatioMetric={kind:'ratio';key:string;label:string;num:string;den:string;format:AutoFormat;better:'UP'|'DOWN';explain:string};
type DiffMetric={kind:'diff';key:string;label:string;plus:string;minus:string[];format:AutoFormat;better:'UP'|'DOWN';explain:string};
type MetricSpec=BaseMetric|RatioMetric|DiffMetric;
type CategorySpec={title:string;description:string;metrics:MetricSpec[];kpis:string[];trend:string[][];breakdown:string[];share:string[];dimensions:RegExp[]};

const PER=/\bper\b|\bcp[acmlo]\b|cost per|rate|ratio|%|percent|avg|average|mean|margin %/;
const IDS=/\b(id|code|zip|postal|postcode|phone|sku|ean|upc|isbn)\b/;
const PERIOD=/^(year|month|month number|month no|week|day|quarter|qtr|period|fiscal year|fy)$/;
/** Plans, budgets and targets are never mixed into actual figures. */
const PLANNED=/\b(planned|plan|budget|budgeted|target|targets|forecast|forecasted|projected|projection|estimated|expected|goal|quota)\b/;
/** Profit style columns (net income, earnings, margin...) are not revenue. */
const PROFITISH=/profit|net income|operating income|earnings|ebit|ebitda|margin|\bnet\b.*\bincome\b/;

export const AUTO_CATEGORIES:Record<AutoCategory,CategorySpec>={
 FINANCE:{
  title:'Finance dashboard',description:'Revenue, costs, profit and margins.',
  metrics:[
   {kind:'base',key:'REVENUE',label:'Revenue',patterns:[/^(net )?(sales|revenue|revenues|turnover)$/,/\bnet (sales|revenue)\b/,/\b(total|sales) (sales|revenue|amount)\b/,/\brevenue\b/,/\bsales\b/,/^(total |gross )?income$/],exclude:[/gross|cost|price|tax|discount|unit|qty|quantity|count|number|target|budget|forecast|plan|rep|person|channel|team|region|date|id\b/,PER,PROFITISH],agg:'SUM',format:'CURRENCY',better:'UP'},
   {kind:'base',key:'GROSS_SALES',label:'Gross sales',patterns:[/gross (sales|revenue)/],exclude:[PER],agg:'SUM',format:'CURRENCY',better:'UP'},
   {kind:'base',key:'DISCOUNTS',label:'Discounts',patterns:[/discount/],exclude:[/band|type|code|name/,PER],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'COGS',label:'Cost of sales',patterns:[/\bcogs\b/,/cost of (goods|sales|revenue)/,/product cost|direct cost/,/^cost$|^costs$|total cost/],exclude:[PER,/price/],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'EXPENSES',label:'Operating expenses',patterns:[/expense/,/\bopex\b/,/operating cost|overhead/],exclude:[PER],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'PROFIT_COLUMN',label:'Profit',patterns:[/^(gross |net |operating )?profit$/,/\bprofit\b/,/net income|earnings/],exclude:[PER,/margin/],agg:'SUM',format:'CURRENCY',better:'UP'},
   {kind:'base',key:'TAX',label:'Tax',patterns:[/^tax$|\btax amount\b|\bvat\b|\bgst\b|sales tax/],exclude:[PER],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'UNITS',label:'Units sold',patterns:[/units sold|quantity sold|\bunits\b|\bquantity\b|\bqty\b/],exclude:[PER,/price|cost/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'diff',key:'PROFIT',label:'Profit',plus:'REVENUE',minus:['COGS','EXPENSES'],format:'CURRENCY',better:'UP',explain:'Revenue minus cost of sales and operating expenses'},
   {kind:'ratio',key:'MARGIN',label:'Profit margin',num:'PROFIT',den:'REVENUE',format:'PERCENT',better:'UP',explain:'Profit divided by revenue'},
   {kind:'ratio',key:'EXPENSE_RATIO',label:'Expense ratio',num:'EXPENSES',den:'REVENUE',format:'PERCENT',better:'DOWN',explain:'Operating expenses divided by revenue'},
   {kind:'ratio',key:'DISCOUNT_RATE',label:'Discount rate',num:'DISCOUNTS',den:'GROSS_SALES',format:'PERCENT',better:'DOWN',explain:'Discounts divided by gross sales'},
  ],
  kpis:['REVENUE','COGS','PROFIT','MARGIN','EXPENSES','EXPENSE_RATIO','DISCOUNTS','UNITS'],
  trend:[['REVENUE','PROFIT'],['REVENUE','COGS'],['REVENUE','EXPENSES'],['REVENUE'],['PROFIT']],
  breakdown:['PROFIT','REVENUE','EXPENSES'],share:['REVENUE','EXPENSES','COGS'],
  dimensions:[/segment|division|department|business unit|\bunit\b|cost cent/,/categor|account|ledger|\bgl\b/,/product|item|service|line/,/country|region|market|territory|state|city|location|branch|store/,/channel|customer type/],
 },
 MARKETING:{
  title:'Marketing dashboard',description:'Spend, reach, clicks, conversions and return on spend.',
  metrics:[
   {kind:'base',key:'SPEND',label:'Spend',patterns:[/\b(ad |media |marketing )?spend\b/,/amount spent|spent/,/\bcost\b|\bcosts\b|ad cost|media cost|budget used/],exclude:[PER,/cogs|cost of goods|shipping|product|remaining|planned|budget/],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'IMPRESSIONS',label:'Impressions',patterns:[/impression/,/\breach\b|\bviews\b/],exclude:[PER,/unique|frequency/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'base',key:'CLICKS',label:'Clicks',patterns:[/click/,/link clicks|sessions|visits/],exclude:[PER,/through|ctr/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'base',key:'LEADS',label:'Leads',patterns:[/\blead/,/sign ?ups?|registrations|form fills|subscribers/],exclude:[PER,/time|score|source/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'base',key:'CONVERSIONS',label:'Conversions',patterns:[/conversion|converted/,/purchases|\borders\b|acquisitions|results|sales count|transactions/],exclude:[PER,/value|revenue|cost|amount/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'base',key:'REVENUE',label:'Revenue',patterns:[/revenue|conversion value|purchase value|sales value/,/^sales$|^value$/,/^(total |gross )?income$/],exclude:[PER,/cost|spend/,PROFITISH],agg:'SUM',format:'CURRENCY',better:'UP'},
   {kind:'ratio',key:'CTR',label:'Click-through rate',num:'CLICKS',den:'IMPRESSIONS',format:'PERCENT',better:'UP',explain:'Clicks divided by impressions'},
   {kind:'ratio',key:'CPC',label:'Cost per click',num:'SPEND',den:'CLICKS',format:'CURRENCY',better:'DOWN',explain:'Spend divided by clicks'},
   {kind:'ratio',key:'CONVERSION_RATE',label:'Conversion rate',num:'CONVERSIONS',den:'CLICKS',format:'PERCENT',better:'UP',explain:'Conversions divided by clicks'},
   {kind:'ratio',key:'CPA',label:'Cost per conversion',num:'SPEND',den:'CONVERSIONS',format:'CURRENCY',better:'DOWN',explain:'Spend divided by conversions'},
   {kind:'ratio',key:'CPL',label:'Cost per lead',num:'SPEND',den:'LEADS',format:'CURRENCY',better:'DOWN',explain:'Spend divided by leads'},
   {kind:'ratio',key:'ROAS',label:'Return on ad spend',num:'REVENUE',den:'SPEND',format:'MULTIPLE',better:'UP',explain:'Revenue divided by spend'},
  ],
  kpis:['SPEND','REVENUE','ROAS','CONVERSIONS','CPA','CLICKS','CTR','IMPRESSIONS','CONVERSION_RATE','LEADS','CPL','CPC'],
  trend:[['SPEND','REVENUE'],['SPEND','CONVERSIONS'],['CLICKS','CONVERSIONS'],['SPEND','LEADS'],['SPEND'],['CLICKS']],
  breakdown:['SPEND','CLICKS','IMPRESSIONS'],share:['CONVERSIONS','REVENUE','LEADS','CLICKS'],
  dimensions:[/channel|platform|network|publisher|medium/,/source/,/campaign/,/ad ?set|ad ?group|audience|\bad name\b|creative/,/country|region|market|device/],
 },
 OPERATIONS:{
  title:'Operations dashboard',description:'Volume, speed, cost and quality of your operations.',
  metrics:[
   {kind:'base',key:'VOLUME',label:'Units handled',patterns:[/order quantit|units shipped|units produced|production volume|products sold|items shipped/,/\borders\b|shipments|deliveries|jobs|tickets|work orders/,/\bquantity\b|\bqty\b|\bunits\b|\bvolume\b/],exclude:[PER,/cost|price|time|stock|lead|inventory|revenue/],agg:'SUM',format:'NUMBER',better:'UP'},
   {kind:'base',key:'LEAD_TIME',label:'Avg lead time',patterns:[/lead ?time|lead days/],exclude:[/cost/],agg:'AVG',format:'DAYS',better:'DOWN'},
   {kind:'base',key:'DELIVERY_TIME',label:'Avg delivery time',patterns:[/shipping time|delivery time|transit time|days to (ship|deliver)|delivery days|shipping days/],exclude:[/cost/],agg:'AVG',format:'DAYS',better:'DOWN'},
   {kind:'base',key:'CYCLE_TIME',label:'Avg cycle time',patterns:[/cycle time|processing time|handling time|turnaround|resolution time|manufacturing lead time/],exclude:[/cost/],agg:'AVG',format:'DAYS',better:'DOWN'},
   {kind:'base',key:'SHIPPING_COST',label:'Shipping cost',patterns:[/shipping cost|freight|delivery cost|logistics cost|transport(ation)? cost/],exclude:[PER],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'PRODUCTION_COST',label:'Production cost',patterns:[/manufacturing cost|production cost|operating cost|labou?r cost|^costs?$/],exclude:[PER,/shipping/],agg:'SUM',format:'CURRENCY',better:'DOWN'},
   {kind:'base',key:'DEFECT_RATE_COLUMN',label:'Defect rate',patterns:[/defect rate|error rate|return rate|scrap rate|failure rate|rejection rate/],agg:'AVG',format:'PERCENT',better:'DOWN',rate:true,weightBy:'VOLUME'},
   {kind:'base',key:'DEFECTS',label:'Defects',patterns:[/defects|errors|returns|rejects|rejected|failures/],exclude:[/rate|%|cost/],agg:'SUM',format:'NUMBER',better:'DOWN'},
   {kind:'base',key:'STOCK',label:'Avg stock level',patterns:[/stock level/,/\bstock\b|inventory|on hand/,/availability/],exclude:[/cost|value|turn/],agg:'AVG',format:'NUMBER',better:'UP'},
   {kind:'base',key:'REVENUE',label:'Revenue',patterns:[/revenue|\bsales\b/],exclude:[PER,/cost|count|number|quantity|units|products sold/,PROFITISH],agg:'SUM',format:'CURRENCY',better:'UP'},
   {kind:'ratio',key:'DEFECT_RATE',label:'Defect rate',num:'DEFECTS',den:'VOLUME',format:'PERCENT',better:'DOWN',explain:'Defects divided by units handled'},
   {kind:'ratio',key:'SHIPPING_PER_UNIT',label:'Shipping cost per unit',num:'SHIPPING_COST',den:'VOLUME',format:'CURRENCY',better:'DOWN',explain:'Shipping cost divided by units handled'},
  ],
  kpis:['VOLUME','LEAD_TIME','DELIVERY_TIME','CYCLE_TIME','SHIPPING_COST','PRODUCTION_COST','DEFECT_RATE_COLUMN','DEFECT_RATE','STOCK','REVENUE','SHIPPING_PER_UNIT'],
  trend:[['VOLUME','SHIPPING_COST'],['VOLUME','DEFECTS'],['VOLUME'],['LEAD_TIME'],['SHIPPING_COST']],
  breakdown:['VOLUME','SHIPPING_COST','PRODUCTION_COST','LEAD_TIME'],share:['VOLUME','SHIPPING_COST','PRODUCTION_COST','REVENUE'],
  dimensions:[/supplier|vendor/,/carrier|shipping mode|transport|route|courier/,/warehouse|location|plant|site|facility|depot|store|city/,/product type|categor|product|line|machine|team|department/,/status|priority|region|country/],
 },
};

// ---------- Parsing ----------

const normal=(name:string)=>name.toLowerCase().replace(/[_\-./]+/g,' ').replace(/\s+/g,' ').trim();

/** Numbers from exports: "$ 1,234.50", "(1,200)", "$ -", "12%", "1.234,50" (when the file uses comma decimals). */
export function parseNumber(value:AutoCell,commaDecimal=false):number|null{
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value==='boolean'||value==null)return null;
 let text=String(value).trim();if(!text)return null;
 if(!/\d/.test(text))return /^[^A-Za-z]*[-–][^A-Za-z]*$/.test(text)?0:null; // "$ -" means zero in accounting exports
 let negative=false;
 if(/^\(.*\)$/.test(text)){negative=true;text=text.slice(1,-1).trim();}
 text=text.replace(/^(?:[A-Za-z]{1,3}\.?|[$€£¥₹₺])\s*/,'');           // leading currency: "$", "Rs.", "USD"
 if(/^\(.*\)$/.test(text)){negative=!negative;text=text.slice(1,-1).trim();}           // "$ (4,533.75)"
 if(text.startsWith('-')){negative=!negative;text=text.slice(1).trim();}
 text=text.replace(/^(?:[A-Za-z]{1,3}\.?|[$€£¥₹₺])\s*/,'');           // "-$5"
 text=text.replace(/\s*(?:%|[A-Za-z]{1,3}|[$€£¥₹₺])$/,'').replace(/\s/g,''); // trailing "%", "USD"
 text=commaDecimal?text.replace(/\./g,'').replace(',','.'):text.replace(/,/g,'');
 if(!/^\d+(\.\d+)?$|^\.\d+$/.test(text))return null;
 const n=Number(text);return Number.isFinite(n)?(negative?-n:n):null;
}

const MONTHS:Record<string,number>={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12};
/** Returns a UTC day number (days since epoch) or null. */
export function parseDate(value:AutoCell,dayFirst:boolean):number|null{
 if(value==null||typeof value==='boolean')return null;
 const text=String(value).trim();let y:number,m:number,d:number,match;
 if((match=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text))){y=+match[1];m=+match[2];d=+match[3];}
 else if((match=/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/.exec(text))){y=+match[1];m=+match[2];d=+match[3];}
 else if((match=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(text))){const a=+match[1],b=+match[2];y=+match[3];if(y<100)y+=2000;[d,m]=dayFirst?[a,b]:[b,a];if(m>12&&d<=12)[d,m]=[m,d];}
 else if((match=/^(\d{1,2})[ -]([A-Za-z]{3,9})[-, ]+(\d{4})/.exec(text))){d=+match[1];m=MONTHS[match[2].slice(0,4).toLowerCase()]??MONTHS[match[2].slice(0,3).toLowerCase()];y=+match[3];}
 else if((match=/^([A-Za-z]{3,9})[ -]+(\d{1,2}),?[ -]+(\d{4})/.exec(text))){m=MONTHS[match[1].slice(0,3).toLowerCase()];d=+match[2];y=+match[3];}
 else if((match=/^([A-Za-z]{3,9})[-, ]+(\d{4})$/.exec(text))){m=MONTHS[match[1].slice(0,3).toLowerCase()];d=1;y=+match[2];}
 else if((match=/^(\d{4})[-/](\d{1,2})$/.exec(text))){y=+match[1];m=+match[2];d=1;}
 else return null;
 if(!m||m<1||m>12||d<1||d>31||y<1900||y>2200)return null;
 const t=Date.UTC(y,m-1,d);const check=new Date(t);if(check.getUTCMonth()!==m-1)return null;
 return Math.floor(t/86400000);
}
export const dayToIso=(day:number)=>new Date(day*86400000).toISOString().slice(0,10);

// ---------- Column recognition ----------

export type ColumnProfile={name:string;key:string;numeric:boolean;date:boolean;text:boolean;distinct:number;examples:string[];/** Most cells are written like "2.5%". */percent:boolean};
export type DateOrder='DMY'|'MDY';
export type DateOrderInfo={value:DateOrder;status:'CERTAIN'|'INFERRED'|'CHOSEN'|'ASSUMED'|'MIXED';example:string|null;ambiguous:number};

export function profileColumns(columns:readonly AutoColumn[],rows:readonly AutoRow[],chosenOrder?:DateOrder|null,rawRows?:readonly AutoRow[]){
 const sampleIndexes=rows.length>2000?rows.map((_,i)=>i).filter(i=>i%Math.ceil(rows.length/2000)===0):rows.map((_,i)=>i);
 const sample=sampleIndexes.map(i=>rows[i]);
 const original=rawRows?.length===rows.length?sampleIndexes.map(i=>rawRows[i]):sample;
 const values=(c:string)=>sample.map(r=>r[c]).filter(v=>v!=null&&String(v).trim()!=='');
 const sourceValues=(c:string)=>original.map(r=>r[c]).filter(v=>v!=null&&String(v).trim()!=='');
 // Comma decimals only when clearly used ("1.234,56" / "12,5").
 let comma=0,dot=0;for(const c of columns)for(const v of sourceValues(c.name).slice(0,200)){const t=String(v);if(/\d\.\d{3},\d{1,2}\b|^\s*-?\d+,\d{1,2}\s*%?\s*$/.test(t))comma++;else if(/\d,\d{3}\.\d{1,2}\b|^\s*-?\d+\.\d{1,2}\s*%?\s*$/.test(t))dot++;}
 const commaDecimal=comma>dot;
 // Day/month order: unambiguous values (13/02, 02/13) decide it. If every value could be read both ways we
 // look at whether the rows are in date order, and otherwise we say so instead of quietly guessing.
 let dayFirst=0,monthFirst=0,ambiguous=0,example:string|null=null;
 const slash=/^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/;
 const ambiguousColumns:string[]=[];
 for(const c of columns){let colAmbiguous=0;for(const v of values(c.name).slice(0,500)){const m=slash.exec(String(v));if(!m)continue;const a=+m[1],b=+m[2];
  if(a>12&&b<=12)dayFirst++;else if(b>12&&a<=12)monthFirst++;else if(a<=12&&b<=12&&a!==b){ambiguous++;colAmbiguous++;if(!example)example=String(v).trim().split(/\s/)[0];}}
  if(colAmbiguous)ambiguousColumns.push(c.name);}
 let order:DateOrderInfo|null=null;
 if(dayFirst+monthFirst+ambiguous>0){
  if(chosenOrder)order={value:chosenOrder,status:'CHOSEN',example,ambiguous};
  else if(dayFirst>0&&monthFirst>0)order={value:dayFirst>=monthFirst?'DMY':'MDY',status:'MIXED',example,ambiguous};
  else if(dayFirst>0)order={value:'DMY',status:'CERTAIN',example,ambiguous};
  else if(monthFirst>0)order={value:'MDY',status:'CERTAIN',example,ambiguous};
  else if(ambiguous===0)order={value:'MDY',status:'CERTAIN',example,ambiguous};
  else{
   // Rows in a file are usually in date order (oldest first or newest first). If only one reading keeps them in order, use it.
   const sorted=(column:string,first:boolean)=>{const days:number[]=[];for(const r of sample){const m=slash.exec(String(r[column]??''));if(!m)continue;const a=+m[1],b=+m[2],y=+m[3]<100?2000+ +m[3]:+m[3];const d=first?a:b,mo=first?b:a;if(mo<1||mo>12||d<1||d>31)return null;days.push(Date.UTC(y,mo-1,d));}
    if(days.length<8)return null;let up=0,down=0;for(let i=1;i<days.length;i++){if(days[i]>days[i-1])up++;else if(days[i]<days[i-1])down++;}return Math.min(up,down);};
   let inferred:DateOrder|null=null;
   for(const name of ambiguousColumns){const dmy=sorted(name,true),mdy=sorted(name,false);if(dmy==null||mdy==null)continue;if(dmy===0&&mdy>=1)inferred='DMY';else if(mdy===0&&dmy>=1)inferred='MDY';}
   order=inferred?{value:inferred,status:'INFERRED',example,ambiguous}:{value:'MDY',status:'ASSUMED',example,ambiguous};
  }
 }
 const isDayFirst=order?.value==='DMY';
 const profiles:ColumnProfile[]=columns.map(c=>{
  const vs=values(c.name),key=normal(c.name);const n=Math.max(vs.length,1);
  const dateHits=vs.filter(v=>parseDate(v,isDayFirst)!=null).length;
  const date=c.dataType==='DATE'||(vs.length>0&&dateHits/n>=0.8&&!/^\d+(\.\d+)?$/.test(String(vs[0]).trim()));
  const numHits=vs.filter(v=>parseNumber(v,commaDecimal)!=null).length;
  const numeric=!date&&(c.dataType==='NUMBER'||(vs.length>0&&numHits/n>=0.8))&&!IDS.test(key)&&!PERIOD.test(key);
  const distinct=new Set(vs.map(v=>String(v).trim().toLowerCase())).size;
  const source=sourceValues(c.name);
  const percent=source.length>0&&source.filter(v=>typeof v==='string'&&/%\s*$/.test(v.trim())).length/source.length>=0.5;
  return {name:c.name,key,numeric,date,text:!numeric&&!date,distinct,examples:[...new Set(vs.slice(0,50).map(v=>String(v).trim()))].slice(0,5),percent};
 });
 return {profiles,commaDecimal,dayFirst:isDayFirst,dateOrder:order};
}

export type Recognition={metrics:Record<string,string>;dateField:string|null;dimensions:string[];/** Metrics filled from a last-resort column, with the reason. */fallbacks:Record<string,string>;/** Metrics with multiple equally-ranked matching columns. */ambiguities:Record<string,string[]>;/** Metric key to the metric key whose values weight its average. */weights:Record<string,string>;/** Plan, budget or target columns that were kept out of the actual numbers. */ignoredPlanned:string[]};

/** Match base metrics by pattern priority, leaving equally ranked matches unresolved rather than guessing. */
export function recognise(category:AutoCategory,profiles:readonly ColumnProfile[],rowCount:number):Recognition{
 const spec=AUTO_CATEGORIES[category];const used=new Set<string>();const metrics:Record<string,string>={};const fallbacks:Record<string,string>={};const ambiguities:Record<string,string[]>={};
 for(const m of spec.metrics){if(m.kind!=='base')continue;
  // Actual figures only: planned, budget and target columns never feed a normal metric.
  for(const pattern of m.patterns){
   const matches=profiles.filter(p=>p.numeric&&!used.has(p.name)&&pattern.test(p.key)&&!m.exclude?.some(x=>x.test(p.key))&&!PLANNED.test(p.key));
   if(matches.length>1){ambiguities[m.key]=matches.map(p=>p.name);break;}
   if(matches.length===1){metrics[m.key]=matches[0].name;used.add(matches[0].name);break;}
  }
  if(!metrics[m.key]&&!ambiguities[m.key]&&m.fallback)outer2:for(const pattern of m.fallback)for(const p of profiles){
   if(!p.numeric||used.has(p.name))continue;
   if(!pattern.test(p.key)||m.exclude?.some(x=>x.test(p.key)))continue;
   metrics[m.key]=p.name;used.add(p.name);fallbacks[m.key]=`No column with actual ${m.label.toLowerCase()} was found, so the \"${p.name}\" column is used. If that column is a plan rather than real spending, the numbers are a plan.`;break outer2;
  }
 }
 const weights:Record<string,string>={};
 for(const m of spec.metrics)if(m.kind==='base'&&m.weightBy&&metrics[m.key]&&metrics[m.weightBy])weights[m.key]=m.weightBy;
 const ignoredPlanned=profiles.filter(p=>p.numeric&&!used.has(p.name)&&PLANNED.test(p.key)).map(p=>p.name);
 const dates=profiles.filter(p=>p.date);
 const dateField=(dates.find(p=>/order|invoice|transaction|sale|date|day/.test(p.key))??dates[0])?.name??null;
 // Useful grouping columns: text with a manageable number of distinct values.
 const candidates=profiles.filter(p=>p.text&&p.distinct>=2&&p.distinct<=Math.max(60,Math.min(200,rowCount/3))&&!IDS.test(p.key)&&!PERIOD.test(p.key)&&!/name$|email|description|comment|note|address|url|month name|^month$|^day$/.test(p.key));
 const ranked=[...candidates].sort((a,b)=>{const rank=(p:ColumnProfile)=>{const i=spec.dimensions.findIndex(r=>r.test(p.key));return i<0?99:i;};return rank(a)-rank(b)||a.distinct-b.distinct;});
 return {metrics,dateField,dimensions:ranked.map(p=>p.name),fallbacks,ambiguities,weights,ignoredPlanned};
}

// ---------- Calculation ----------

export type AutoQuery={start?:string|null;end?:string|null;filterField?:string|null;filterValue?:string|null;breakdown?:string|null;/** Which currency to show when the file has several. */currency?:string|null;dateOrder?:DateOrder|null};
export type AutoSettings={hidden?:string[];order?:string[];breakdown?:string|null;shareChart?:'DONUT'|'BAR';trend?:string[]|null;/** The customer's answer to "are 03/04/2026 style dates day first or month first?" */dateOrder?:DateOrder|null};
export type AutoMetricResult={key:string;label:string;format:AutoFormat;better:'UP'|'DOWN';value:number;previous:number|null;change:number|null;source:string};
export type AutoResult={
  category:AutoCategory;title:string;description:string;currency:string;rowCount:number;filteredRows:number;
  dateField:string|null;dateRange:{start:string;end:string}|null;selectedRange:{start:string;end:string}|null;comparison:{start:string;end:string}|null;
  metrics:AutoMetricResult[];available:string[];missing:{key:string;label:string;needs:string}[];
  trend:{grain:'DAY'|'WEEK'|'MONTH';metrics:{key:string;label:string;format:AutoFormat}[];points:{period:string;label:string;values:(number|null)[]}[]}|null;
  breakdown:{field:string;metric:{key:string;label:string;format:AutoFormat};items:{label:string;value:number}[]}|null;
  share:{field:string;metric:{key:string;label:string;format:AutoFormat};items:{label:string;value:number}[]}|null;
  table:{field:string;columns:{key:string;label:string;format:AutoFormat}[];rows:{label:string;values:(number|null)[]}[]}|null;
  dimensions:{field:string;values:string[]}[];
  notes:string[];
  /** The one currency this file uses or the one being shown, when known. */
  detectedCurrency:string|null;
  /** Every currency found in the file when there is more than one. Money is never added across currencies. */
  currencies:{code:string;rows:number}[];
  selectedCurrency:string|null;
  /** Money numbers for each currency side by side (only when the file has more than one currency). */
  currencyTotals:{code:string;rows:number;metrics:{key:string;label:string;format:AutoFormat;value:number}[]}[];
  /** How slash dates such as 03/04/2026 were read. status ASSUMED or MIXED means the customer should be asked. */
  dateOrder:DateOrderInfo|null;
  /** Rows left out because they were totals, subtotals or summary lines. */
  totalRowsExcluded:number;
  /** Data-quality counts that affect whether totals should be treated as guaranteed. */
  quality:{exactDuplicateRows:number;invalidValuesExcluded:number};
};

type Accumulator={sum:Record<string,number>;count:Record<string,number>;wsum:Record<string,number>;wden:Record<string,number>};
const newAcc=():Accumulator=>({sum:{},count:{},wsum:{},wden:{}});

const WHOLE_COUNT_KEYS=new Set(['UNITS','VOLUME','IMPRESSIONS','CLICKS','LEADS','CONVERSIONS','DEFECTS']);
function accumulate(acc:Accumulator,row:AutoRow,recognition:Recognition,commaDecimal:boolean):number{
 let invalid=0;
 for(const [key,field] of Object.entries(recognition.metrics)){const v=parseNumber(row[field],commaDecimal);if(v==null)continue;
  if((WHOLE_COUNT_KEYS.has(key)&&(v<0||!Number.isSafeInteger(v)))||(!Number.isFinite(v))){
   invalid++;continue;
  }
  const next=(acc.sum[key]??0)+v;
  if(WHOLE_COUNT_KEYS.has(key)&&!Number.isSafeInteger(next)){invalid++;continue;}
  acc.sum[key]=next;acc.count[key]=(acc.count[key]??0)+1;
  // Rates are weighted by volume: 10 defective of 1,000 and 1 of 10 is 1.09%, not the 5.5% a plain average gives.
  const weightKey=recognition.weights[key];if(weightKey){const w=parseNumber(row[recognition.metrics[weightKey]],commaDecimal);if(w!=null&&w>0){acc.wsum[key]=(acc.wsum[key]??0)+v*w;acc.wden[key]=(acc.wden[key]??0)+w;}}}
 return invalid;
}

/** Final metric values from accumulated sums, including ratios and differences. */
export function finalise(category:AutoCategory,acc:Accumulator,recognition:Recognition,rateScale:Record<string,number>={}):Record<string,number|null>{
 const spec=AUTO_CATEGORIES[category];const out:Record<string,number|null>={};
 for(const m of spec.metrics){
  if(m.kind==='base'){if(!recognition.metrics[m.key]){out[m.key]=null;continue;}const n=acc.count[m.key]??0;
   if(m.agg==='AVG'){const wd=acc.wden[m.key]??0;out[m.key]=wd>0?(acc.wsum[m.key]??0)/wd:n?acc.sum[m.key]/n:0;}
   else out[m.key]=n?acc.sum[m.key]:0;
   if(m.rate&&out[m.key]!=null)out[m.key]=out[m.key]!/(rateScale[m.key]??1);}
 }
 for(const m of spec.metrics){
  if(m.kind==='diff'){
   // A profit column in the file wins over a calculated one.
   if(out.PROFIT_COLUMN!=null&&m.key==='PROFIT'){out.PROFIT=out.PROFIT_COLUMN;continue;}
   const plus=out[m.plus],minus=m.minus.map(k=>out[k]).filter((v):v is number=>v!=null);
   out[m.key]=plus!=null&&minus.length?plus-minus.reduce((a,b)=>a+b,0):null;
  }
 }
 for(const m of spec.metrics){if(m.kind==='ratio'){const a=out[m.num],b=out[m.den];out[m.key]=a!=null&&b!=null&&b!==0?a/b:null;}}
 return out;
}

function metricSource(category:AutoCategory,key:string,recognition:Recognition,values:Record<string,number|null>):string{
 const spec=AUTO_CATEGORIES[category];const m=spec.metrics.find(x=>x.key===key)!;
 if(m.kind==='base'){
  const weight=recognition.weights[key];
  const how=weight?`Average of the "${recognition.metrics[key]}" column, weighted by the "${recognition.metrics[weight]}" column`:`${m.agg==='AVG'?'Average':'Total'} of the "${recognition.metrics[key]}" column`;
  return recognition.fallbacks[key]?`${how} (no actual figure column was found)`:how;
 }
 if(m.kind==='diff')return key==='PROFIT'&&values.PROFIT_COLUMN!=null?`Total of the "${recognition.metrics.PROFIT_COLUMN}" column`:m.explain;
 return m.explain;
}

const labelOf=(category:AutoCategory,key:string)=>{const m=AUTO_CATEGORIES[category].metrics.find(x=>x.key===key)!;return key==='PROFIT_COLUMN'?'Profit':m.label;};

// ---------- Total rows ----------

/** Labels that mark a roll-up line: "Total", "Grand total", "North total", "Total for Q1", "All"... */
const TOTAL_LABEL=/^\s*(?:(?:grand|sub|overall|net|final|report|column|all|combined|annual|yearly|quarterly|monthly|ytd)[\s-]*)?totals?\s*:?\s*$|^\s*totals?\s+(?:for|of|all)\b|\b(?:sub)?totals?\s*:?\s*$|^\s*(?:all|overall|summary|sum|grand|combined)\s*:?\s*$/i;

/**
 * Rows that already add up other rows (a "Total" line at the bottom, a subtotal per region, a blank-label sum row)
 * would be counted twice. They are found three ways: a total-style label, a blank label where every other row has
 * one, and numbers that equal the sum of the rows above in at least two metric columns.
 */
export function findTotalRows(category:AutoCategory,rows:readonly AutoRow[],profiles:readonly ColumnProfile[],recognition:Recognition,commaDecimal:boolean):Set<AutoRow>{
 const totals=new Set<AutoRow>();
 const textColumns=profiles.filter(p=>p.text).map(p=>p.name);
 const blank=(v:AutoCell)=>v==null||String(v).trim()==='';
 // 1. A label that says total.
 for(const row of rows)for(const c of textColumns){const v=row[c];if(typeof v==='string'&&v.length<60&&TOTAL_LABEL.test(v)){totals.add(row);break;}}
 // 2. No label at all, in a file where nearly every other row has one.
 if(textColumns.length){
  const labelled=(row:AutoRow)=>textColumns.some(c=>!blank(row[c]))||(recognition.dateField!=null&&!blank(row[recognition.dateField]));
  const withLabel=rows.filter(labelled).length;
  if(rows.length>=5&&withLabel/rows.length>=0.7)for(const row of rows)if(!labelled(row)&&Object.values(recognition.metrics).some(f=>parseNumber(row[f],commaDecimal)!=null))totals.add(row);
 }
 // 3. Numbers that equal the sum of the rows above (a subtotal for the block, or a grand total for everything).
 const fields=Object.entries(recognition.metrics).filter(([key])=>{const m=AUTO_CATEGORIES[category].metrics.find(x=>x.key===key);return !m||m.kind!=='base'||m.agg==='SUM';}).map(([,f])=>f);
 const uniqueFields=[...new Set(fields)];
 if(uniqueFields.length>=2){
  let block=uniqueFields.map(()=>0),all=uniqueFields.map(()=>0),blockRows=0,allRows=0;
  for(const row of rows){
   if(totals.has(row)){blockRows=0;block=uniqueFields.map(()=>0);continue;}
   const vals=uniqueFields.map(f=>parseNumber(row[f],commaDecimal));
   const hits=(sums:number[])=>vals.filter((v,i)=>v!=null&&Math.abs(v)>1e-9&&Math.abs(v-sums[i])<=Math.max(0.01,Math.abs(v)*1e-6)).length;
   if((blockRows>=3&&hits(block)>=2)||(allRows>=3&&hits(all)>=2)){totals.add(row);blockRows=0;block=uniqueFields.map(()=>0);continue;}
   vals.forEach((v,i)=>{if(v!=null){block[i]+=v;all[i]+=v;}});blockRows++;allRows++;
  }
 }
 return totals;
}

// ---------- Currencies ----------

const CURRENCY_MARKS:[RegExp,string][]=[[/€|\bEUR\b/,'EUR'],[/£|\bGBP\b/,'GBP'],[/₹|\bINR\b/,'INR'],[/\bPKR\b|\bRs\.?\s?\d/i,'PKR'],[/₺|\bTRY\b/,'TRY'],[/\bAED\b/,'AED'],[/\bSAR\b/,'SAR'],[/¥|\bJPY\b/,'JPY'],[/\bCNY\b|\bRMB\b/,'CNY'],[/\bCAD\b|C\$/,'CAD'],[/\bAUD\b|A\$/,'AUD'],[/\bNZD\b|NZ\$/,'NZD'],[/\bCHF\b/,'CHF'],[/\bZAR\b/,'ZAR'],[/\bNGN\b|₦/,'NGN'],[/\bKES\b/,'KES'],[/\bSGD\b|S\$/,'SGD'],[/\$|\bUSD\b/,'USD']];
/** The currency a single cell or label points to, or null when it shows none. */
export function currencyOfText(text:string):string|null{for(const [pattern,code] of CURRENCY_MARKS)if(pattern.test(text))return code;return null;}

/** Detect currency from symbols in the recognised money columns. */
export function detectAutoCurrency(rows:readonly AutoRow[],fields:readonly string[],fallback='USD'){
 const text=rows.slice(0,300).flatMap(r=>fields.map(f=>String(r[f]??''))).join(' ')+' '+fields.join(' ');
 return currencyOfText(text)??fallback;
}

/**
 * The currency of every row, from a currency column ("USD", "EUR"...) or from the symbols and codes written in the
 * money cells ("$5", "€5"). Rows that show nothing are given the file's main currency. Returns null when the file
 * shows no currency at all.
 */
export function rowCurrencies(rows:readonly AutoRow[],rawRows:readonly AutoRow[]|undefined,profiles:readonly ColumnProfile[],recognition:Recognition,category:AutoCategory){
 const column=profiles.find(p=>p.text&&/currenc|\bccy\b|\bcurr\b/.test(p.key)&&!/rate|exchange|fx|convert/.test(p.key));
 const moneyFields=AUTO_CATEGORIES[category].metrics.filter(m=>m.kind==='base'&&m.format==='CURRENCY'&&recognition.metrics[m.key]).map(m=>recognition.metrics[m.key]);
 const marked=new Map<AutoRow,string>(),ambiguousRows=new Set<AutoRow>();
 rows.forEach((row,i)=>{
  const found=new Set<string>();
  if(column){const v=String(row[column.name]??'').trim();const code=v?(/^[A-Za-z]{3}$/.test(v)?v.toUpperCase():currencyOfText(v)):null;if(code)found.add(code);}
  const raw=rawRows?.length===rows.length?rawRows[i]:undefined;
  for(const f of moneyFields)for(const source of [raw,row]){const v=source?.[f];if(typeof v==='string'){const code=currencyOfText(v);if(code)found.add(code);}}
  if(found.size>1)ambiguousRows.add(row);
  else if(found.size===1)marked.set(row,[...found][0]);
 });
 if(!marked.size&&!ambiguousRows.size)return null;
 const counts=new Map<string,number>();for(const c of marked.values())counts.set(c,(counts.get(c)??0)+1);
 const ordered=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const main=ordered[0]?.[0]??null,multiCurrency=ordered.length>1;let unmarked=0;const byRow=new Map<AutoRow,string>();
 for(const row of rows){if(ambiguousRows.has(row))continue;const c=marked.get(row);if(c)byRow.set(row,c);else if(main&&!multiCurrency){byRow.set(row,main);unmarked++;}else unmarked++;}
 return {byRow,codes:ordered.map(([code,rows])=>({code,rows})),main,unmarked,ambiguousRows};
}

// ---------- Rates ----------

/** Rates can be 0.02, 2 or "2%". Work out which, so 2 percentage points is never shown as 200%. */
function rateScaleFor(profile:ColumnProfile|undefined,values:number[],name:string,notes:string[],percentAlreadyNormalized=false):number{
 if(!values.length)return 1;
 const biggest=Math.max(...values.map(Math.abs));
 if(profile?.percent)return percentAlreadyNormalized?1:100; // Ingestion has already converted marked percentages to fractions.
 if(biggest>1)return 100;                              // 2, 4.5 or 12 cannot be fractions of a whole
 if(/%|percent|pct/.test(profile?.key??''))return 100; // header says it is a percentage
 if(biggest>0)notes.push(`The "${name}" values are all between 0 and 1, so they are read as fractions (0.02 means 2%). If the file really holds percentage points (0.02 means 0.02%), the rate shown is 100 times too big.`);
 return 1;
}

export function computeAutoDashboard(input:{category:AutoCategory;columns:readonly AutoColumn[];rows:readonly AutoRow[];/** The cells as the customer wrote them, same order as rows (used to read currency symbols). */rawRows?:readonly AutoRow[];query?:AutoQuery;settings?:AutoSettings;currency?:string;exactDuplicateRows?:number}):AutoResult{
 const {category,columns,rows}=input;const query=input.query??{},settings=input.settings??{};const spec=AUTO_CATEGORIES[category];
 const {profiles,commaDecimal,dayFirst,dateOrder}=profileColumns(columns,rows,query.dateOrder??settings.dateOrder??null,input.rawRows);
 const recognition=recognise(category,profiles,rows.length);
 const notes:string[]=[];
 const currency=input.currency??'USD';
 for(const text of Object.values(recognition.fallbacks))notes.push(text);
 for(const [key,columns] of Object.entries(recognition.ambiguities))notes.push(`We could not safely calculate ${labelOf(category,key)} because multiple columns match: ${columns.map(name=>`"${name}"`).join(', ')}. This match was not used; rename the intended column or remove the competing column.`);
 if(recognition.ignoredPlanned.length)notes.push(`Plan, budget or target columns (${recognition.ignoredPlanned.slice(0,4).map(n=>`"${n}"`).join(', ')}) are not mixed into the actual numbers.`);

 // Rates stored as 0-100 are converted to fractions; a rate is weighted by volume when the file has a volume column.
 const rateScale:Record<string,number>={};
 for(const m of spec.metrics)if(m.kind==='base'&&m.rate&&recognition.metrics[m.key]){
  const column=recognition.metrics[m.key];
  const vals=rows.map(r=>parseNumber(r[column],commaDecimal)).filter((v):v is number=>v!=null);
  const rawRows=input.rawRows?.length===rows.length?input.rawRows:null;
  const markedPercentRows=rawRows?.map((row,index)=>({raw:row[column],value:rows[index][column]})).filter(item=>typeof item.raw==='string'&&/%\s*$/.test(item.raw.trim()))??[];
  const percentAlreadyNormalized=markedPercentRows.length>0&&markedPercentRows.every(item=>{
   const parsed=parseNumber(item.raw,commaDecimal);
   return parsed!==null&&typeof item.value==='number'&&Math.abs(item.value-parsed/100)<1e-12;
  });
  rateScale[m.key]=rateScaleFor(profiles.find(p=>p.name===column),vals,column,notes,percentAlreadyNormalized);
  if(!recognition.weights[m.key])notes.push(`The "${column}" column is averaged row by row because the file has no volume column to weight it by. Rows with very different volumes can make that average misleading.`);
 }

 // Rows that already add up other rows are left out so nothing is counted twice.
 const totalRows=findTotalRows(category,rows,profiles,recognition,commaDecimal);
 if(totalRows.size)notes.push(`${totalRows.size.toLocaleString('en-US')} total or subtotal ${totalRows.size===1?'row was':'rows were'} left out so nothing is counted twice.`);

 // Currencies are never added together: one currency is shown at a time, and each currency's totals are listed side by side.
 const currencyInfo=rowCurrencies(rows,input.rawRows,profiles,recognition,category);
 const multiCurrency=!!currencyInfo&&currencyInfo.codes.length>1;
 const codes=multiCurrency?currencyInfo!.codes.map(c=>c.code):[];
 const requested=query.currency?query.currency.toUpperCase():null;
 const selectedCurrency=multiCurrency?(requested&&codes.includes(requested)?requested:currencyInfo!.main):null;
 const detectedCurrency=multiCurrency?selectedCurrency:currencyInfo?.main??null;
 if(currencyInfo?.ambiguousRows.size){const count=currencyInfo.ambiguousRows.size;notes.push(`${count.toLocaleString('en-US')} row${count===1?'':'s'} ${count===1?'contains':'contain'} more than one currency across ${count===1?'its':'their'} money fields and ${count===1?'was':'were'} excluded from dashboard totals.`);}
 if(currencyInfo?.unmarked){
  const count=currencyInfo.unmarked;
  if(multiCurrency)notes.push(`${count.toLocaleString('en-US')} row${count===1?'':'s'} ${count===1?'shows':'show'} no currency and ${count===1?'was':'were'} excluded from the currency totals.`);
  else if(currencyInfo.main)notes.push(`${count.toLocaleString('en-US')} row${count===1?'':'s'} ${count===1?'shows':'show'} no currency and ${count===1?'is':'are'} counted as ${currencyInfo.main}, the only identified currency.`);
  else notes.push(`${count.toLocaleString('en-US')} row${count===1?'':'s'} ${count===1?'shows':'show'} no currency and ${count===1?'was':'were'} excluded because no currency could be identified.`);
 }
 if(multiCurrency){
  notes.push(`This file has ${codes.length} currencies (${codes.join(', ')}). They are never added together. The numbers below are in ${selectedCurrency}; use the Currency filter to see another one.`);
 }

 // Dates and the selected period.
 const dayOf=(row:AutoRow)=>recognition.dateField?parseDate(row[recognition.dateField],dayFirst):null;
 let minDay=Infinity,maxDay=-Infinity;if(recognition.dateField)for(const r of rows){if(totalRows.has(r))continue;const d=dayOf(r);if(d!=null){if(d<minDay)minDay=d;if(d>maxDay)maxDay=d;}}
 const hasDates=Number.isFinite(minDay);
 const startDay=query.start?parseDate(query.start,false):null,endDay=query.end?parseDate(query.end,false):null;
 const ranged=hasDates&&(startDay!=null||endDay!=null);
 const from=ranged?(startDay??minDay):-Infinity,to=ranged?(endDay??maxDay):Infinity;
 const span=ranged&&Number.isFinite(from)&&Number.isFinite(to)?to-from+1:0;
 const prevFrom=span?from-span:null,prevTo=span?from-1:null;
 if(dateOrder&&recognition.dateField){
  const label=dateOrder.value==='DMY'?'day first (03/04/2026 is 3 April 2026)':'month first (03/04/2026 is March 4, 2026)';
  if(dateOrder.status==='ASSUMED')notes.push(`Dates such as ${dateOrder.example??'03/04/2026'} can be read two ways. They are read ${label} until you choose.`);
  else if(dateOrder.status==='MIXED')notes.push(`The file mixes day first and month first dates. Dates that could be either are read ${label}.`);
  else if(dateOrder.status==='INFERRED')notes.push(`Dates such as ${dateOrder.example??'03/04/2026'} are read ${label} because that keeps the rows in date order.`);
 }

 // Orders or transactions that did not complete (refunded, cancelled, pending...) are left out of totals.
 const statusField=profiles.find(p=>p.text&&/status|state|stage/.test(p.key)&&!/marital|state name|^state$|province/.test(p.key))?.name??null;
 const NOT_COMPLETED=/^(refunded|cancell?ed|voided?|failed|declined|pending|draft|expired|abandoned|authori[sz]ed|unpaid|returned)$/;
 const statusValue=(row:AutoRow)=>statusField?String(row[statusField]??'').trim().toLowerCase().replace(/[\s-]+/g,'_'):'';
 let excluded=0;
 const completed=(row:AutoRow)=>{if(!statusField)return true;const ok=!NOT_COMPLETED.test(statusValue(row));if(!ok)excluded++;return ok;};
 const filterOk=(row:AutoRow)=>(!query.filterField||!query.filterValue||String(row[query.filterField]??'').trim()===query.filterValue)&&completed(row);
 const current=newAcc(),previous=newAcc();let filtered=0,previousRows=0;
 let invalidValuesExcluded=0;
 const perCurrency=new Map<string,{acc:Accumulator;rows:number}>();for(const c of codes)perCurrency.set(c,{acc:newAcc(),rows:0});
 const inRange:AutoRow[]=[];
 for(const row of rows){
  if(totalRows.has(row))continue;
  if(currencyInfo?.ambiguousRows.has(row))continue;
  if(currencyInfo&&!currencyInfo.main&&!currencyInfo.byRow.has(row))continue;
  if(!filterOk(row))continue;const d=dayOf(row);
  const inCurrent=ranged?(d!=null&&d>=from&&d<=to):true;
  if(multiCurrency&&inCurrent){const code=currencyInfo!.byRow.get(row);const bucket=code?perCurrency.get(code):undefined;if(bucket){invalidValuesExcluded+=accumulate(bucket.acc,row,recognition,commaDecimal);bucket.rows++;}}
  if(multiCurrency&&currencyInfo!.byRow.get(row)!==selectedCurrency)continue;
  if(ranged){if(d==null)continue;if(d>=from&&d<=to){invalidValuesExcluded+=accumulate(current,row,recognition,commaDecimal);inRange.push(row);filtered++;}else if(prevFrom!=null&&d>=prevFrom&&d<=prevTo!){invalidValuesExcluded+=accumulate(previous,row,recognition,commaDecimal);previousRows++;}}
  else{invalidValuesExcluded+=accumulate(current,row,recognition,commaDecimal);inRange.push(row);filtered++;}
 }
 const now=finalise(category,current,recognition,rateScale),before=previousRows?finalise(category,previous,recognition,rateScale):null;
 const hasCurrencySafeRows=!currencyInfo?.ambiguousRows.size||rows.some(row=>!totalRows.has(row)&&!currencyInfo!.ambiguousRows.has(row)&&!!currencyInfo!.byRow.get(row));
 if(currencyInfo?.ambiguousRows.size&&!hasCurrencySafeRows){
  for(const key of Object.keys(now)){now[key]=null;if(before)before[key]=null;}
  notes.push('No rows with a single identifiable currency remain. KPIs are not shown.');
 }
 // A defect, return or failure rate above 100% is impossible. A value above 50% is not shown
 // automatically because it is very likely to be a scale or unit mistake.
 for(const m of spec.metrics)if(m.kind==='base'&&m.rate&&(now[m.key]??0)>0.5){
  notes.push(`The ${m.label.toLowerCase()} is not shown because it comes out above 50%. Check that the "${recognition.metrics[m.key]}" column holds unique defect or error percentages, not a count or mixed scale.`);
  now[m.key]=null;
 }
 if(invalidValuesExcluded)notes.push(`${invalidValuesExcluded.toLocaleString('en-US')} negative or unsafe whole-number value${invalidValuesExcluded===1?' was':'s were'} excluded from count and volume totals.`);
 if(input.exactDuplicateRows)notes.push(`${input.exactDuplicateRows.toLocaleString('en-US')} exact duplicate row${input.exactDuplicateRows===1?' is':'s are'} retained by the source. Review the row grain before using totals as transaction or customer counts.`);

 // KPI cards in the customer's order, skipping duplicates such as a profit column and calculated profit.
 const available=spec.kpis.filter(k=>now[k]!=null&&!(k==='PROFIT_COLUMN'));
 const order=[...(settings.order??[]).filter(k=>available.includes(k)),...available.filter(k=>!(settings.order??[]).includes(k))];
 const metrics:AutoMetricResult[]=order.map(key=>{const m=spec.metrics.find(x=>x.key===key)!;const value=now[key]!,prev=before?.[key]??null;
  return {key,label:labelOf(category,key),format:m.format,better:m.better,value,previous:prev,change:prev!=null&&prev!==0?(value-prev)/Math.abs(prev):null,source:metricSource(category,key,recognition,now)};});
 const missing=spec.kpis.filter(k=>now[k]==null).map(k=>{const m=spec.metrics.find(x=>x.key===k)!;return {key:k,label:m.label,needs:m.kind==='base'?`a column like "${m.label}"`:m.kind==='ratio'?`${labelOf(category,m.num)} and ${labelOf(category,m.den)}`:`${labelOf(category,m.plus)} and costs`};});
 const fmtOf=(k:string)=>spec.metrics.find(x=>x.key===k)!.format;
 const pickTrend=(settings.trend?.filter(k=>now[k]!=null).length?[settings.trend.filter(k=>now[k]!=null).slice(0,2)]:[]).concat(spec.trend).find(set=>set.every(k=>now[k]!=null))??null;

 // Money for each currency, side by side.
 const currencyTotals=multiCurrency?codes.map(code=>{const bucket=perCurrency.get(code)!;const v=finalise(category,bucket.acc,recognition,rateScale);
  return {code,rows:bucket.rows,metrics:spec.kpis.filter(k=>k!=='PROFIT_COLUMN'&&fmtOf(k)==='CURRENCY'&&v[k]!=null).map(k=>({key:k,label:labelOf(category,k),format:fmtOf(k),value:v[k]!}))};}):[];

 // Trend over time.
 let trend:AutoResult['trend']=null;
 if(hasDates&&pickTrend&&(!dateOrder||dateOrder.status==='CERTAIN'||dateOrder.status==='CHOSEN'||dateOrder.status==='INFERRED')){
  const lo=ranged?from:minDay,hi=ranged?to:maxDay;const days=hi-lo+1;
  const grain:'DAY'|'WEEK'|'MONTH'=days<=62?'DAY':days<=210?'WEEK':'MONTH';
  const bucket=(d:number)=>{if(grain==='DAY')return dayToIso(d);if(grain==='WEEK'){const date=new Date(d*86400000);const dow=(date.getUTCDay()+6)%7;return dayToIso(d-dow);}return dayToIso(d).slice(0,7);};
  const buckets=new Map<string,Accumulator>();
  for(const row of inRange){const d=dayOf(row);if(d==null)continue;const b=bucket(d);if(!buckets.has(b))buckets.set(b,newAcc());accumulate(buckets.get(b)!,row,recognition,commaDecimal);}
  const keys=[...buckets.keys()].sort();
  const label=(k:string)=>grain==='MONTH'?new Date(k+'-01T00:00:00Z').toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'}):new Date(k+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  if(keys.length>=2)trend={grain,metrics:pickTrend.map(k=>({key:k,label:labelOf(category,k),format:fmtOf(k)})),points:keys.map(k=>{const v=finalise(category,buckets.get(k)!,recognition,rateScale);return {period:k,label:(grain==='WEEK'?'Wk of ':'')+label(k),values:pickTrend.map(m=>v[m])};})};
 }
 if(!recognition.dateField)notes.push('No date column was found, so trends over time are not shown.');
 if(statusField&&excluded)notes.push(`${excluded.toLocaleString('en-US')} rows marked as refunded, cancelled, pending or similar in the "${statusField}" column are not counted.`);

 // Breakdown and share by a grouping column.
 const dims=recognition.dimensions;
 const breakdownField=[query.breakdown,settings.breakdown,...dims].find(f=>f&&dims.includes(f))??null;
 const shareField=dims.find(f=>f!==breakdownField)??breakdownField;
 const groupBy=(field:string)=>{const groups=new Map<string,Accumulator>();for(const row of inRange){const raw=row[field];const label=raw==null||String(raw).trim()===''?'(blank)':String(raw).trim();if(!groups.has(label))groups.set(label,newAcc());accumulate(groups.get(label)!,row,recognition,commaDecimal);}return [...groups].map(([label,acc])=>({label,values:finalise(category,acc,recognition,rateScale)}));};
 const top=(items:{label:string;value:number}[],limit:number)=>{const sorted=items.filter(i=>Number.isFinite(i.value)).sort((a,b)=>b.value-a.value);if(sorted.length<=limit)return sorted;const rest=sorted.slice(limit-1).reduce((a,b)=>a+b.value,0);return [...sorted.slice(0,limit-1),{label:'Other',value:rest}];};
 let breakdown:AutoResult['breakdown']=null,share:AutoResult['share']=null,table:AutoResult['table']=null;
 if(breakdownField){
  const groups=groupBy(breakdownField);const metricKey=spec.breakdown.find(k=>now[k]!=null);
  if(metricKey){const m=spec.metrics.find(x=>x.key===metricKey)!;const avg=m.kind==='base'&&m.agg==='AVG';
   breakdown={field:breakdownField,metric:{key:metricKey,label:labelOf(category,metricKey),format:m.format},items:avg?groups.map(g=>({label:g.label,value:g.values[metricKey]??NaN})).filter(i=>Number.isFinite(i.value)).sort((a,b)=>b.value-a.value).slice(0,10):top(groups.map(g=>({label:g.label,value:g.values[metricKey]??NaN})),10)};}
  const cols=metrics.slice(0,6).map(m=>({key:m.key,label:m.label,format:m.format}));
  table={field:breakdownField,columns:cols,rows:groups.sort((a,b)=>(b.values[cols[0]?.key]??-Infinity)-(a.values[cols[0]?.key]??-Infinity)).slice(0,15).map(g=>({label:g.label,values:cols.map(c=>g.values[c.key])}))};
 }
 if(shareField&&!(shareField===breakdownField&&breakdown&&spec.share.find(k=>now[k]!=null)===breakdown.metric.key)){
  const shareKey=spec.share.find(k=>now[k]!=null&&spec.metrics.find(x=>x.key===k)?.kind==='base'&&(spec.metrics.find(x=>x.key===k) as BaseMetric).agg==='SUM');
  if(shareKey){const groups=groupBy(shareField);share={field:shareField,metric:{key:shareKey,label:labelOf(category,shareKey),format:fmtOf(shareKey)},items:top(groups.map(g=>({label:g.label,value:Math.max(0,g.values[shareKey]??0)})),6).filter(i=>i.value>0)};}
 }

 // Filter options.
 const dimensionValues=dims.slice(0,4).map(field=>({field,values:[...new Set(rows.filter(r=>!totalRows.has(r)).map(r=>r[field]).filter(v=>v!=null&&String(v).trim()!=='').map(v=>String(v).trim()))].sort().slice(0,200)}));
 if(!metrics.length)notes.push(`We could not find the columns this dashboard needs. Try a file with columns like ${spec.metrics.filter(m=>m.kind==='base').slice(0,4).map(m=>`"${m.label}"`).join(', ')}.`);
 return {category,title:spec.title,description:spec.description,currency:selectedCurrency??input.currency??currency,rowCount:rows.length,filteredRows:filtered,
  dateField:recognition.dateField,dateRange:hasDates?{start:dayToIso(minDay),end:dayToIso(maxDay)}:null,
  selectedRange:ranged&&Number.isFinite(from)&&Number.isFinite(to)?{start:dayToIso(from),end:dayToIso(to)}:null,
  comparison:previousRows&&prevFrom!=null?{start:dayToIso(prevFrom),end:dayToIso(prevTo!)}:null,
  metrics,available,missing,trend,breakdown,share,table,dimensions:dimensionValues,notes,
  detectedCurrency,currencies:multiCurrency?currencyInfo!.codes:[],selectedCurrency,currencyTotals,
  dateOrder:recognition.dateField?dateOrder:null,totalRowsExcluded:totalRows.size,
  quality:{exactDuplicateRows:input.exactDuplicateRows??0,invalidValuesExcluded}};
}
