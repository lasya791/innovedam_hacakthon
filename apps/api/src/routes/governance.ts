import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { AppRole, AppRoleSchema } from '@nexus/shared';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  clearFailedLoginAttempts,
  getClientIp,
  getFirewallSnapshot,
  payloadFirewall,
  recordSecurityEvent,
} from '../middleware/firewall';
import { createPasswordResetToken } from '../services/authRecovery';

export const governanceRouter = Router();

governanceRouter.use(requireAuth);
governanceRouter.use(payloadFirewall);
governanceRouter.use(requireRole('ADMIN', 'MANAGER', 'TEAM_LEAD'));

const BASELINE_TEAMS = [
  'Product',
  'Engineering',
  'Design',
  'Marketing',
  'Sales',
  'Finance',
  'Legal',
  'Security',
  'Support',
  'Operations',
];

async function ensureOrgTeamsSynced() {
  const empTeams = await prisma.rippleEmployee.findMany({
    select: { team: true },
    distinct: ['team'],
  });
  const names = new Set<string>(BASELINE_TEAMS);
  for (const e of empTeams) {
    if (e.team) names.add(e.team);
  }
  await prisma.orgTeam.createMany({
    data: Array.from(names).map((name) => ({ name })),
    skipDuplicates: true,
  });
  return prisma.orgTeam.findMany({ orderBy: { name: 'asc' } });
}

function getAuthorizedTeamsForActor(params: {
  actorUserId: string;
  actorRole: AppRole;
  actorTeam?: string | null;
  actorSupervisedTeams?: string[];
  orgTeams: Array<{ name: string; parentTeamName: string | null; leadUserId: string | null }>;
}): Set<string> | null {
  const { actorUserId, actorRole, actorTeam, actorSupervisedTeams, orgTeams } = params;
  if (actorRole === 'ADMIN') return null; // null = unrestricted across all teams

  const childrenByParent = new Map<string, string[]>();
  for (const t of orgTeams) {
    if (t.parentTeamName) {
      const list = childrenByParent.get(t.parentTeamName) ?? [];
      list.push(t.name);
      childrenByParent.set(t.parentTeamName, list);
    }
  }

  const seeds = new Set<string>();
  if (actorTeam) seeds.add(actorTeam);
  for (const st of actorSupervisedTeams ?? []) {
    if (st) seeds.add(st);
  }
  for (const t of orgTeams) {
    if (t.leadUserId === actorUserId) seeds.add(t.name);
  }

  const allowed = new Set<string>();
  const queue = Array.from(seeds);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (allowed.has(current)) continue;
    allowed.add(current);
    for (const child of childrenByParent.get(current) ?? []) {
      if (!allowed.has(child)) queue.push(child);
    }
  }
  return allowed;
}

function wouldCreateCycle(
  orgTeams: Array<{ name: string; parentTeamName: string | null }>,
  teamName: string,
  candidateParent: string | null
): boolean {
  if (!candidateParent) return false;
  if (candidateParent === teamName) return true;
  const parentOf = new Map(orgTeams.map((t) => [t.name, t.parentTeamName]));
  let cursor: string | null | undefined = candidateParent;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === teamName) return true;
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = parentOf.get(cursor);
  }
  return false;
}

function assignableRolesForActor(actorRole: AppRole): AppRole[] {
  if (actorRole === 'ADMIN') return ['ADMIN', 'MANAGER', 'TEAM_LEAD', 'STAFF', 'EXTERNAL'];
  if (actorRole === 'MANAGER') return ['TEAM_LEAD', 'STAFF', 'EXTERNAL'];
  if (actorRole === 'TEAM_LEAD') return ['STAFF', 'EXTERNAL'];
  return [];
}

