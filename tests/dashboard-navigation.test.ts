import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('workspace navigation remains visible on finished dashboards and keeps primary tasks concise',()=>{
 const navigation=read('../src/components/workspace/WorkspaceNavigation.tsx');
 assert.doesNotMatch(navigation,/if\(isFinishedView\)return null/);
 assert.match(navigation,/item\('','Dashboards'\)/);
 assert.match(navigation,/pathname\?\.includes\(root\+'\/views\/'\)/);
 assert.match(navigation,/item\('\/monitoring','Monitoring'/);
 assert.doesNotMatch(navigation,/item\('\/connectors','Connections'/);
 assert.doesNotMatch(navigation,/item\('\/connectors','Connections'/);
 const settings=read('../src/app/workspaces/[workspaceId]/settings/page.tsx');assert.match(settings,/Connections/);
});

test('finished dashboards expose a permission-gated edit route, including Sales dashboards',()=>{
 const page=read('../src/app/workspaces/[workspaceId]/views/[viewId]/page.tsx');
 assert.match(page,/className=\{styles\.mode\}>View mode/);
 assert.match(page,/canEdit&&view\.canEdit!==false/);
 assert.match(page,/studio\?section=view&mode=edit&view=/);
 assert.match(page,/>Edit dashboard<\/Link>/);
});

test('Sales dashboards do not suppress the shared workspace navigation shell',()=>{
 const sales=read('../src/components/sales/SalesDashboard.tsx');
 assert.doesNotMatch(sales,/useSalesWorkspaceChrome|setSalesChrome/);
});

test('Sales dashboard hides its legacy in-dashboard navigation and uses the workspace shell',()=>{
 const sales=read('../src/components/sales/sales-dashboard-dom.ts');
 assert.match(sales,/\.dashboard\{display:block!important;min-height:0!important\}\.sidebar\{display:none!important\}/);
 const layout=read('../src/app/workspaces/[workspaceId]/layout.tsx');
 assert.match(layout,/<WorkspaceNavigation workspaceId=\{workspaceId\}/);
});

test('Studio identifies an existing dashboard as an edit task',()=>{
 const studio=read('../src/app/workspaces/[workspaceId]/studio/page.tsx');
 assert.match(studio,/title=\{!showSetup&&view\?\(dashboardMode==='edit'\?'Edit dashboard':'View dashboard'\):'Dashboard Studio'\}/);
});

test('automatic dashboards label their existing customization workflow as edit mode',()=>{
 const automatic=read('../src/components/auto/AutoDashboard.tsx');
 assert.match(automatic,/>Edit dashboard<\/button>/);
 assert.match(automatic,/customising\?'Edit mode':'View mode'/);
 assert.match(automatic,/<h2>Edit dashboard<\/h2>/);
});


test('primary navigation exposes only customer tasks and keeps administration under Settings',()=>{
 const navigation=read('../src/components/workspace/WorkspaceNavigation.tsx');
 const primary=navigation.slice(navigation.indexOf('<div className={styles.links}>'),navigation.indexOf('<div className={styles.right}>'));
 for(const label of ["Overview","Dashboards","Data","Reports","Monitoring"])assert.match(primary,new RegExp(label));
 assert.doesNotMatch(primary,/Members|Billing|Connections|Roles|Integrations|Custom metrics|Jobs/);
 assert.match(navigation,/<Link className=\{styles\.settingsLink\} href=\{root\+'\/settings'\}>Settings<\/Link>/);
 assert.doesNotMatch(navigation,/<details className=\{styles\.menu\}>/);
 const settings=read('../src/app/workspaces/[workspaceId]/settings/page.tsx');
 for(const label of ['Account','Workspace','Members and permissions','Subscription and billing','Connections','Sharing','Advanced settings'])assert.match(settings,new RegExp(label));
 for(const path of ['/members','/roles','/billing','/usage','/connectors','/custom-sources','/sharing','/metrics','/relationships','/jobs','/teams','/activity'])assert.ok(settings.includes(path),path);
 assert.match(settings,/role==='OWNER'\?section\('members-permissions-settings'/);
 assert.match(settings,/canReadConnections\?section\('connections-settings'/);

 assert.match(navigation,/item\('\/overview','Overview'\)/);
});


test('workspace chooser presents create and join as equally visible choices',()=>{
 const chooser=read('../src/app/workspaces/page.tsx');
 assert.match(chooser,/<section aria-label="Workspace choices"/);
 assert.match(chooser,/<h2 id="create-workspace-heading">Create a workspace<\/h2>/);
 assert.match(chooser,/<h2 id="join-workspace-heading">Join a workspace<\/h2>/);
 assert.doesNotMatch(chooser,/<details[^>]*>[\s\S]*Join a workspace/);
 assert.match(chooser,/Your invitation assigns your workspace role/);
 assert.match(chooser,/not to the owner’s other workspaces/);
 assert.match(chooser,/\/studio\?create=1/);
 assert.match(chooser,/\/overview/);
});


test('workspace navigation provides a consistent support route and the support page gives the exact contact',()=>{
 const navigation=read('../src/components/workspace/WorkspaceNavigation.tsx');
 assert.ok(navigation.includes("href={root+'/support'}>Support"));
 const support=read('../src/app/workspaces/[workspaceId]/support/page.tsx');
 assert.ok(support.includes('Having a problem?'));
 assert.ok(support.includes('mailto:support@averidi.com'));
 assert.ok(support.includes('Contact Averidi Support'));
 assert.ok(support.includes('exact error message'));
 assert.ok(support.includes('Never include passwords, verification codes, payment-card details or access tokens'));
});
