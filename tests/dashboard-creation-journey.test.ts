import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('all dashboard types share the same six-step creation journey',()=>{
 const journey=read('../src/components/studio/DashboardJourney.tsx');
 for(const step of ['Choose business objective','Add data','Review data','Confirm data meaning','Generate dashboard','View dashboard'])assert.ok(journey.includes(step),step);
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.match(studio,/DashboardJourney currentStep=\{journeyStep\}/);
 assert.match(sales,/<DashboardJourney objective="Sales"/);
 assert.match(sales,/<details open><summary>Review your file preview<\/summary>/);
});

test('Marketing, Finance and Operations use the shared Studio preparation and confirmation flow',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.doesNotMatch(studio,/AutoSetup|AUTO_SETUP/);
 assert.match(studio,/DatasetAnalysis preferredTemplate=\{selectedTemplate\}/);
 assert.match(studio,/saveFieldConfirmations/);
 assert.match(studio,/saveMetricRules/);
 assert.match(studio,/studioSection==='data'&&selectedTemplate/);
 assert.match(studio,/preferredTemplate=\{selectedTemplate\}/);
 assert.match(studio,/Continue to add data/);
 assert.match(studio,/url\.searchParams\.delete\('sales'\);url\.searchParams\.delete\('auto'\)/);
});

test('Studio opens at objective selection and presents the steps in customer order',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.match(studio,/useState<'data'\|'create'\|'view'>\('create'\)/);
 assert.match(studio,/\[\['create','Choose objective'\],\['data','Add data'\],\['view','View dashboard'\]\]/);
});

test('workspace home offers one entry point into dashboard creation instead of separate upload and create paths',()=>{
 const home=read('../src/app/workspaces/[workspaceId]/page.tsx');
 assert.match(home,/studio\?create=1/);
 assert.doesNotMatch(home,/studio\?section=data/);
 assert.doesNotMatch(home,/>Upload data<\/Link>/);
});

test('Sales retains its specialized business questions while sharing the customer journey',()=>{
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.match(sales,/<DashboardJourney objective="Sales"/);
 assert.match(sales,/requiredQuestions\.length>0\?3:4/);
 assert.match(sales,/A few details your file cannot tell us/);
});

test('Studio offers file upload and connected data as alternative entry paths',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const connections=read('../src/app/workspaces/[workspaceId]/connectors/page.tsx');
 assert.match(studio,/Upload data/);
 assert.match(studio,/Connect a data source/);
 assert.match(studio,/dataEntryMethod==='upload'/);
 assert.match(studio,/dataEntryMethod==='connect'/);
 assert.match(studio,/file\.name\.replace/);
 assert.match(studio,/We detect the file format and preview the contents automatically/);
 assert.match(studio,/\/connectors/);
 assert.match(studio,/<summary>Advanced: destination<\/summary>/);
 assert.match(studio,/<summary>Advanced: how to update existing data<\/summary>/);
 assert.match(studio,/<summary>Advanced: change how a field is interpreted<\/summary>/);
 assert.match(connections,/Back to Dashboard Studio/);
});


test('dashboard preparation uses one primary action for confirmation, validation and generation',()=>{
 const analysis=read('../src/components/studio/DatasetAnalysis.tsx');
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.match(analysis,/Prepare my dashboard/);
 assert.match(analysis,/Dashboard preparation stages/);
 assert.match(analysis,/Validate your data/);
 assert.match(analysis,/Generate your dashboard/);
 assert.match(analysis,/await onPrepare\(\)/);
 assert.match(analysis,/template:preferredTemplate/);
 assert.doesNotMatch(analysis,/Check my data|Create my dashboard|Create \{t\.name\.toLowerCase\(\)\}/);
 assert.match(studio,/async function prepareDashboard\(\):Promise<boolean>/);
 assert.match(studio,/onPrepare=\{prepareDashboard\}/);
 assert.match(studio,/concept&&concept!==confirmed/);
 assert.match(studio,/existingRulesReady&&!hasRuleChanges/);
 assert.doesNotMatch(studio,/Save calculation choices|Save confirmed field meanings/);
 assert.match(studio,/<details id="business-rules" open=\{datasetForReview\.metricConfirmationRequired\}/);
 assert.match(studio,/<details id="field-meanings" open=\{missingMeanings\}/);
});


test('data setup uses plain-language questions while preserving canonical calculation values',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 for(const label of [
  'What does one row represent?',
  'Are these sales amounts before or after discounts and refunds?',
  'Have refunds already been taken out of the sales amounts?',
  'Have discounts already been taken off the sales amounts?',
  'Are taxes included in the sales amounts?',
  'Are delivery or shipping charges included in the sales amounts?',
  'How are cancelled orders shown in this file?',
  'How are returned products shown in this file?'
 ])assert.ok(studio.includes(label),label);
 assert.match(studio,/<summary>What do these questions mean\?<\/summary>/);
 assert.match(studio,/one row may be one order or one product within an order/);
 assert.match(studio,/Attribution means deciding which campaign or channel gets credit/);
 assert.match(studio,/ORDER_ITEM:"One product within an order"/);
 assert.match(studio,/value=\{choice\} key=\{choice\}/);
 assert.match(studio,/value=\{concept\}/);
 assert.match(studio,/currencyMode:chosen\.currencyMode/);
 assert.match(studio,/revenueBasis:chosen\.revenueBasis/);
 assert.match(studio,/refundsIncluded:booleanChoice\(chosen\.refundsIncluded\)/);
});
