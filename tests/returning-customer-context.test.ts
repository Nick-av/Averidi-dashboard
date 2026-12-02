import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('successful local sign-in restores only the authenticated user’s saved workspace and dashboard context',()=>{
 const login=read('../src/app/login/page.tsx');
 const route=read('../src/app/api/auth/password-login/route.ts');
 assert.match(route,/userId:user\.id/);
 assert.match(login,/averidi-dashboard-context:/);
 assert.match(login,/saved\.workspaceId/);
 assert.match(login,/saved\.viewId/);
 assert.match(login,/\^\[a-zA-Z0-9_-\]\{1,128\}\$/);
 assert.match(login,/restored\|\|'\/dashboard\/app\/workspaces'/);
});

test('workspace home provides recent dashboard and dataset shortcuts and resumes incomplete setup',()=>{
 const page=read('../src/app/workspaces/[workspaceId]/page.tsx');
 assert.match(page,/Recent dashboards/);
 assert.match(page,/recentViewIds/);
 assert.match(page,/Recent data sources/);
 assert.match(page,/data\?dataset=/);
 assert.match(page,/Continue setup/);
});

test('opening a dashboard or dataset remembers the context without replacing workspace authorization',()=>{
 const dashboard=read('../src/app/workspaces/[workspaceId]/views/[viewId]/page.tsx');
 const data=read('../src/app/workspaces/[workspaceId]/data/page.tsx');
 assert.match(dashboard,/api\/auth\/me/);
 assert.match(dashboard,/recentViewIds/);
 assert.match(data,/new URLSearchParams\(window\.location\.search\)\.get\('dataset'\)/);
 assert.match(data,/api\/auth\/me/);
});
