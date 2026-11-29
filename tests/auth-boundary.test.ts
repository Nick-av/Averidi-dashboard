import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getAuthenticatedDashboardActor} from '../src/server/auth-boundary';
import {DASHBOARD_SESSION_COOKIE} from '../src/server/session-cookie';

test('missing, malformed or duplicate local sessions never authenticate via bearer tokens',async()=>{
 for(const cookie of [
  null,
  `${DASHBOARD_SESSION_COOKIE}=bad%20value`,
  `${DASHBOARD_SESSION_COOKIE}=one; ${DASHBOARD_SESSION_COOKIE}=two`,
  `${DASHBOARD_SESSION_COOKIE}=`,
  DASHBOARD_SESSION_COOKIE,
 ]){
  const headers=new Headers({authorization:'Bearer forged'});
  if(cookie!==null)headers.set('cookie',cookie);
  assert.equal(await getAuthenticatedDashboardActor(new Request('https://dashboard.example.test',{headers})),null);
 }
});