function canManageTarget(params: {
  actorRole: AppRole;
  authorizedTeams: Set<string> | null;
  targetRole: AppRole;
  targetTeam?: string | null;
}): boolean {
  const { actorRole, authorizedTeams, targetRole, targetTeam } = params;
  if (actorRole === 'ADMIN') return true;
  if (!authorizedTeams || !targetTeam || !authorizedTeams.has(targetTeam)) return false;
  if (actorRole === 'MANAGER') {
    return targetRole === 'TEAM_LEAD' || targetRole === 'STAFF' || targetRole === 'EXTERNAL';
  }
  if (actorRole === 'TEAM_LEAD') {
    return targetRole === 'STAFF' || targetRole === 'EXTERNAL';
  }
  return false;
}

governanceRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const actor = req.user!;
    const isAdmin = actor.appRole === 'ADMIN';
    const orgFilter = { organizationId: actor.organizationId ?? null };
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });
    const allowedTeamList = authorizedTeams
      ? Array.from(authorizedTeams).sort()
      : orgTeams.map((t) => t.name);

    const teamFilter = authorizedTeams ? { team: { in: allowedTeamList } } : {};

    const [users, invites, employees, openWorkItems, successionRequests, auditLogs, orgRecord] =
      await Promise.all([
        prisma.user.findMany({
          where: { ...orgFilter, ...teamFilter },
          orderBy: [{ accountStatus: 'asc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            email: true,
            name: true,
            appRole: true,
            requestedRole: true,
            accountStatus: true,
            organizationId: true,
            organizationName: true,
            team: true,
            supervisedTeams: true,
            personId: true,
            tokenVersion: true,
            createdAt: true,
          },
        }),
        prisma.workspaceInvite.findMany({
          where: { ...orgFilter, ...teamFilter },
          orderBy: { createdAt: 'desc' },
          take: 40,
        }),
        prisma.rippleEmployee.findMany({
          orderBy: { employeeId: 'asc' },
        }),
        prisma.rippleWorkItem.findMany({
          where: { status: 'Open' },
          select: { workId: true, ownerId: true, deliverable: true, team: true },
        }),
        prisma.adminSuccessionRequest.findMany({
          where: orgFilter,
          orderBy: { createdAt: 'desc' },
          take: 15,
        }),
        prisma.securityAuditLog.findMany({
          where: { ...orgFilter, ...teamFilter },
          orderBy: { createdAt: 'desc' },
          take: 40,
        }),
        actor.organizationId
          ? prisma.organization.findUnique({ where: { id: actor.organizationId } })
          : Promise.resolve(null),
      ]);

    const openWorkByOwner: Record<string, number> = {};
    for (const w of openWorkItems) {
      openWorkByOwner[w.ownerId] = (openWorkByOwner[w.ownerId] ?? 0) + 1;
    }

    const boundPersonIds = new Set(
      users.map((u) => u.personId).filter((pid): pid is string => Boolean(pid))
    );
    const scopedEmployees = authorizedTeams
      ? employees.filter((e) => authorizedTeams.has(e.team))
      : employees;

    const successionCandidates =
      actor.appRole === 'ADMIN' || actor.appRole === 'MANAGER'
        ? await prisma.user.findMany({
            where: {
              ...orgFilter,
              accountStatus: 'ACTIVE',
              id: { not: actor.userId },
              appRole: { in: ['MANAGER', 'TEAM_LEAD', 'ADMIN'] },
            },
            select: {
              id: true,
              name: true,
              email: true,
              appRole: true,
              team: true,
              personId: true,
            },
          })
        : [];

    res.json({
      organizationId: actor.organizationId ?? null,
      organizationName: actor.organizationName ?? null,
      organization: orgRecord
        ? {
            id: orgRecord.id,
            name: orgRecord.name,
            slug: orgRecord.slug,
            requireApproval: orgRecord.requireApproval,
          }
        : null,
      clusterScope: isAdmin ? 'ALL_TEAMS' : allowedTeamList.join(', ') || actor.team || 'None',
      authorizedTeams: allowedTeamList,
      teams: orgTeams,
      assignableRoles: assignableRolesForActor(actor.appRole),
      pendingUsers: users.filter((u) => u.accountStatus === 'PENDING'),
      users: users.filter((u) => u.accountStatus !== 'PENDING'),
      invites,
      employees: scopedEmployees.map((e) => ({
        ...e,
        alreadyBound: boundPersonIds.has(e.employeeId),
        openDeliverablesCount: openWorkByOwner[e.employeeId] ?? 0,
      })),
      openWorkByOwner,
      successionCandidates,
      successionRequests,
      auditLogs,
      firewall: getFirewallSnapshot(),
    });
  })
);

