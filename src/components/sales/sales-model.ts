import type {MetricOutcome} from '../../engines/metrics/metric-engine';
import type {SalesDashboardData} from './contracts';
export function validSalesValue(value:unknown):value is number{return typeof value==='number'&&Number.isFinite(value);}
/** Display precision is part of the approved design; currencies and units come from lineage. */
/** Headline KPI cards: large values use compact notation (e.g. $118.7M) so they fit the card; tables keep full precision. */
export function formatSalesHeadline(value:number|null|undefined,outcome:MetricOutcome|undefined,locale='en-US'){
 if(!validSalesValue(value)||!outcome||outcome.status!=='READY')return 'Not in data';
 const format=outcome.definition.format;
 if(Math.abs(value!)<100000||format==='PERCENT')return formatSalesMetric(value,outcome,locale);
 const options:Intl.NumberFormatOptions={notation:'compact',maximumFractionDigits:1,...(format==='CURRENCY'&&outcome.lineage.currency?{style:'currency',currency:outcome.lineage.currency}:{})};
 return new Intl.NumberFormat(locale,options).format(value!)+(outcome.lineage.unit?(format==='CURRENCY'?' / '+outcome.lineage.unit:format==='COUNT'?' '+outcome.lineage.unit:''):'');
}
export function formatSalesMetric(value:number|null|undefined,outcome:MetricOutcome|undefined,locale='en-US'){
 if(!validSalesValue(value)||!outcome||outcome.status!=='READY')return 'Not in data';
 const format=outcome.definition.format,key=outcome.key;
 const options:Intl.NumberFormatOptions=format==='PERCENT'?{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1}:format==='CURRENCY'&&outcome.lineage.currency?{style:'currency',currency:outcome.lineage.currency,minimumFractionDigits:key==='AVERAGE_ORDER_VALUE'?2:0,maximumFractionDigits:key==='AVERAGE_ORDER_VALUE'?2:0}:{maximumFractionDigits:format==='COUNT'?0:2};
 return new Intl.NumberFormat(locale,options).format(value)+(outcome.lineage.unit?(format==='CURRENCY'?' / '+outcome.lineage.unit:format==='COUNT'?' '+outcome.lineage.unit:''):'');
}
export function salesInsights(data:SalesDashboardData,locale='en-US'){
 const insights:{icon:number;title:string;detail:string}[]=[];
 const outcome=(key:string)=>data.analysis.outcomes.find(metric=>metric.key===key);
 const revenue=outcome('REVENUE');
 const comparison=data.analysis.comparison?.REVENUE;
 const periods=data.analysis.comparisonPeriods;
 const range=(value:{start:string;end:string})=>`${value.start} to ${value.end}`;
 if(revenue?.status==='READY'&&validSalesValue(revenue.value)&&comparison&&periods&&validSalesValue(comparison.current)&&validSalesValue(comparison.previous)&&comparison.current===revenue.value&&validSalesValue(comparison.absolute)){
  const change=validSalesValue(comparison.percentage)?` (${new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1,signDisplay:'always'}).format(comparison.percentage)})`:' (percentage change is not shown because the previous value was zero)';
  const direction=comparison.absolute===0?'unchanged':comparison.absolute>0?'increased':'decreased';
  const fields=revenue.lineage.fields.length?revenue.lineage.fields.join(', '):'confirmed source fields';
  insights.push({icon:0,title:`Revenue ${direction} by ${formatSalesMetric(Math.abs(comparison.absolute),revenue,locale)} versus the previous period.`,detail:`Current period (${range(periods.current)}): ${formatSalesMetric(comparison.current,revenue,locale)}. Previous period (${range(periods.previous)}): ${formatSalesMetric(comparison.previous,revenue,locale)}. Change: ${formatSalesMetric(comparison.absolute,revenue,locale)}${change}. Metric: Revenue. Source fields: ${fields}. ${revenue.lineage.rowCount.toLocaleString(locale)} current-period records.`});
 }
 for(const [id,icon,label] of [['sales-region-map',1,'region'],['sales-segment-performance',2,'customer segment']] as const){
  const widget=data.widgets.find(item=>item.id===id);
  const metric=widget?outcome(widget.metricKey):undefined;
  const points=widget?.series??[];
  if(!widget||!metric||metric.status!=='READY'||!points.length||points.some(point=>!validSalesValue(point.value)||point.value!<0||!Number.isFinite(point.rowCount)||point.rowCount<0))continue;
  const assigned=points.filter(point=>!point.missing);
  const denominator=assigned.reduce((sum,point)=>sum+point.value!,0);
  const records=assigned.reduce((sum,point)=>sum+point.rowCount,0);
  if(!assigned.length||denominator<=0||records<=0)continue;
  const top=[...assigned].sort((a,b)=>b.value!-a.value!||a.label.localeCompare(b.label))[0];
  if(!top||!validSalesValue(top.value))continue;
  const share=top.value!/denominator;
  const field=widget.dimensionField??(label==='region'?'region':'customer segment');
  insights.push({icon,title:`${top.label} accounts for ${new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1}).format(share)} of ${metric.definition.label.toLowerCase()} in records with a ${field}.`,detail:`${formatSalesMetric(top.value,metric,locale)} for ${top.label} ÷ ${formatSalesMetric(denominator,metric,locale)} across all ${records.toLocaleString(locale)} records with a ${field} = ${new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1}).format(share)}. Metric: ${metric.definition.label}. Grouping field: ${field}. Source fields: ${metric.lineage.fields.join(', ')||'confirmed source fields'}.`});
 }
 return insights.slice(0,3);
}
