import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('all dashboard types share the same six-step creation journey',()=>{
 const journey=read('../src/components/studio/DashboardJourney.tsx');
 for(const step of ['Choose business objective','Add data','Review data','Confirm data meaning','Generate dashboard','View dashboard'])assert.ok(journey.includes(step),step);
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.match(studio,/<DashboardSetupFrame/);
 assert.match(sales,/<DashboardSetupFrame[^>]*objective="Sales"/);
 assert.match(sales,/<DashboardPreparationProgress/);
 assert.match(sales,/<DashboardDataPreview/);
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
 assert.match(home,/const setupHref=setupDataset\?.*studio\?section=data/);
 assert.match(home,/Continue setup/);
 assert.doesNotMatch(home,/href=\{pageRoot\+'\/studio\?section=data'\}/);
 assert.doesNotMatch(home,/>Upload data<\/Link>/);
});

test('Sales retains its specialized business questions while sharing the customer journey',()=>{
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.match(sales,/<DashboardSetupFrame[^>]*objective="Sales"/);
 assert.match(sales,/requiredQuestions\.length>0\?3:4/);
 assert.match(sales,/Confirm your business details/);
});

test('Studio offers file upload and connected data as alternative entry paths',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const connections=read('../src/app/workspaces/[workspaceId]/connectors/page.tsx');
 assert.match(studio,/Upload data/);
 assert.match(studio,/Connect a data source/);
 assert.match(studio,/dataEntryMethod==='upload'/);
 assert.match(studio,/dataEntryMethod==='connect'/);
 assert.match(studio,/file\.name\.replace/);
 assert.match(studio,/We detect the file format and preview its contents automatically/);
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
 const progress=read('../src/components/studio/DashboardPreparationProgress.tsx');
 assert.match(progress,/Dashboard preparation stages/);
 assert.match(progress,/Validating data/);
 assert.match(progress,/Generating dashboard/);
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

test('Sales and general Studio share the same setup frame, file preview and preparation stages',()=>{
 const frame=read('../src/components/studio/DashboardSetupFrame.tsx');
 const progress=read('../src/components/studio/DashboardPreparationProgress.tsx');
 const sales=read('../src/components/sales/SalesSetup.tsx');
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const analysis=read('../src/components/studio/DatasetAnalysis.tsx');
 assert.match(frame,/<DashboardJourney/);
 assert.match(sales,/<DashboardSetupFrame/);
 assert.match(studio,/<DashboardSetupFrame/);
 assert.match(sales,/<DashboardDataPreview/);
 assert.match(studio,/<DashboardDataPreview/);
 assert.match(sales,/<DashboardPreparationProgress/);
 assert.match(analysis,/<DashboardPreparationProgress/);
 for(const step of ['Uploading','Validating data','Preparing data','Calculating metrics','Generating dashboard'])assert.ok(progress.includes(step),step);
});

test('Sales follows the shared prepare-confirm-validate-generate flow and supports connected sources',()=>{
  const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.match(sales,/aria-label="Choose how to add Sales data"/);
 assert.match(sales,/Connect a data source/);
 assert.match(sales,/setStage\('ready'\)/);
 assert.match(sales,/Prepare my dashboard/);
 assert.match(sales,/autoPublishFor/);
 assert.match(sales,/requiredQuestions\.length>0/);
 assert.match(sales,/Confirm your business details/);
 assert.match(sales,/onCreated\(createdId\)/);
 assert.match(studio,/<SalesSetup[\s\S]*?onCreated=\{/);
});

test('dashboard View and Edit modes separate exploration from customization and save changes explicitly',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 const canvas=read('../src/components/studio/DashboardCanvas.tsx');
 const layout=read('../src/components/studio/DashboardLayoutEditor.tsx');
 const finished=read('../src/app/workspaces/[workspaceId]/views/[viewId]/page.tsx');
 assert.match(studio,/useState<'view'|'edit'>\('view'\)/);
 assert.match(studio,/View mode/);
 assert.match(studio,/Edit dashboard/);
 assert.match(studio,/Save changes/);
 assert.match(studio,/beforeunload/);
 assert.match(studio,/Discard unsaved dashboard changes/);
 assert.doesNotMatch(studio,/autoSaveAction/);
 assert.match(canvas,/{!editMode \? dashboardTools : null}/);
 assert.match(canvas,/{editMode && canManage ? dashboardEditTools : null}/);
 assert.match(canvas,/onLayoutSaveReady\?\.\(layout\.save\)/);
 assert.match(layout,/Save your page and widget changes with the main Save changes action/);
 assert.doesNotMatch(layout,/autoSave\.current\(\)/);
 assert.match(layout,/onSaved\(saved\.updatedAt\)/);
 assert.match(finished,/<span className=\{styles\.mode\}>View mode<\/span>/);
 assert.match(finished,/studio\?section=view&mode=edit&view=/);
 assert.match(studio,/query\.get\('mode'\)==='edit'/);
});


test('financial and row-structure confirmations explain their effect and require explicit line amounts',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.match(studio,/lineItemGrainSelected/);
 assert.match(studio,/\["true","false"\]\.includes\(rowAmountsChoice\)/);
 assert.match(studio,/order total of 100 is repeated on both rows/);
 assert.match(studio,/One product line per row/);
 assert.match(studio,/three-letter code/);
 assert.match(studio,/governed revenue calculations require a confirmed net-revenue basis/);
 assert.match(studio,/profit and gross-margin calculations remain unavailable/);
 assert.match(studio,/ruleChoiceLabel\(field\.key,choice\)/);
});


test('discount confirmation explains line-level versus repeated order-level discounts without assuming blanks are zero',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.match(studio,/A zero discount is valid, but a blank value is not treated as zero/);
 assert.match(studio,/order-level discount of 10 is repeated on both product rows/);
 assert.match(studio,/it would be deducted twice/);
 assert.match(studio,/same level as each data row/);
});

 
test('dashboard preparation exposes five stages and uses worker milestones instead of guessed percentages',()=>{
 const progress=read('../src/components/studio/DashboardPreparationProgress.tsx');
 for(const step of ['Uploading','Validating data','Preparing data','Calculating metrics','Generating dashboard'])assert.ok(progress.includes(step),step);
 assert.ok(progress.includes('uploadProgress!==null&&uploadProgress!==undefined'));
 const analysis=read('../src/components/studio/DatasetAnalysis.tsx');
 assert.ok(analysis.includes('(job?.progress??0)<35'));
 assert.ok(analysis.includes('(job?.progress??0)<85'));
 assert.ok(!analysis.includes("(job?.progress??0)+'%'"));
 const worker=read('../src/worker/dataset-analysis.ts');
 for(const point of [20,35,75,85])assert.ok(worker.includes('reportDashboardJobProgress(job.id,job.leaseToken,'+point+')'));
 const sales=read('../src/components/sales/SalesSetup.tsx');
 assert.ok(sales.includes('uploadProgress={progress}'));
 assert.ok(sales.includes('Sales preparation and metric calculation run together'));
});