// Create Team or Sub-Team (Admin configures anywhere; Manager/Lead can create sub-teams under their own cluster)
governanceRouter.post(
  '/teams',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(48),
        parentTeamName: z.string().trim().nullable().optional(),
        leadUserId: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const actor = req.user!;
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });

    const { name, parentTeamName, leadUserId } = parsed.data;
    if (orgTeams.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: `Team "${name}" already exists.` });
      return;
    }

    const effectiveParent =
      actor.appRole === 'ADMIN'
        ? parentTeamName || null
        : parentTeamName || actor.team || null;

    if (actor.appRole !== 'ADMIN') {
      if (!effectiveParent || !authorizedTeams?.has(effectiveParent)) {
        res.status(403).json({
          error: `${actor.appRole} can only create sub-teams nested under teams you already lead (${Array.from(authorizedTeams ?? []).join(', ')}).`,
        });
        return;
      }
    }

    if (effectiveParent && !orgTeams.some((t) => t.name === effectiveParent)) {
      res.status(400).json({ error: `Parent team "${effectiveParent}" does not exist.` });
      return;
    }

    const finalLeadUserId =
      actor.appRole === 'ADMIN' ? leadUserId || null : leadUserId || actor.userId;

    const created = await prisma.$transaction(async (tx) => {
      const teamRow = await tx.orgTeam.create({
        data: {
          name,
          parentTeamName: effectiveParent,
          leadUserId: finalLeadUserId,
          createdById: actor.userId,
        },
      });

      if (finalLeadUserId) {
        const leadUser = await tx.user.findUnique({ where: { id: finalLeadUserId } });
        if (leadUser && !leadUser.supervisedTeams.includes(name)) {
          await tx.user.update({
            where: { id: finalLeadUserId },
            data: { supervisedTeams: { push: name } },
          });
        }
      }
      return teamRow;
    });

    void recordSecurityEvent({
      eventType: 'TEAM_CREATED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team: name,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Created team "${name}"${effectiveParent ? ` under parent "${effectiveParent}"` : ' (top-level)'}`,
    });

    res.status(201).json({ team: created });
  })
);

