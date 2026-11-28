import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,scryptSync} from 'node:crypto';
import {hashPassword,verifyPassword,passwordHashNeedsUpgrade} from '../src/server/local-credentials';
import {dashboardDb} from '../src/server/db';
import {issueDashboardBrowserSession,verifyDashboardBrowserSession,rotateDashboardBrowserSession,revokeAllDashboardSessions,cleanupDashboardAuthentication} from '../src/server/browser-session';

test('locally owned password-account sessions rotate once, revoke and expire',async()=>{
 const oldSecret=process.env.DASHBOARD_SESSION_SECRET,oldVersion=process.env.DASHBOARD_SESSION_VERSION;
 const suffix=randomUUID(),issuer='dashboard-local',subject='local-'+suffix,externalSubject=issuer+'|'+subject;
 process.env.DASHBOARD_SESSION_SECRET='local-auth-lifecycle-test-secret-'.repeat(3);
 process.env.DASHBOARD_SESSION_VERSION='local-auth-test';
 const user=await dashboardDb.dashboardUser.create({data:{externalSubject,email:'lifecycle-'+suffix+'@example.test',emailVerifiedAt:new Date()}});
 try{
  const actor={userId:user.id,issuer,subject},token=await issueDashboardBrowserSession(actor);
  assert.deepEqual(await verifyDashboardBrowserSession(token),actor);
  const rotations=await Promise.all([rotateDashboardBrowserSession(token),rotateDashboardBrowserSession(token)]);
  assert.equal(rotations.filter(Boolean).length,1,'a local session may rotate only once');
  assert.equal(await verifyDashboardBrowserSession(token),null);
  const replacement=rotations.find(Boolean)!;
  assert.deepEqual(await verifyDashboardBrowserSession(replacement),actor);
  await revokeAllDashboardSessions(actor);
  assert.equal(await verifyDashboardBrowserSession(replacement),null);
  const expired=await issueDashboardBrowserSession(actor);
  await dashboardDb.dashboardSession.updateMany({where:{userId:user.id},data:{expiresAt:new Date(Date.now()-86400000)}});
  assert.equal(await verifyDashboardBrowserSession(expired),null);
  assert.ok((await cleanupDashboardAuthentication()).sessions>=1);
 }finally{
  await dashboardDb.dashboardUser.delete({where:{id:user.id}});
  if(oldSecret===undefined)delete process.env.DASHBOARD_SESSION_SECRET;else process.env.DASHBOARD_SESSION_SECRET=oldSecret;
  if(oldVersion===undefined)delete process.env.DASHBOARD_SESSION_VERSION;else process.env.DASHBOARD_SESSION_VERSION=oldVersion;
 }
});

test('password hashes use hardened scrypt and transparently upgrade existing accounts',async()=>{
 const password='Existing-account-password-123';
 const salt=randomBytes(16),legacyKey=scryptSync(password,salt,64);
 const legacy='scrypt$'+salt.toString('hex')+'$'+legacyKey.toString('hex');
 assert.equal(await verifyPassword(password,legacy),true);
 assert.equal(passwordHashNeedsUpgrade(legacy),true);
 const upgraded=await hashPassword(password);
 assert.match(upgraded,/^scrypt\\$65536\\$8\\$1\\$/);
 assert.equal(passwordHashNeedsUpgrade(upgraded),false);
 assert.equal(await verifyPassword(password,upgraded),true);
 assert.equal(await verifyPassword('incorrect',upgraded),false);
});
