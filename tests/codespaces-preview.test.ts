import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {codespacesPreviewLaunch} from '../scripts/development/codespaces-launcher.mjs';
import {standaloneCodespacesOrigin} from '../scripts/development/standalone.mjs';

const fixture={CODESPACES:'true',CODESPACE_NAME:'dashboard-preview-test-only',GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:'app.github.dev',NODE_ENV:'development'} as const;
test('Codespaces preview uses the local Dashboard login and a single private preview workspace',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'dashboard-codespaces-local-'));
 try{
  const folder=path.join(root,'.local/codespaces-preview');await mkdir(folder,{recursive:true,mode:0o700});
  const origin=standaloneCodespacesOrigin(fixture),settings={workspaceId:'dashboard_preview_'+'a'.repeat(32),email:'dashboard-developer@example.invalid',publicOrigin:origin};
  const file=path.join(folder,'settings.json');await writeFile(file,JSON.stringify(settings),{mode:0o600});await chmod(file,0o600);
  const result=await codespacesPreviewLaunch(root,fixture);
  assert.equal(result.env.DASHBOARD_PUBLIC_ORIGIN,origin);
  assert.equal(result.env.DASHBOARD_PUBLIC_URL,origin);
  assert.equal(result.env.DASHBOARD_RELEASE_MODE,'BETA');
  assert.equal(result.env.DASHBOARD_BETA_WORKSPACE_IDS,settings.workspaceId);
  assert.equal(result.env.DASHBOARD_DEVELOPMENT_CODESPACES,'true');
  assert.equal(result.loginUrl,origin+'/dashboard/app/login');
  assert.equal(result.email,settings.email);
  assert.deepEqual(result.preload,[]);
  assert.equal(Object.keys(result.env).some(k=>/OIDC|CERT|EXTRA_CA/.test(k)),false);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('Codespaces preview refuses missing, unsafe, mismatched or production settings',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'dashboard-codespaces-invalid-'));
 try{
  await assert.rejects(codespacesPreviewLaunch(root,fixture),/dev:codespaces:setup/);
  const folder=path.join(root,'.local/codespaces-preview');await mkdir(folder,{recursive:true,mode:0o700});
  const file=path.join(folder,'settings.json');await writeFile(file,JSON.stringify({workspaceId:'foreign',email:'x@example.invalid',publicOrigin:'https://foreign.example'}),{mode:0o600});
  await assert.rejects(codespacesPreviewLaunch(root,fixture),/do not match/);
  await assert.rejects(codespacesPreviewLaunch(root,{...fixture,NODE_ENV:'production'}),/development GitHub Codespace/);
 }finally{await rm(root,{recursive:true,force:true});}
});