// Admin edits team hierarchy (re-parent / set manager or lead owner)
governanceRouter.patch(
  '/teams/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        parentTeamName: z.string().nullable().optional(),
        leadUserId: z.string().nullable().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const orgTeams = await ensureOrgTeamsSynced();
    const target = orgTeams.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Team not found' });
      return;
    }

    const nextParent =
      parsed.data.parentTeamName !== undefined ? parsed.data.parentTeamName || null : target.parentTeamName;

    if (wouldCreateCycle(orgTeams, target.name, nextParent)) {
      res.status(400).json({ error: 'Invalid hierarchy: parent assignment would create a circular loop.' });
      return;
    }

    const updated = await prisma.orgTeam.update({
      where: { id },
      data: {
        ...(parsed.data.parentTeamName !== undefined ? { parentTeamName: nextParent } : {}),
        ...(parsed.data.leadUserId !== undefined ? { leadUserId: parsed.data.leadUserId || null } : {}),
      },
    });

    void recordSecurityEvent({
      eventType: 'TEAM_HIERARCHY_UPDATED',
      actorEmail: req.user!.email,
      actorRole: 'ADMIN',
      team: updated.name,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Updated team "${updated.name}" parent -> ${updated.parentTeamName || 'TOP_LEVEL'}`,
    });

    res.json({ team: updated });
  })
);

governanceRouter.delete(
  '/teams/:id',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const target = await prisma.orgTeam.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: 'Team not found' });
      return;
    }
    await prisma.$transaction(async (tx) => {
      // Re-parent direct children to target's parent so hierarchy stays intact
      await tx.orgTeam.updateMany({
        where: { parentTeamName: target.name },
        data: { parentTeamName: target.parentTeamName },
      });
      await tx.orgTeam.delete({ where: { id } });
    });
    res.json({ deleted: target.name });
  })
);

// Create a single-use clustered Email Invite across any authorized team or sub-team
governanceRouter.post(
  '/invites',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        team: z.string().min(1),
        appRole: AppRoleSchema,
        personId: z.string().optional().nullable(),
        expiresInHours: z.number().int().min(1).max(720).default(72),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const actor = req.user!;
    const { team, appRole, personId, expiresInHours } = parsed.data;
    const email = parsed.data.email.trim().toLowerCase();

    const allowed = assignableRolesForActor(actor.appRole);
    if (!allowed.includes(appRole)) {
      res.status(403).json({
        error: `${actor.appRole} cannot issue invites for role ${appRole}. Allowed: ${allowed.join(', ')}`,
      });
      return;
    }

    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });

    if (authorizedTeams && !authorizedTeams.has(team)) {
      res.status(403).json({
        error: `${actor.appRole} can only invite members into teams under their authority (${Array.from(authorizedTeams).join(', ')}).`,
      });
      return;
    }

    const prefix = team.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X') || 'ONE';
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const code = `${prefix}-${suffix}`;
    const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000);

    const invite = await prisma.workspaceInvite.create({
      data: {
        code,
        email,
        team,
        organizationId: actor.organizationId ?? null,
        organizationName: actor.organizationName ?? null,
        appRole,
        personId: personId || null,
        createdById: actor.userId,
        createdByName: actor.name,
        expiresAt,
      },
    });

    void recordSecurityEvent({
      organizationId: actor.organizationId ?? null,
      eventType: 'INVITE_CREATED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Invited ${email} to ${team} as ${appRole} (code ${code}${personId ? `, bound ${personId}` : ''})`,
    });

    const signupPath = `/auth?mode=signup&invite=${encodeURIComponent(code)}&email=${encodeURIComponent(email)}`;
    res.status(201).json({
      invite,
      emailPreview: {
        to: email,
        subject: `[OneStop] You're invited to join the ${team} cluster as ${appRole}`,
        inviteCode: code,
        signupPath,
        body: `Hi,\n\n${actor.name} (${actor.appRole}) has invited you to join OneStop under the ${team} cluster as ${appRole}${personId ? ` (Employee ID: ${personId})` : ''}.\n\nUse Invite Code: ${code}\nDirect link: ${signupPath}\nExpires: ${expiresAt.toISOString()}`,
      },
    });
  })
);

governanceRouter.delete(
  '/invites/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const invite = await prisma.workspaceInvite.findUnique({ where: { id } });
    if (!invite) {
      res.status(404).json({ error: 'Invite not found' });
      return;
    }
    if ((invite.organizationId ?? null) !== (req.user!.organizationId ?? null)) {
      res.status(403).json({ error: 'Cannot revoke invites outside your organization' });
      return;
    }
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: req.user!.userId,
      actorRole: req.user!.appRole,
      actorTeam: req.user!.team,
      actorSupervisedTeams: req.user!.supervisedTeams,
      orgTeams,
    });
    if (authorizedTeams && !authorizedTeams.has(invite.team)) {
      res.status(403).json({ error: 'Cannot revoke invites outside your cluster authority' });
      return;
    }
    const updated = await prisma.workspaceInvite.update({
      where: { id },
      data: { revoked: true },
    });
    res.json({ invite: updated });
  })
);

