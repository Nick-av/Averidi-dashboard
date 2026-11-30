import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,X509Certificate,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import {chromium,webkit,type Browser,type BrowserContext} from 'playwright';
import {dashboardDb as db} from '../../src/server/db';
import {hashPassword} from '../../src/server/local-credentials';
import {DASHBOARD_SESSION_COOKIE} from '../../src/server/session-cookie';
const database=new URL(process.env.DASHBOARD_DATABASE_URL??'');
if(!['localhost','127.0.0.1'].includes(database.hostname)||decodeURIComponent(database.pathname)!=='/dashboard_test')throw Error('Authentication browser acceptance requires disposable loopback dashboard_test.');
function listen(server:http.Server|https.Server){return new Promise<number>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve((server.address() as {port:number}).port));});}
async function freePort(){const server=http.createServer();const port=await listen(server);await new Promise<void>(resolve=>server.close(()=>resolve()));return port;}
async function ready(port:number){for(let i=0;i<150;i++){try{if((await fetch('http://127.0.0.1:'+port+'/dashboard/app/api/health')).ok)return;}catch{}await new Promise(resolve=>setTimeout(resolve,200));}throw Error('Dashboard authentication fixture application did not start.');}
test('PWA-controlled Chromium login, session persistence, expiry, refresh, isolation and logout',{timeout:120000},async()=>{
 const id=randomUUID(),email='browser-'+id+'@example.test',password='Local-browser-test-password-123',secret=randomBytes(48).toString('hex');
 const contexts:BrowserContext[]=[];const children:ReturnType<typeof spawn>[]=[];
 let browser:Browser|undefined,proxy:https.Server|undefined,app:ReturnType<typeof spawn>|undefined;
 const cert=await readFile(process.env.DASHBOARD_TEST_TLS_CERT!),key=await readFile(process.env.DASHBOARD_TEST_TLS_KEY!);
 const appPort=await freePort();let userId:string|undefined;
 try{
  const user=await db.dashboardUser.create({data:{externalSubject:'dashboard-local|'+id,email,displayName:'Browser Test',passwordHash:await hashPassword(password),emailVerifiedAt:new Date()}});
  userId=user.id;
  const workerSource=await readFile(new URL('../../public/dashboard/app/sw.js',import.meta.url),'utf8');
  let workerRevision=1,workerRevisionTwoServed=0;
  proxy=https.createServer({cert,key},(req,res)=>{
   if(new URL(req.url??'/', 'https://localhost').pathname==='/dashboard/app/sw.js'){
    if(workerRevision===2)workerRevisionTwoServed++;
    res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-cache','Service-Worker-Allowed':'/dashboard/app/'});
    res.end(workerSource+'\\n/* PWA acceptance revision '+workerRevision+' */');return;
   }
   const upstream=http.request({hostname:'127.0.0.1',port:appPort,path:req.url,method:req.method,headers:req.headers},reply=>{res.writeHead(reply.statusCode??502,reply.headers);reply.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
  });
  const tlsPort=await listen(proxy),origin='https://localhost:'+tlsPort,base=origin+'/dashboard/app';
  const env:NodeJS.ProcessEnv={...process.env,CHECKPOINT_DISABLE:'1',NEXT_TELEMETRY_DISABLED:'1',DASHBOARD_PUBLIC_ORIGIN:origin,DASHBOARD_SESSION_SECRET:secret,DASHBOARD_SESSION_VERSION:'browser-test',DASHBOARD_WORKER_ENABLED:'false',DASHBOARD_EXTERNAL_INTEGRATIONS_ENABLED:'false',DASHBOARD_RELEASE_MODE:'GENERAL',DASHBOARD_BETA_WORKSPACE_IDS:''};
  delete env.DASHBOARD_MIGRATION_DATABASE_URL;
  app=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(appPort)],{env,stdio:['ignore','pipe','pipe']});children.push(app);app.stdout?.resume();app.stderr?.resume();await ready(appPort);
  const spki=createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
  browser=await chromium.launch({headless:true,...(process.env.DASHBOARD_BROWSER_EXECUTABLE?{executablePath:process.env.DASHBOARD_BROWSER_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage','--ignore-certificate-errors-spki-list='+spki]});
  const context=await browser.newContext({ignoreHTTPSErrors:false});contexts.push(context);
  const page=await context.newPage();page.setDefaultTimeout(20000);
  await page.goto(base+'/login');await page.getByRole('heading',{name:'Sign in to Averidi Dashboard'}).waitFor();
  const manifestHref=await page.locator('link[rel="manifest"]').getAttribute('href');assert.ok(manifestHref);
  const manifestResponse=await context.request.get(new URL(manifestHref!,origin).toString());assert.equal(manifestResponse.status(),200);
  const manifest=await manifestResponse.json() as {name?:string;short_name?:string;start_url?:string;scope?:string;display?:string;icons?:Array<{src:string}>};
  assert.equal(manifest.name,'Averidi Dashboard');assert.equal(manifest.short_name,'Averidi');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.display,'standalone');
  const icon=manifest.icons?.[0];assert.ok(icon);assert.equal((await context.request.get(new URL(icon.src,new URL(manifestHref!,origin)).toString())).status(),200);
  await page.getByRole('button',{name:'How to install'}).waitFor();
  await page.evaluate(()=>{
   const event=new Event('beforeinstallprompt',{cancelable:true}) as Event&{prompt?:()=>Promise<void>;userChoice?:Promise<{outcome:'accepted'|'dismissed';platform:string}>};
   event.prompt=async()=>{(window as Window&{__pwaPromptCalled?:boolean}).__pwaPromptCalled=true;};
   event.userChoice=Promise.resolve({outcome:'accepted',platform:'web'});window.dispatchEvent(event);
  });
  await page.getByRole('button',{name:'Install app',exact:true}).click();
  await page.waitForFunction(()=>Boolean((window as Window&{__pwaPromptCalled?:boolean}).__pwaPromptCalled));
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  await page.locator('aside[aria-label="Install Averidi Dashboard"]').waitFor({state:'detached'});
  const workerScope=await page.evaluate(async()=> (await navigator.serviceWorker.ready).scope);
  assert.equal(workerScope,base+'/');
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(base+'/workspaces');
  assert.ok(await page.evaluate(()=>Boolean(navigator.serviceWorker.controller)),'Dashboard route must remain controlled by its scoped PWA worker');
  const cookie=(await context.cookies()).find(c=>c.name===DASHBOARD_SESSION_COOKIE);
  assert.ok(cookie);assert.ok(cookie.httpOnly&&cookie.secure);assert.equal(cookie.path,'/dashboard/app');assert.equal(cookie.sameSite,'Lax');assert.equal(cookie.domain,'localhost');
  assert.ok(!(await context.cookies(origin+'/')).some(c=>c.name===DASHBOARD_SESSION_COOKIE),'Dashboard session must not reach website root');
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),200);
  await page.reload();await page.waitForURL(base+'/workspaces');
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),200,'authenticated session must persist across PWA reloads');
  const cachedPaths=await page.evaluate(async()=>{const names=await caches.keys();const requests=await Promise.all(names.map(async name=>(await caches.open(name)).keys()));return requests.flat().map(request=>new URL(request.url).pathname);});
  assert.ok(cachedPaths.every(path=>!path.includes('/api/')),'PWA cache must not contain authentication or other API responses');
  workerRevision=2;
  await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();if(!registration)throw Error('PWA registration missing');await registration.update();});
  await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
  assert.ok(workerRevisionTwoServed>0,'changed service-worker source must be fetched');
  page.once('dialog',dialog=>void dialog.accept());
  const updatedPageLoad=page.waitForEvent('load');
  await page.getByRole('button',{name:'Update now',exact:true}).click();
  await updatedPageLoad;
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  assert.ok(await page.evaluate(async()=>Boolean((await navigator.serviceWorker.ready).active)),'new service worker must activate before reload completes');
  await context.setOffline(true);
  await page.goto(base+'/workspaces');
  await page.getByText('needs a connection to load your account and workspace data',{exact:false}).waitFor();
  await context.setOffline(false);
  await page.goto(base+'/workspaces');
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  const isolated=await browser.newContext({ignoreHTTPSErrors:false});contexts.push(isolated);
  assert.equal((await isolated.request.get(base+'/api/auth/me')).status(),401);
  assert.equal((await isolated.request.get(base+'/api/auth/me',{headers:{authorization:'Bearer forged'}})).status(),401,'bearer tokens must not authenticate a PWA session');
  assert.equal((await context.request.post(base+'/api/auth/refresh',{headers:{origin:'https://untrusted.example'}})).status(),403);
  assert.equal((await context.request.post(base+'/api/auth/refresh',{headers:{origin}})).status(),200);
  const renewedCookie=(await context.cookies()).find(c=>c.name===DASHBOARD_SESSION_COOKIE);
  assert.ok(renewedCookie);assert.notEqual(renewedCookie.value,cookie.value);
  assert.equal((await isolated.request.get(base+'/api/auth/me',{headers:{cookie:DASHBOARD_SESSION_COOKIE+'='+cookie.value}})).status(),401);
  await page.reload();await page.waitForURL(base+'/workspaces');
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),200,'rotated session must persist across PWA reloads');
  const claims=JSON.parse(Buffer.from(renewedCookie.value.split('.')[1],'base64url').toString('utf8')) as {jti?:string};
  assert.ok(claims.jti);
  const expired=await db.dashboardSession.updateMany({where:{id:claims.jti,userId,revokedAt:null},data:{expiresAt:new Date(Date.now()-1000)}});
  assert.equal(expired.count,1);
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),401,'expired database session must be rejected inside the PWA');
  assert.equal((await context.request.post(base+'/api/auth/refresh',{headers:{origin}})).status(),401,'expired session must not be renewed');
  await page.goto(base+'/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(base+'/workspaces');
  assert.equal((await context.request.post(base+'/api/auth/logout-all',{headers:{origin}})).status(),200);
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),401);
  await page.goto(base+'/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(base+'/workspaces');
  assert.equal((await context.request.post(base+'/api/auth/logout',{headers:{origin}})).status(),200);
  assert.equal((await context.request.get(base+'/api/auth/me')).status(),401);
  const safariBrowser=await webkit.launch({headless:true});
  try{
   const safariContext=await safariBrowser.newContext({ignoreHTTPSErrors:false,userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'});
   const safariPage=await safariContext.newPage();safariPage.setDefaultTimeout(20000);
   await safariPage.goto(base+'/login');await safariPage.getByRole('heading',{name:'Sign in to Averidi Dashboard'}).waitFor();
   const safariManifestHref=await safariPage.locator('link[rel="manifest"]').getAttribute('href');assert.ok(safariManifestHref);
   assert.equal((await safariContext.request.get(new URL(safariManifestHref!,origin).toString())).status(),200);
   await safariPage.getByRole('button',{name:'How to install'}).click();
   await safariPage.getByText('choose File, then Add to Dock',{exact:false}).waitFor();
   const safariScope=await safariPage.evaluate(async()=> (await navigator.serviceWorker.ready).scope);assert.equal(safariScope,base+'/');
   await safariBrowser.close();
  }catch(error){await safariBrowser.close();throw error;}
  console.log('PASS: Chromium PWA manifest/icon, installation prompt, service-worker update/reload, offline fallback/reconnect, login, session persistence/rotation/expiry, CSRF, isolation and logout.');
  console.log('PASS: desktop Safari/WebKit manifest, scoped service worker and Add to Dock installation guidance.');
 }finally{
  if(browser)await browser.close();
  for(const child of children.reverse())if(child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);if(child.exitCode===null)child.kill('SIGKILL');}
  const activeProxy=proxy;if(activeProxy){activeProxy.closeAllConnections();await new Promise<void>(resolve=>activeProxy.close(()=>resolve()));}
  if(userId)await db.dashboardUser.deleteMany({where:{id:userId}});await db.$disconnect();
 }
});
