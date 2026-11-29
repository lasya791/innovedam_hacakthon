import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { payloadFirewall } from '../middleware/firewall';
import { pushWorkspaceEventToGoogle } from '../services/googleCalendar';

export const teamspaceRouter = Router();

teamspaceRouter.use(requireAuth);
teamspaceRouter.use(payloadFirewall);

function resolveEffectiveClearance(
  appRole: string,
  requestedClearance?: unknown
): 'Internal' | 'Confidential' {
  const isPrivileged = appRole === 'ADMIN' || appRole === 'MANAGER';
  if (!isPrivileged) return 'Internal'; // Strict R4 clamp for non-privileged roles
  return requestedClearance === 'Internal' ? 'Internal' : 'Confidential';
}

// --- 1. TO-DO COLLECTOR (Aggregates Dispatched Decision Inbox Messages under R1-R5) ---
teamspaceRouter.get(
  '/todos',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const effectiveClearance = resolveEffectiveClearance(user.appRole, req.query.clearance);
    const mineOnly = req.query.mine === 'true';

    const [dispatches, workItems, decisions] = await Promise.all([
      prisma.rippleDispatch.findMany({
        orderBy: [{ createdAt: 'desc' }],
      }),
      prisma.rippleWorkItem.findMany(),
      prisma.businessDecision.findMany(),
    ]);

    const workMap = new Map(workItems.map((w) => [w.workId, w]));
    const decMap = new Map(decisions.map((d) => [d.decisionId, d]));

    const filtered = dispatches.filter((disp) => {
      if (!mineOnly) return true;
      if (user.appRole === 'ADMIN' && !user.team) return true;
      if (user.personId && disp.recipientId === user.personId) return true;
      if (user.team && disp.recipientTeam === user.team) return true;
      return false;
    });

    const todos = filtered.map((disp) => {
      const dec = decMap.get(disp.decisionId);
      const decIsConf = dec?.visibility === 'Confidential';
      const hideForViewer = effectiveClearance !== 'Confidential' && decIsConf;

      // Never return raw confidential text; always return R4-safe operational message
      const visibleMessage =
        hideForViewer && !disp.redacted
          ? `[Confidential Context Redacted] ${dec?.decisionType || 'Action'} on ${dec?.programId || 'program'} requires coordination for assigned open deliverables (${disp.workIds.join(', ')}). Restricted rationale omitted per R4.`
          : disp.safeMessage;

      const workDetails = disp.workIds.map((wid) => {
        const w = workMap.get(wid);
        const maskWork = effectiveClearance !== 'Confidential' && w?.visibility === 'Confidential';
        return {
          workId: wid,
          deliverable: maskWork ? '[Confidential Deliverable]' : w?.deliverable || wid,
          dueDate: w?.dueDate || null,
          status: w?.status || 'Open',
          team: w?.team || disp.recipientTeam,
        };
      });

      return {
        id: disp.id,
        decisionId: disp.decisionId,
        programId: dec?.programId || '',
        decisionType: dec?.decisionType || 'Action',
        decisionVisibility: dec?.visibility || 'Internal',
        isReversal: Boolean(dec?.reversesId) || (dec?.decisionType || '').toLowerCase() === 'reverse',
        recipientId: disp.recipientId,
        recipientTeam: disp.recipientTeam,
        status: disp.status, // PENDING | ACKNOWLEDGED | BLOCKED | WITHDRAWN
        acknowledged: disp.acknowledged,
        feedbackNote: disp.feedbackNote,
        redacted: disp.redacted || hideForViewer,
        safeMessage: visibleMessage,
        workDetails,
        dispatchedBy: disp.dispatchedBy,
        createdAt: disp.createdAt,
        updatedAt: disp.updatedAt,
      };
    });

    res.json({ viewerClearance: effectiveClearance, todos });
  })
);

