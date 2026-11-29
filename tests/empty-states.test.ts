import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path:string)=>readFileSync(path,'utf8');
test('dashboard empty state explains first steps without sample business data',()=>{
 const page=read('src/app/workspaces/[workspaceId]/page.tsx');
 assert.match(page,/Your first dashboard starts here/);
 assert.match(page,/upload a file or connect a data source/);
 assert.match(page,/no sample business results are shown/);
 assert.match(page,/Create my first dashboard/);
});
test('data empty state gives one route into either supported data-entry path',()=>{
 const page=read('src/app/workspaces/[workspaceId]/data/page.tsx');
 assert.match(page,/No active data sources/);
 assert.match(page,/datasets\.every\(item=>item\.status==='ARCHIVED'\)/);
 assert.match(page,/archived datasets remain in history/);
 assert.match(page,/upload a file or connect an existing data source/);
 assert.match(page,/studio\?section=data/);
 assert.match(page,/Ask a workspace administrator to add a data source/);
});
test('report empty states explain prerequisites and where generated content appears',()=>{
 const page=read('src/app/workspaces/[workspaceId]/reports/page.tsx');
 assert.match(page,/Create a dashboard before creating a report/);
 assert.match(page,/Create your first report/);
 assert.match(page,/No generated files yet/);
 assert.match(page,/No reports have been delivered to your inbox yet/);
});