import path from 'node:path';
import {lstat,readFile} from 'node:fs/promises';
import {standaloneCodespacesSettings,standaloneCodespacesOrigin} from './standalone.mjs';

/** Load the locally provisioned preview account and workspace. */
export async function codespacesPreviewLaunch(root,source=process.env){
 const origin=standaloneCodespacesOrigin(source),folder=path.join(root,'.local/codespaces-preview');
 const settingsFile=path.join(folder,'settings.json');
 let info;
 try{info=await lstat(settingsFile);}catch(error){
  if(error.code==='ENOENT')throw Error('Codespaces preview account is not configured. Run npm run dev:codespaces:setup after npm run dev:setup.');
  throw error;
 }
 if(!info.isFile()||info.isSymbolicLink()||(info.mode&0o077))throw Error('Codespaces preview settings must be a private regular file.');
 let settings;
 try{settings=JSON.parse(await readFile(settingsFile,'utf8'));}catch{throw Error('Invalid Codespaces preview settings. Rerun npm run dev:codespaces:setup.');}
 if(settings?.publicOrigin!==origin||!/^dashboard_preview_[a-f0-9]{32}$/.test(settings.workspaceId??'')||settings.email!=='dashboard-developer@example.invalid')throw Error('Codespaces preview settings do not match this workspace. Rerun npm run dev:codespaces:setup.');
 return {
  env:{...standaloneCodespacesSettings(source),DASHBOARD_RELEASE_MODE:'BETA',DASHBOARD_BETA_WORKSPACE_IDS:settings.workspaceId},
  preload:[],
  loginUrl:origin+'/dashboard/app/login',
  email:settings.email
 };
}