// --- 2. TEAM PROJECTS, MEMBERS & TIMELINE DOCUMENTATION ---
teamspaceRouter.get(
  '/projects',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const effectiveClearance = resolveEffectiveClearance(user.appRole, req.query.clearance);
    const allowedVis =
      effectiveClearance === 'Confidential' ? ['Internal', 'Confidential'] : ['Internal'];

    const [projects, employees, orgTeams, activeUsers] = await Promise.all([
      prisma.teamProject.findMany({
        where: { visibility: { in: allowedVis } },
        orderBy: { createdAt: 'desc' },
        include: {
          members: { orderBy: { createdAt: 'asc' } },
          milestones: {
            where: { visibility: { in: allowedVis } },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
          },
        },
      }),
      prisma.rippleEmployee.findMany({ orderBy: { employeeId: 'asc' } }),
      prisma.orgTeam.findMany({ orderBy: { name: 'asc' } }),
      prisma.user.findMany({
        where: { accountStatus: 'ACTIVE', organizationId: user.organizationId ?? null },
        select: { id: true, name: true, email: true, appRole: true, team: true, personId: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    res.json({
      viewerClearance: effectiveClearance,
      projects,
      roster: {
        teams: orgTeams.map((t) => t.name),
        employees,
        users: activeUsers,
      },
    });
  })
);

teamspaceRouter.post(
  '/projects',
  requireRole('ADMIN', 'MANAGER', 'TEAM_LEAD'),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120),
        team: z.string().trim().min(1),
        description: z.string().max(2000).default(''),
        visibility: z.enum(['Internal', 'Confidential']).default('Internal'),
        status: z.enum(['Planning', 'Active', 'On Hold', 'Completed']).default('Active'),
        startDate: z.string().optional().nullable(),
        targetDate: z.string().optional().nullable(),
        members: z
          .array(
            z.object({
              employeeId: z.string().optional().nullable(),
              userId: z.string().optional().nullable(),
              name: z.string().min(1),
              team: z.string().min(1),
              roleInProject: z.enum(['Lead', 'Contributor', 'Reviewer']).default('Contributor'),
            })
          )
          .default([]),
        initialDocTitle: z.string().optional(),
        initialDocContent: z.string().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const user = req.user!;
    // Enforce R4: only Admin/Manager can author Confidential projects
    const finalVisibility =
      user.appRole === 'ADMIN' || user.appRole === 'MANAGER' ? parsed.data.visibility : 'Internal';

    const code = `PRJ-${Date.now().toString().slice(-5)}`;
    const project = await prisma.teamProject.create({
      data: {
        code,
        name: parsed.data.name,
        team: parsed.data.team,
        description: parsed.data.description,
        visibility: finalVisibility,
        status: parsed.data.status,
        startDate: parsed.data.startDate || null,
        targetDate: parsed.data.targetDate || null,
        createdById: user.userId,
        createdByName: user.name,
        members: {
          create: parsed.data.members.map((m) => ({
            employeeId: m.employeeId || null,
            userId: m.userId || null,
            name: m.name,
            team: m.team,
            roleInProject: m.roleInProject,
          })),
        },
        ...(parsed.data.initialDocTitle
          ? {
              milestones: {
                create: {
                  title: parsed.data.initialDocTitle,
                  dueDate: parsed.data.targetDate || null,
                  status: 'Planned',
                  docContent: parsed.data.initialDocContent || '',
                  visibility: finalVisibility,
                  authorName: user.name,
                },
              },
            }
          : {}),
      },
      include: { members: true, milestones: true },
    });

    res.status(201).json({ project });
  })
);

teamspaceRouter.patch(
  '/projects/:id',
  requireRole('ADMIN', 'MANAGER', 'TEAM_LEAD'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        team: z.string().trim().min(1).optional(),
        description: z.string().max(2000).optional(),
        status: z.enum(['Planning', 'Active', 'On Hold', 'Completed']).optional(),
        visibility: z.enum(['Internal', 'Confidential']).optional(),
        startDate: z.string().nullable().optional(),
        targetDate: z.string().nullable().optional(),
        members: z
          .array(
            z.object({
              employeeId: z.string().optional().nullable(),
              userId: z.string().optional().nullable(),
              name: z.string().min(1),
              team: z.string().min(1),
              roleInProject: z.enum(['Lead', 'Contributor', 'Reviewer']).default('Contributor'),
            })
          )
          .optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.teamProject.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const isPrivileged = req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER';
    if (existing.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Confidential clearance required' });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.members) {
        await tx.teamProjectMember.deleteMany({ where: { projectId: id } });
        if (parsed.data.members.length > 0) {
          await tx.teamProjectMember.createMany({
            data: parsed.data.members.map((m) => ({
              projectId: id,
              employeeId: m.employeeId || null,
              userId: m.userId || null,
              name: m.name,
              team: m.team,
              roleInProject: m.roleInProject,
            })),
          });
        }
      }
      return tx.teamProject.update({
        where: { id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.team !== undefined ? { team: parsed.data.team } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
          ...(parsed.data.visibility !== undefined && isPrivileged
            ? { visibility: parsed.data.visibility }
            : {}),
          ...(parsed.data.startDate !== undefined ? { startDate: parsed.data.startDate } : {}),
          ...(parsed.data.targetDate !== undefined ? { targetDate: parsed.data.targetDate } : {}),
        },
        include: { members: true, milestones: { orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }] } },
      });
    });

    res.json({ project: updated });
  })
);

teamspaceRouter.delete(
  '/projects/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await prisma.teamProject.delete({ where: { id } });
    res.json({ deleted: id });
  })
);