// Approve a PENDING user inside any team or sub-team under the caller's hierarchy
governanceRouter.post(
  '/users/:id/approve',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        appRole: AppRoleSchema.optional(),
        team: z.string().optional(),
        personId: z.string().optional().nullable(),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const actor = req.user!;
    if ((target.organizationId ?? null) !== (actor.organizationId ?? null)) {
      res.status(403).json({ error: 'Target user belongs to another organization.' });
      return;
    }
    const finalTeam = parsed.data.team ?? target.team ?? 'Product';
    const finalRole = parsed.data.appRole ?? (target.requestedRole as AppRole) ?? 'STAFF';

    const allowed = assignableRolesForActor(actor.appRole);
    const grantedRole: AppRole = allowed.includes(finalRole) ? finalRole : 'STAFF';

    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });

    if (
      !canManageTarget({
        actorRole: actor.appRole,
        authorizedTeams,
        targetRole: grantedRole,
        targetTeam: finalTeam,
      })
    ) {
      res.status(403).json({
        error: `${actor.appRole} can only approve ${allowed.join(', ')} inside authorized teams (${Array.from(authorizedTeams ?? []).join(', ')}).`,
      });
      return;
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        accountStatus: 'ACTIVE',
        appRole: grantedRole,
        team: finalTeam,
        ...(parsed.data.personId !== undefined ? { personId: parsed.data.personId || null } : {}),
        approvedById: actor.userId,
      },
      select: {
        id: true,
        email: true,
        name: true,
        appRole: true,
        accountStatus: true,
        team: true,
        supervisedTeams: true,
        personId: true,
      },
    });

    void recordSecurityEvent({
      eventType: 'USER_APPROVED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team: finalTeam,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Approved ${updated.email} as ${grantedRole} in ${finalTeam}${updated.personId ? ` (${updated.personId})` : ''}`,
    });

    res.json({ user: updated });
  })
);

governanceRouter.post(
  '/users/:id/reject',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const actor = req.user!;
    if ((target.organizationId ?? null) !== (actor.organizationId ?? null)) {
      res.status(403).json({ error: 'Cannot reject users outside your organization.' });
      return;
    }
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });

    if (
      !canManageTarget({
        actorRole: actor.appRole,
        authorizedTeams,
        targetRole: target.appRole as AppRole,
        targetTeam: target.team,
      })
    ) {
      res.status(403).json({ error: 'Cannot reject users outside your cluster scope' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { accountStatus: 'OFFBOARDED', tokenVersion: { increment: 1 } },
      select: { id: true, email: true, accountStatus: true },
    });

    void recordSecurityEvent({
      eventType: 'USER_REJECTED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team: target.team,
      ipAddress: getClientIp(req),
      severity: 'WARN',
      detail: `Rejected pending access request for ${target.email}`,
    });

    res.json({ user: updated });
  })
);

