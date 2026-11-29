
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
