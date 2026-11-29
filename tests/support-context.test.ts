import {test} from 'node:test';
import assert from 'node:assert/strict';
import {supportCreateSchema} from '../src/contracts/administration';

test('support requests accept safe page context without requiring it from older clients',()=>{
 const base={subject:'Dashboard problem',message:'The report page did not load.'};
 assert.equal(supportCreateSchema.safeParse(base).success,true);
 assert.equal(supportCreateSchema.safeParse({...base,pagePath:'/dashboard/app/workspaces/[workspaceId]/reports'}).success,true);
 for(const pagePath of ['https://evil.test/path','/dashboard/app/reports?token=secret','/dashboard/app/reports#secret','/dashboard/app/../login','/dashboard/app/reports\\secret','/login'])assert.equal(supportCreateSchema.safeParse({...base,pagePath}).success,false,pagePath);
});

test('support page attaches only the sanitized pathname and explains the context',async()=>{
 const {readFile}=await import('node:fs/promises');
 const page=await readFile(new URL('../src/app/workspaces/[workspaceId]/support/page.tsx',import.meta.url),'utf8');
 assert.match(page,/window\.location\.pathname\.split\('\/'\)/);
 assert.match(page,/\[workspaceId\]/);
 assert.match(page,/JSON\.stringify\(\{subject,message,pagePath\}\)/);
 assert.match(page,/without query strings or workspace or record identifiers/);
});
