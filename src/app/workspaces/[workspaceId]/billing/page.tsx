'use client';
import {useWorkspacePresentation} from '../../../../components/workspace/WorkspacePresentation';
import {useState} from 'react';
import {useParams} from 'next/navigation';
import {displayDate,useDashboardResource,workspaceApi,workspacePageStyle} from '../../../../components/workspace/client';
import BillingActions from '../../../../components/workspace/BillingActions';
import ResourceStatus from '../../../../components/workspace/ResourceStatus';
type Invoice={id:string;currency:string;amount:string;status:string;periodStart:string;periodEnd:string;paidAt:string|null};
type Billing={trial:null|{active:boolean;startedAt:string;expiresAt:string;daysRemaining:number};entitlement:null|{active:boolean;planCode:string|null};subscription:null|{planCode:string;status:string;currentPeriodEnd:string|null;accessSuspended:boolean;billingPlan:null|{name:string;active:boolean;entitlements:unknown}};binding:null|{cancelAtPeriodEnd:boolean;reconciledAt:string|null};invoices:{items:Invoice[];nextCursor:string|null}};
const card:React.CSSProperties={border:'1px solid #cbd5e1',borderRadius:16,padding:24,display:'flex',flexDirection:'column',gap:12,minWidth:0};
const features:React.CSSProperties={paddingLeft:20,lineHeight:1.8};
function PlanOverview(){return <section aria-labelledby="plans-heading" style={{marginBlock:28}}>
 <h2 id="plans-heading">Choose the plan that fits your team</h2>
 <p>Start with a free month, then move to Basic when you need the complete Averidi dashboard toolkit.</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,280px),1fr))',gap:16,alignItems:'stretch'}}>
  <article style={card} aria-labelledby="trial-plan-heading">
   <div><h3 id="trial-plan-heading">Trial</h3><p style={{fontSize:32,fontWeight:700,margin:'8px 0 0'}}>Free</p><p style={{marginTop:4}}>One month · no subscription charge</p></div>
   <p>Explore Averidi with the essentials for getting started.</p>
   <ul style={features}><li>Create 1 dashboard</li><li>1 team</li><li>2 workspace members, including the owner</li><li>Free for one month</li></ul>
   <p style={{marginTop:'auto'}}>Your trial period and access status are shown above.</p>
  </article>
  <article style={{...card,borderColor:'#2563eb',borderWidth:2}} aria-labelledby="basic-plan-heading">
   <div><h3 id="basic-plan-heading">Basic</h3><p style={{fontSize:32,fontWeight:700,margin:'8px 0 0'}}>$11.72 <span style={{fontSize:15,fontWeight:400}}>/ month</span></p><p style={{marginTop:4}}>Monthly: $11.72 · Annual: $140.64 before an admin-issued discount code</p></div>
   <p>Bring your team's business performance into one place.</p>
   <ul style={features}>
    <li>3 teams</li><li>5 workspace members, including the owner</li><li>Create up to 4 dashboards across the available dashboard types</li><li>Access to all available KPIs</li>
   </ul>
   <div style={{marginTop:'auto'}}><strong>Four connected views of your business</strong>
    <ul style={features}>
     <li><strong>Sales:</strong> revenue, gross profit, margin, sales trends and customer performance.</li>
     <li><strong>Marketing:</strong> spend, attributed conversions and revenue, conversion rate, ROAS and ROI.</li>
     <li><strong>Inventory:</strong> stock on hand, stockout exposure, inventory value, turnover and replenishment.</li>
     <li><strong>Operations:</strong> completed work, labor hours, productivity, cycle time, errors and defect rate.</li>
    </ul>
   </div>
  </article>
 </div>
 <p style={{fontSize:13,color:'#64748b'}}>Annual pricing is $140.64 before discounts. Enter an administrator-issued discount code in subscription checkout to apply the configured percentage. Dashboard access and KPI availability remain subject to each feature's data requirements and customer-confirmed source information.</p>
 </section>;}
export default function BillingPage(){
 const presentation=useWorkspacePresentation();
 const {workspaceId}=useParams<{workspaceId:string}>(),[cursor,setCursor]=useState('');
 const resource=useDashboardResource<Billing>(workspaceApi(workspaceId)+'/billing?limit=25'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
 const {data}=resource;
 return <main style={workspacePageStyle}><h1>Plans, subscription and invoices</h1><ResourceStatus {...resource}/><PlanOverview/>{data?<>
 <section><h2>Your Dashboard subscription</h2>{data.entitlement?.planCode==='TRIAL'&&data.trial?<p role="status">Free trial active · {data.trial.daysRemaining} days remaining · Ends {displayDate(data.trial.expiresAt,presentation)}. You can subscribe at any time without losing your workspace.</p>:data.trial&&!data.trial.active&&!data.entitlement?.active?<p role="status">Your free trial has ended. Choose Basic to restore Dashboard access; your workspace remains available.</p>:null}{data.subscription?<dl><dt>Plan</dt><dd>{data.subscription.billingPlan?.name??data.subscription.planCode}</dd><dt>Status</dt><dd>{data.subscription.status}</dd><dt>Current period ends</dt><dd>{displayDate(data.subscription.currentPeriodEnd,presentation)}</dd><dt>Access hold</dt><dd>{data.subscription.accessSuspended?'Active':'None'}</dd><dt>Cancellation at period end</dt><dd>{data.binding?.cancelAtPeriodEnd?'Scheduled':'Not scheduled'}</dd></dl>:<p>No paid Dashboard subscription is assigned to this workspace.</p>}<p>For subscription changes, <a href={'/dashboard/app/workspaces/'+encodeURIComponent(workspaceId)+'/support'}>contact Dashboard support</a>.</p></section>
 <BillingActions workspaceId={workspaceId} onChange={resource.reload}/><section><h2>Invoices</h2>{data.invoices.items.length===0?<p>No invoices are available.</p>:<div style={{overflowX:'auto'}}><table><caption>Dashboard invoices</caption><thead><tr><th scope="col">Reference</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Period</th><th scope="col">Paid</th></tr></thead><tbody>{data.invoices.items.map(invoice=><tr key={invoice.id}><td>{invoice.id}</td><td>{invoice.currency} {invoice.amount}</td><td>{invoice.status}</td><td>{displayDate(invoice.periodStart,presentation)} – {displayDate(invoice.periodEnd,presentation)}</td><td>{displayDate(invoice.paidAt,presentation)}</td></tr>)}</tbody></table></div>}{cursor?<button onClick={()=>setCursor('')}>First page</button>:null}{data.invoices.nextCursor?<button onClick={()=>setCursor(data.invoices.nextCursor!)}>Next page</button>:null}</section></>:null}</main>;
}