// Update role/team/supervisedTeams/status, revoke sessions, or offboard with Open Deliverable Handoff
governanceRouter.patch(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        appRole: AppRoleSchema.optional(),
        team: z.string().optional(),
        supervisedTeams: z.array(z.string().min(1)).optional(),
        personId: z.string().nullable().optional(),
        accountStatus: z.enum(['ACTIVE', 'SUSPENDED', 'OFFBOARDED']).optional(),
        reassignToPersonId: z.string().optional(),
        revokeSessions: z.boolean().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const actor = req.user!;
    if ((target.organizationId ?? null) !== (actor.organizationId ?? null)) {
      res.status(403).json({ error: 'Cannot reject users outside your organization.' });
      return;
    }
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });

    if (
      !canManageTarget({
        actorRole: actor.appRole,
        authorizedTeams,
        targetRole: target.appRole as AppRole,
        targetTeam: target.team,
      })
    ) {
      res.status(403).json({ error: 'Target user is outside your cluster authority' });
      return;
    }

    if (parsed.data.supervisedTeams && actor.appRole !== 'ADMIN') {
      const illegal = parsed.data.supervisedTeams.filter((t) => !authorizedTeams?.has(t));
      if (illegal.length > 0) {
        res.status(403).json({
          error: `Cannot assign teams outside your authority (${illegal.join(', ')})`,
        });
        return;
      }
    }

    const nextRole = parsed.data.appRole ?? (target.appRole as AppRole);
    const allowed = assignableRolesForActor(actor.appRole);
    if (parsed.data.appRole && !allowed.includes(parsed.data.appRole)) {
      res.status(403).json({ error: `Cannot assign role ${parsed.data.appRole}` });
      return;
    }

    const nextStatus = parsed.data.accountStatus ?? target.accountStatus;

    if (
      target.appRole === 'ADMIN' &&
      (nextRole !== 'ADMIN' || nextStatus !== 'ACTIVE')
    ) {
      const activeAdmins = await prisma.user.count({
        where: {
          organizationId: target.organizationId ?? null,
          appRole: 'ADMIN',
          accountStatus: 'ACTIVE',
          id: { not: target.id },
        },
      });
      if (activeAdmins === 0) {
        res.status(400).json({
          error:
            'Last-Admin Guard: Cannot demote or offboard the sole active Admin. Use Admin Succession Transfer first.',
        });
        return;
      }
    }

    const shouldBumpToken =
      Boolean(parsed.data.revokeSessions) ||
      nextRole !== target.appRole ||
      nextStatus !== 'ACTIVE';

    const result = await prisma.$transaction(async (tx) => {
      let reassignedCount = 0;
      if (
        (nextStatus === 'OFFBOARDED' || nextStatus === 'SUSPENDED') &&
        target.personId &&
        parsed.data.reassignToPersonId
      ) {
        const moved = await tx.rippleWorkItem.updateMany({
          where: { ownerId: target.personId, status: 'Open' },
          data: { ownerId: parsed.data.reassignToPersonId },
        });
        reassignedCount = moved.count;
      }

      const user = await tx.user.update({
        where: { id },
        data: {
          appRole: nextRole,
          ...(parsed.data.team !== undefined ? { team: parsed.data.team } : {}),
          ...(parsed.data.supervisedTeams !== undefined
            ? { supervisedTeams: Array.from(new Set(parsed.data.supervisedTeams)) }
            : {}),
          ...(parsed.data.personId !== undefined ? { personId: parsed.data.personId } : {}),
          accountStatus: nextStatus,
          ...(shouldBumpToken ? { tokenVersion: { increment: 1 } } : {}),
        },
        select: {
          id: true,
          email: true,
          name: true,
          appRole: true,
          accountStatus: true,
          team: true,
          supervisedTeams: true,
          personId: true,
          tokenVersion: true,
        },
      });
      return { user, reassignedCount };
    });

    void recordSecurityEvent({
      organizationId: actor.organizationId ?? null,
      eventType: nextStatus === 'OFFBOARDED' ? 'USER_OFFBOARDED' : 'USER_UPDATED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team: result.user.team,
      ipAddress: getClientIp(req),
      severity: nextStatus === 'ACTIVE' ? 'INFO' : 'WARN',
      detail: `Updated ${result.user.email} -> role=${result.user.appRole}, status=${result.user.accountStatus}${parsed.data.supervisedTeams ? `, supervised=[${result.user.supervisedTeams.join(', ')}]` : ''}${result.reassignedCount ? `, handed off ${result.reassignedCount} open items` : ''}`,
    });

    res.json(result);
  })
);

