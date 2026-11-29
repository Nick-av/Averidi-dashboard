import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('account email delivery uses dedicated Resend settings and a canonical HTTPS Dashboard origin',()=>{
 const credentials=read('../src/server/local-credentials.ts');
 const config=read('../scripts/releases/host.mjs');
 assert.match(credentials,/DASHBOARD_EMAIL_API_KEY/);
 assert.match(credentials,/DASHBOARD_EMAIL_FROM/);
 assert.match(credentials,/DASHBOARD_PUBLIC_URL/);
 assert.match(credentials,/https:\/\/api\.resend\.com\/emails/);
 assert.match(credentials,/EMAIL_ORIGIN_MISMATCH/);
 assert.match(credentials,/AbortSignal\.timeout\(10000\)/);
 assert.match(config,/DASHBOARD_EMAIL_API_KEY/);
 assert.match(config,/DASHBOARD_EMAIL_FROM/);
});

test('verification, recovery and invitation mail have bounded, single-use lifecycles',()=>{
 const signup=read('../src/app/api/auth/signup/route.ts');
 const verify=read('../src/app/api/auth/verify/route.ts');
 const resend=read('../src/app/api/auth/resend-verification/route.ts');
 const reset=read('../src/app/api/auth/password-reset/route.ts');
 const invitations=read('../src/features/workspaces/invitations.ts');
 const invitationRoute=read('../src/app/api/workspaces/[workspaceId]/invitations/route.ts');
 assert.match(signup,/86400000/);
 assert.match(verify,/expiresAt<=new Date\(\)/);
 assert.match(verify,/consumedAt/);
 assert.match(resend,/rateLimit/);
 assert.match(resend,/updateMany[\s\S]*kind:'VERIFY'[\s\S]*consumedAt:new Date\(\)/);
 assert.match(reset,/1800000/);
 assert.match(reset,/kind:'RESET'/);
 assert.match(reset,/revokedAt:new Date\(\)/);
 assert.match(invitations,/7\*86400000/);
 assert.match(invitations,/invite\.expiresAt<=new Date\(\)/);
 assert.match(invitations,/normalizeEmail\(recipient\.email\)!==invite\.invitedEmail/);
 assert.match(invitationRoute,/sendWorkspaceInvitationEmail/);
});

test('production email runbook explicitly requires DNS, real mailbox and billing-notification acceptance',()=>{
 const doc=read('../docs/dashboard-email-production-acceptance.md');
 for(const term of ['SPF','DKIM','DMARC','mailbox delivery','subscription lifecycle','24-hour expiry','30-minute expiry','7-day expiry'])assert.ok(doc.includes(term),term);
 assert.match(doc,/does \*\*not\*\* yet send subscription lifecycle notification emails/);
});
