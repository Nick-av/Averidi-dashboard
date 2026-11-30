
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
test('workspace invitations are addressed, emailed and tied to a verified recipient email',()=>{
 const service=read('../src/features/workspaces/invitations.ts');
 assert.match(service,/invitedEmail/);assert.match(service,/normalizeEmail\(recipient\.email\)!==invite\.invitedEmail/);assert.match(service,/!recipient\?\.emailVerifiedAt/);
 const route=read('../src/app/api/workspaces/[workspaceId]/invitations/route.ts');
 assert.match(route,/sendWorkspaceInvitationEmail/);assert.match(route,/INVITATION_EMAIL_UNAVAILABLE/);assert.match(route,/revokeWorkspaceInvitation/);
 const mail=read('../src/server/local-credentials.ts');assert.match(mail,/sendWorkspaceInvitationEmail/);assert.match(mail,/seven days/);
});
test('workspace invitation management collects email and displays invitation lifecycle states',()=>{
 const page=read('../src/app/workspaces/[workspaceId]/members/page.tsx');
 assert.match(page,/type="email"/);assert.match(page,/Send invitation/);
 for(const status of ['Pending','Accepted','Expired','Revoked'])assert.match(page,new RegExp(status));
 assert.match(page,/Revoke this invitation/);
 const accept=read('../src/app/invitations/accept/page.tsx');assert.match(accept,/Accept invitation/);assert.match(accept,/verified email address/);assert.match(accept,/\/api\/invitations\/accept/);
});
test('workspace invitation schema stores the intended recipient address',()=>{
 const schema=read('../prisma/schema.prisma'),model=schema.slice(schema.indexOf('model DashboardWorkspaceInvitation'),schema.indexOf('model DashboardSubscription'));
 assert.match(model,/invitedEmail\s+String\?/);
});

test('invitation signup preserves the secure return destination through verification and login',()=>{
 const accept=read('../src/app/invitations/accept/page.tsx');
 assert.match(accept,/signupHref=.*invitations\/accept\?token=/);
 const signup=read('../src/app/signup/page.tsx');
 assert.match(signup,/get\('next'\)/);assert.match(signup,/JSON\.stringify\(\{name,email,password,next\}\)/);assert.match(signup,/JSON\.stringify\(\{email,next\}\)/);assert.match(signup,/loginHref/);
 const signupRoute=read('../src/app/api/auth/signup/route.ts');
 assert.match(signupRoute,/safeInvitationReturnPath\(body\.next\)/);assert.match(signupRoute,/sendCredentialEmail\(request,email,'verify',token,next\)/);
 const credentials=read('../src/server/local-credentials.ts');
 assert.match(credentials,/safeInvitationReturnPath/);assert.match(credentials,/url\.searchParams\.set\('next',returnTo\)/);
 const verify=read('../src/app/verify/page.tsx');
 assert.match(verify,/get\('next'\)/);assert.match(verify,/loginHref/);
 const login=read('../src/app/login/page.tsx');
 assert.match(login,/signupHref/);assert.match(login,/JSON\.stringify\(\{email,next\}\)/);
 const resend=read('../src/app/api/auth/resend-verification/route.ts');
 assert.match(resend,/safeInvitationReturnPath\(body\?\.next\)/);assert.match(resend,/sendCredentialEmail\(request,email,'verify',token,next\)/);
});