// Timeline Milestones & Project Documentation entries
teamspaceRouter.post(
  '/projects/:id/milestones',
  requireRole('ADMIN', 'MANAGER', 'TEAM_LEAD', 'STAFF'),
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.id);
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(140),
        dueDate: z.string().nullable().optional(),
        status: z.enum(['Planned', 'In Progress', 'Completed', 'At Risk']).default('Planned'),
        docContent: z.string().max(8000).default(''),
        visibility: z.enum(['Internal', 'Confidential']).default('Internal'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const project = await prisma.teamProject.findUnique({ where: { id: projectId } });
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const isPrivileged = req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER';
    if (project.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Confidential clearance required' });
      return;
    }

    const milestone = await prisma.teamProjectMilestone.create({
      data: {
        projectId,
        title: parsed.data.title,
        dueDate: parsed.data.dueDate || null,
        status: parsed.data.status,
        docContent: parsed.data.docContent,
        visibility: isPrivileged ? parsed.data.visibility : 'Internal',
        authorName: req.user!.name,
      },
    });

    // Non-blocking mirror into Workspace Calendar (+ Google Calendar if connected)
    if (milestone.dueDate) {
      const startAt = new Date(`${milestone.dueDate}T10:00:00Z`);
      const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
      void prisma.workspaceCalendarEvent
        .create({
          data: {
            userId: req.user!.userId,
            team: project.team,
            title: `${project.name}: ${milestone.title}`,
            description: milestone.docContent,
            startAt,
            endAt,
            visibility: milestone.visibility,
            sourceType: 'PROJECT_MILESTONE',
            sourceRefId: milestone.id,
            status: 'CONFIRMED',
            syncState: 'PENDING_PUSH',
            createdByName: req.user!.name,
          },
        })
        .then((evt) => pushWorkspaceEventToGoogle(evt.id))
        .catch(() => {});
    }

    res.status(201).json({ milestone });
  })
);

teamspaceRouter.patch(
  '/milestones/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        title: z.string().trim().min(1).optional(),
        dueDate: z.string().nullable().optional(),
        status: z.enum(['Planned', 'In Progress', 'Completed', 'At Risk']).optional(),
        docContent: z.string().max(8000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.teamProjectMilestone.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Milestone not found' });
      return;
    }
    const isPrivileged = req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER';
    if (existing.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Confidential clearance required' });
      return;
    }

    const updated = await prisma.teamProjectMilestone.update({
      where: { id },
      data: parsed.data,
    });
    res.json({ milestone: updated });
  })
);

teamspaceRouter.delete(
  '/milestones/:id',
  requireRole('ADMIN', 'MANAGER', 'TEAM_LEAD'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await prisma.teamProjectMilestone.delete({ where: { id } });
    res.json({ deleted: id });
  })
);

// --- 3. INFINITE CANVAS WHITEBOARD (Persistent multi-board flowcharts & notes) ---
teamspaceRouter.get(
  '/whiteboards',
  asyncHandler(async (req, res) => {
    const effectiveClearance = resolveEffectiveClearance(req.user!.appRole, req.query.clearance);
    const allowedVis =
      effectiveClearance === 'Confidential' ? ['Internal', 'Confidential'] : ['Internal'];

    const [boards, orgTeams, projects] = await Promise.all([
      prisma.teamCanvasBoard.findMany({
        where: { visibility: { in: allowedVis } },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, boardKey: true, title: true, team: true, visibility: true, updatedBy: true, updatedAt: true },
      }),
      prisma.orgTeam.findMany({ orderBy: { name: 'asc' }, select: { name: true } }),
      prisma.teamProject.findMany({
        where: { visibility: { in: allowedVis } },
        select: { code: true, name: true, team: true },
      }),
    ]);

    res.json({
      viewerClearance: effectiveClearance,
      boards,
      teams: orgTeams.map((t) => t.name),
      projects,
    });
  })
);

teamspaceRouter.get(
  '/whiteboards/:boardKey',
  asyncHandler(async (req, res) => {
    const boardKey = String(req.params.boardKey);
    const effectiveClearance = resolveEffectiveClearance(req.user!.appRole, req.query.clearance);
    const board = await prisma.teamCanvasBoard.findUnique({ where: { boardKey } });
    if (board && board.visibility === 'Confidential' && effectiveClearance !== 'Confidential') {
      res.status(403).json({ error: 'Rule R4: Confidential whiteboard restricted to privileged clearance' });
      return;
    }
    res.json({ board });
  })
);

teamspaceRouter.put(
  '/whiteboards/:boardKey',
  asyncHandler(async (req, res) => {
    const boardKey = String(req.params.boardKey);
    const parsed = z
      .object({
        title: z.string().min(1).max(120).default('Team Canvas'),
        team: z.string().default('General'),
        visibility: z.enum(['Internal', 'Confidential']).default('Internal'),
        elements: z.array(z.any()),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const user = req.user!;
    const isPrivileged = user.appRole === 'ADMIN' || user.appRole === 'MANAGER';
    const existing = await prisma.teamCanvasBoard.findUnique({ where: { boardKey } });
    if (existing?.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Confidential clearance required to edit this board' });
      return;
    }

    const finalVis = isPrivileged ? parsed.data.visibility : 'Internal';
    const board = await prisma.teamCanvasBoard.upsert({
      where: { boardKey },
      update: {
        title: parsed.data.title,
        team: parsed.data.team,
        visibility: finalVis,
        elements: parsed.data.elements,
        updatedBy: user.name,
      },
      create: {
        boardKey,
        title: parsed.data.title,
        team: parsed.data.team,
        visibility: finalVis,
        elements: parsed.data.elements,
        updatedBy: user.name,
      },
    });

    res.json({ board });
  })
);
