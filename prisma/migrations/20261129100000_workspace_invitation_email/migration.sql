ALTER TABLE "DashboardWorkspaceInvitation" ADD COLUMN "invitedEmail" TEXT;
CREATE INDEX "DashboardWorkspaceInvitation_workspaceId_invitedEmail_idx" ON "DashboardWorkspaceInvitation"("workspaceId","invitedEmail");
