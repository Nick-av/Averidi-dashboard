import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getAuthenticatedDashboardActor} from '../src/server/auth-boundary';
import {DASHBOARD_SESSION_COOKIE} from '../src/server/session-cookie';

test('missing, malformed or duplicate local sessions never authenticate via bearer tokens',async()=>{
 for(const headers of [
  {authorization:'Bearer forged'},
  {cookie:`${DASHBOARD_SESSION_COOKIE}=bad%20value`,authorization:'Bearer forged'},
  {cookie:`${DASHBOARD_SESSION_COOKIE}=one; ${DASHBOARD_SESSION_COOKIE}=two`,authorization:'Bearer forged'},
  {cookie:`${DASHBOARD_SESSION_COOKIE}=`,authorization:'Bearer forged'},
  {cookie:DASHBOARD_SESSION_COOKIE,authorization:'Bearer forged'},
 ]){
  assert.equal(await getAuthenticatedDashboardActor(new Request('https://dashboard.example.test',{headers})),null);
 }
});