// Update organization onboarding policy (Open Instant Join vs Admin Approval Required)
governanceRouter.patch(
  '/organization',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        requireApproval: z.boolean(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.user!.organizationId) {
      res.status(400).json({ error: 'Legacy workspace without an Organization record cannot toggle org policy.' });
      return;
    }
    const updated = await prisma.organization.update({
      where: { id: req.user!.organizationId },
      data: { requireApproval: parsed.data.requireApproval },
    });
    void recordSecurityEvent({
      organizationId: updated.id,
      eventType: 'ORG_POLICY_UPDATED',
      actorEmail: req.user!.email,
      actorRole: 'ADMIN',
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Updated onboarding policy: requireApproval=${updated.requireApproval}`,
    });
    res.json({ organization: updated });
  })
);

// Admin / Manager issues a one-time 15-minute password reset link for a teammate in their organization
governanceRouter.post(
  '/users/:id/reset-link',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const actor = req.user!;
    if ((target.organizationId ?? null) !== (actor.organizationId ?? null)) {
      res.status(403).json({ error: 'Target user belongs to another organization.' });
      return;
    }
    const orgTeams = await ensureOrgTeamsSynced();
    const authorizedTeams = getAuthorizedTeamsForActor({
      actorUserId: actor.userId,
      actorRole: actor.appRole,
      actorTeam: actor.team,
      actorSupervisedTeams: actor.supervisedTeams,
      orgTeams,
    });
    if (
      !canManageTarget({
        actorRole: actor.appRole,
        authorizedTeams,
        targetRole: target.appRole as AppRole,
        targetTeam: target.team,
      })
    ) {
      res.status(403).json({ error: 'Target user is outside your cluster authority' });
      return;
    }

    const { rawToken, expiresAt } = await createPasswordResetToken(target.id, 15);
    clearFailedLoginAttempts(target.email);

    void recordSecurityEvent({
      organizationId: actor.organizationId ?? null,
      eventType: 'ADMIN_RESET_LINK_ISSUED',
      actorEmail: actor.email,
      actorRole: actor.appRole,
      team: target.team,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: `Issued 15-minute credential reset link for ${target.email}`,
    });

    res.json({
      resetPath: `/auth?mode=reset&token=${encodeURIComponent(rawToken)}`,
      expiresAt,
      email: target.email,
    });
  })
);

// Direct Admin Succession Handover
governanceRouter.post(
  '/succession/transfer',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        successorUserId: z.string().min(1),
        outgoingStatus: z
          .enum(['DOWNGRADE_MANAGER', 'DOWNGRADE_STAFF', 'OFFBOARDED'])
          .default('DOWNGRADE_MANAGER'),
        reassignToPersonId: z.string().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const actor = req.user!;
    const { successorUserId, outgoingStatus, reassignToPersonId } = parsed.data;
    if (successorUserId === actor.userId) {
      res.status(400).json({ error: 'Choose another team member as your successor.' });
      return;
    }

    const successor = await prisma.user.findUnique({ where: { id: successorUserId } });
    if (
      !successor ||
      successor.accountStatus !== 'ACTIVE' ||
      (successor.organizationId ?? null) !== (actor.organizationId ?? null)
    ) {
      res.status(404).json({ error: 'Selected successor must be an ACTIVE user in your organization.' });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const promoted = await tx.user.update({
        where: { id: successor.id },
        data: {
          appRole: 'ADMIN',
          tokenVersion: { increment: 1 },
        },
        select: { id: true, email: true, name: true, appRole: true, team: true },
      });

      let reassignedCount = 0;
      if (outgoingStatus === 'OFFBOARDED' && actor.personId && reassignToPersonId) {
        const moved = await tx.rippleWorkItem.updateMany({
          where: { ownerId: actor.personId, status: 'Open' },
          data: { ownerId: reassignToPersonId },
        });
        reassignedCount = moved.count;
      }

      const outgoing = await tx.user.update({
        where: { id: actor.userId },
        data: {
          appRole: outgoingStatus === 'DOWNGRADE_MANAGER' ? 'MANAGER' : 'STAFF',
          accountStatus: outgoingStatus === 'OFFBOARDED' ? 'OFFBOARDED' : 'ACTIVE',
          tokenVersion: { increment: 1 },
        },
        select: { id: true, email: true, appRole: true, accountStatus: true },
      });

      await tx.adminSuccessionRequest.create({
        data: {
          organizationId: actor.organizationId ?? null,
          targetUserId: promoted.id,
          targetEmail: promoted.email,
          targetName: promoted.name,
          requestedById: actor.userId,
          requestedBy: actor.email,
          coSignedById: actor.userId,
          coSignedBy: actor.email,
          status: 'COMPLETED',
          reason: `Planned Admin departure handover (${outgoingStatus})`,
          completedAt: new Date(),
        },
      });

      return { promoted, outgoing, reassignedCount };
    });

    void recordSecurityEvent({
      eventType: 'ADMIN_HANDOVER',
      actorEmail: actor.email,
      actorRole: 'ADMIN',
      ipAddress: getClientIp(req),
      severity: 'CRITICAL',
      detail: `Admin transferred workspace ownership to ${result.promoted.email}; outgoing status=${outgoingStatus}`,
    });

    res.json(result);
  })
);

// 2-Manager Emergency Quorum
governanceRouter.post(
  '/succession/quorum',
  requireRole('MANAGER'),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        targetUserId: z.string().min(1),
        reason: z.string().min(4).max(300),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const target = await prisma.user.findUnique({ where: { id: parsed.data.targetUserId } });
    if (
      !target ||
      target.accountStatus !== 'ACTIVE' ||
      (target.organizationId ?? null) !== (req.user!.organizationId ?? null)
    ) {
      res.status(404).json({ error: 'Target must be an ACTIVE user in your organization' });
      return;
    }

    const created = await prisma.adminSuccessionRequest.create({
      data: {
        organizationId: req.user!.organizationId ?? null,
        targetUserId: target.id,
        targetEmail: target.email,
        targetName: target.name,
        requestedById: req.user!.userId,
        requestedBy: req.user!.email,
        status: 'PENDING_COSIGN',
        reason: parsed.data.reason,
      },
    });

    void recordSecurityEvent({
      eventType: 'SUCCESSION_QUORUM_OPENED',
      actorEmail: req.user!.email,
      actorRole: req.user!.appRole,
      ipAddress: getClientIp(req),
      severity: 'CRITICAL',
      detail: `Emergency Admin quorum requested for ${target.email} (awaiting 2nd Manager co-sign)`,
    });

    res.status(201).json({ request: created });
  })
);

governanceRouter.post(
  '/succession/quorum/:id/cosign',
  requireRole('MANAGER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.adminSuccessionRequest.findUnique({ where: { id } });
    if (
      !existing ||
      existing.status !== 'PENDING_COSIGN' ||
      (existing.organizationId ?? null) !== (req.user!.organizationId ?? null)
    ) {
      res.status(404).json({ error: 'Pending succession request not found in your organization' });
      return;
    }
    if (existing.requestedById === req.user!.userId) {
      res.status(400).json({ error: 'A different Manager/Admin must co-sign this quorum request.' });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const promoted = await tx.user.update({
        where: { id: existing.targetUserId },
        data: { appRole: 'ADMIN', tokenVersion: { increment: 1 } },
        select: { id: true, email: true, name: true, appRole: true },
      });
      const updatedReq = await tx.adminSuccessionRequest.update({
        where: { id },
        data: {
          coSignedById: req.user!.userId,
          coSignedBy: req.user!.email,
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });
      return { promoted, request: updatedReq };
    });

    void recordSecurityEvent({
      eventType: 'ADMIN_HANDOVER',
      actorEmail: req.user!.email,
      actorRole: req.user!.appRole,
      ipAddress: getClientIp(req),
      severity: 'CRITICAL',
      detail: `2-Manager quorum completed: ${result.promoted.email} promoted to ADMIN (co-signed by ${req.user!.email})`,
    });

    res.json(result);
  })
);
