import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const notifications = await tx.taskNotification.deleteMany();
    const auditLogs = await tx.auditLog.updateMany({
      where: { userId: { not: null } },
      data: { userId: null },
    });
    const calConnections = await tx.userCalendarConnection.deleteMany();
    const invites = await tx.workspaceInvite.deleteMany();
    const resetTokens = await tx.passwordResetToken.deleteMany();
    const succession = await tx.adminSuccessionRequest.deleteMany();
    const securityLogs = await tx.securityAuditLog.deleteMany();
    const dispatches = await tx.rippleDispatch.deleteMany();
    const users = await tx.user.deleteMany();
    const orgs = await tx.organization.deleteMany();

    const [projects, decisions, workItems, employees, teamProjects] = await Promise.all([
      tx.project.count(),
      tx.businessDecision.count(),
      tx.rippleWorkItem.count(),
      tx.rippleEmployee.count(),
      tx.teamProject.count(),
    ]);

    return {
      cleared: {
        users: users.count,
        organizations: orgs.count,
        invites: invites.count,
        resetTokens: resetTokens.count,
        successionRequests: succession.count,
        securityAuditLogs: securityLogs.count,
        dispatches: dispatches.count,
        calendarConnections: calConnections.count,
        taskNotifications: notifications.count,
        unlinkedAuditLogs: auditLogs.count,
      },
      preserved: {
        projects,
        decisions,
        workItems,
        employees,
        teamProjects,
      },
    };
  });

  console.log('Cleared auth/profile data:', result.cleared);
  console.log('Preserved workspace/dataset counts:', result.preserved);
}

main()
  .catch((err) => {
    console.error('Reset failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
