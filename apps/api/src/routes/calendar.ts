import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env, resolveRequestOrigin } from '../lib/env';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth } from '../middleware/auth';
import { payloadFirewall } from '../middleware/firewall';
import {
  buildGoogleOAuthUrl,
  buildIcsFeed,
  deleteWorkspaceEventFromGoogle,
  exchangeGoogleCode,
  isGoogleOAuthConfigured,
  pushWorkspaceEventToGoogle,
  runTwoWayGoogleSync,
  verifyGoogleOAuthState,
} from '../services/googleCalendar';

export const calendarRouter = Router();

function resolveEffectiveClearance(
  appRole: string,
  requestedClearance?: unknown
): 'Internal' | 'Confidential' {
  const isPrivileged = appRole === 'ADMIN' || appRole === 'MANAGER';
  if (!isPrivileged) return 'Internal';
  return requestedClearance === 'Internal' ? 'Internal' : 'Confidential';
}

// OAuth2 callback from Google (public redirect endpoint validated by signed JWT state)
function getFrontendBaseUrl(req: Parameters<typeof resolveRequestOrigin>[0]): string {
  if (process.env.FRONTEND_URL) {
    return env.FRONTEND_URL;
  }
  return resolveRequestOrigin(req) || env.FRONTEND_URL;
}

function getGoogleRedirectUri(req: Parameters<typeof resolveRequestOrigin>[0]): string {
  if (process.env.GOOGLE_REDIRECT_URI) {
    return env.GOOGLE_REDIRECT_URI;
  }
  const origin = resolveRequestOrigin(req);
  return origin ? `${origin}/api/calendar/google/callback` : env.GOOGLE_REDIRECT_URI;
}

calendarRouter.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const frontendUrl = getFrontendBaseUrl(req.headers);
    const redirectUri = getGoogleRedirectUri(req.headers);
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    if (!code || !state) {
      res.redirect(`${frontendUrl}/app?calendar=error`);
      return;
    }
    try {
      const { userId } = verifyGoogleOAuthState(state);
      const tokens = await exchangeGoogleCode(code, redirectUri);
      await prisma.userCalendarConnection.upsert({
        where: { userId },
        update: {
          accessToken: tokens.accessToken,
          ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
          tokenExpiresAt: tokens.tokenExpiresAt,
          ...(tokens.googleEmail ? { googleEmail: tokens.googleEmail } : {}),
        },
        create: {
          userId,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiresAt: tokens.tokenExpiresAt,
          googleEmail: tokens.googleEmail,
        },
      });
      res.redirect(`${frontendUrl}/app?calendar=connected`);
    } catch {
      res.redirect(`${frontendUrl}/app?calendar=error`);
    }
  })
);

calendarRouter.use(requireAuth);
calendarRouter.use(payloadFirewall);

calendarRouter.get(
  '/google/status',
  asyncHandler(async (req, res) => {
    const conn = await prisma.userCalendarConnection.findUnique({
      where: { userId: req.user!.userId },
      select: {
        googleEmail: true,
        calendarId: true,
        lastSyncedAt: true,
      },
    });
    res.json({
      oauthConfigured: isGoogleOAuthConfigured(),
      connected: Boolean(conn),
      connection: conn,
      redirectUri: getGoogleRedirectUri(req.headers),
    });
  })
);

calendarRouter.get(
  '/google/auth-url',
  asyncHandler(async (req, res) => {
    if (!isGoogleOAuthConfigured()) {
      res.status(400).json({
        error:
          'Google OAuth is not configured on the server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/api/.env.',
      });
      return;
    }
    const url = buildGoogleOAuthUrl(req.user!.userId, getGoogleRedirectUri(req.headers));
    res.json({ url });
  })
);

calendarRouter.delete(
  '/google/disconnect',
  asyncHandler(async (req, res) => {
    await prisma.userCalendarConnection.deleteMany({
      where: { userId: req.user!.userId },
    });
    res.json({ disconnected: true });
  })
);

// List workspace calendar events + due milestones & active dispatched To-Dos (R1/R4/R5 compliant)
calendarRouter.get(
  '/events',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const effectiveClearance = resolveEffectiveClearance(user.appRole, req.query.clearance);
    const allowedVis =
      effectiveClearance === 'Confidential' ? ['Internal', 'Confidential'] : ['Internal'];

    const [events, conn] = await Promise.all([
      prisma.workspaceCalendarEvent.findMany({
        where: {
          visibility: { in: allowedVis },
          OR: [{ userId: user.userId }, ...(user.team ? [{ team: user.team }] : [])],
        },
        orderBy: { startAt: 'asc' },
      }),
      prisma.userCalendarConnection.findUnique({
        where: { userId: user.userId },
        select: { googleEmail: true, lastSyncedAt: true },
      }),
    ]);

    res.json({
      viewerClearance: effectiveClearance,
      oauthConfigured: isGoogleOAuthConfigured(),
      connected: Boolean(conn),
      connection: conn,
      events,
    });
  })
);

// Create workspace calendar event and immediately attempt outbound push to Google Calendar (R4-safe)
calendarRouter.post(
  '/events',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160),
        description: z.string().max(2000).default(''),
        startAt: z.string().min(1),
        endAt: z.string().min(1),
        team: z.string().optional(),
        visibility: z.enum(['Internal', 'Confidential']).default('Internal'),
        sourceType: z.enum(['WORKSPACE', 'PROJECT_MILESTONE', 'DISPATCH_TODO']).default('WORKSPACE'),
        sourceRefId: z.string().optional().nullable(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const user = req.user!;
    const isPrivileged = user.appRole === 'ADMIN' || user.appRole === 'MANAGER';
    const finalVis = isPrivileged ? parsed.data.visibility : 'Internal';

    const created = await prisma.workspaceCalendarEvent.create({
      data: {
        userId: user.userId,
        team: parsed.data.team || user.team || 'General',
        title: parsed.data.title,
        description: parsed.data.description,
        startAt: new Date(parsed.data.startAt),
        endAt: new Date(parsed.data.endAt),
        visibility: finalVis,
        sourceType: parsed.data.sourceType,
        sourceRefId: parsed.data.sourceRefId || null,
        status: 'CONFIRMED',
        syncState: 'PENDING_PUSH',
        createdByName: user.name,
      },
    });

    const syncRes = await pushWorkspaceEventToGoogle(created.id).catch(() => ({ synced: false }));
    const fresh = await prisma.workspaceCalendarEvent.findUnique({ where: { id: created.id } });
    res.status(201).json({ event: fresh, pushedToGoogle: syncRes.synced });
  })
);

calendarRouter.patch(
  '/events/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        description: z.string().max(2000).optional(),
        startAt: z.string().optional(),
        endAt: z.string().optional(),
        status: z.enum(['CONFIRMED', 'CANCELLED']).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.workspaceCalendarEvent.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Calendar event not found' });
      return;
    }
    const isPrivileged = req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER';
    if (existing.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Rule R4: Confidential event access restricted' });
      return;
    }

    await prisma.workspaceCalendarEvent.update({
      where: { id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.startAt !== undefined ? { startAt: new Date(parsed.data.startAt) } : {}),
        ...(parsed.data.endAt !== undefined ? { endAt: new Date(parsed.data.endAt) } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        syncState: 'PENDING_PUSH',
      },
    });

    await pushWorkspaceEventToGoogle(id).catch(() => {});
    const updated = await prisma.workspaceCalendarEvent.findUnique({ where: { id } });
    res.json({ event: updated });
  })
);

calendarRouter.delete(
  '/events/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.workspaceCalendarEvent.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Calendar event not found' });
      return;
    }
    const isPrivileged = req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER';
    if (existing.visibility === 'Confidential' && !isPrivileged) {
      res.status(403).json({ error: 'Rule R4: Confidential event access restricted' });
      return;
    }

    if (existing.googleEventId) {
      await deleteWorkspaceEventFromGoogle(existing.userId, existing.googleEventId);
    }
    await prisma.workspaceCalendarEvent.delete({ where: { id } });
    res.json({ deleted: id });
  })
);

// Sync Approved Dispatched Decision Actions (R1/R4/R5) & Project Milestones + Run Google 2-Way Sync
calendarRouter.post(
  '/sync',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const isPrivileged = user.appRole === 'ADMIN' || user.appRole === 'MANAGER';

    // 1. Pull non-draft approved dispatched items (R1) + respect reversals (R5) & confidentiality (R4)
    const [dispatches, workItems, decisions, milestones] = await Promise.all([
      prisma.rippleDispatch.findMany({
        where:
          user.appRole === 'ADMIN'
            ? undefined
            : user.team
              ? { recipientTeam: user.team }
              : undefined,
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.rippleWorkItem.findMany(),
      prisma.businessDecision.findMany(),
      prisma.teamProjectMilestone.findMany({
        where: {
          dueDate: { not: null },
          ...(isPrivileged ? {} : { visibility: 'Internal' }),
        },
        include: { project: true },
        take: 25,
      }),
    ]);

    const workById = new Map(workItems.map((w) => [w.workId, w]));
    const decById = new Map(decisions.map((d) => [d.decisionId, d]));

    let importedFromWorkspace = 0;

    for (const d of dispatches) {
      const dec = decById.get(d.decisionId);
      if (!dec || dec.status === 'Draft') continue; // R1 enforcement

      // Find earliest work due date or schedule next business day morning
      let dueStr: string | null = null;
      for (const wid of d.workIds) {
        const w = workById.get(wid);
        if (w?.dueDate) {
          dueStr = w.dueDate;
          break;
        }
      }
      const startAt = dueStr ? new Date(`${dueStr}T09:30:00Z`) : new Date(Date.now() + 86400 * 1000);
      const endAt = new Date(startAt.getTime() + 45 * 60 * 1000);

      const exists = await prisma.workspaceCalendarEvent.findFirst({
        where: {
          userId: user.userId,
          sourceType: 'DISPATCH_TODO',
          sourceRefId: d.decisionId,
        },
      });
      const isCancelled = d.status === 'WITHDRAWN'; // R5 enforcement
      const isConf = dec.visibility === 'Confidential';
      const title = `${d.decisionId}: ${dec.decisionType} (${d.recipientId})`;

      if (exists) {
        if (exists.status !== (isCancelled ? 'CANCELLED' : 'CONFIRMED')) {
          await prisma.workspaceCalendarEvent.update({
            where: { id: exists.id },
            data: { status: isCancelled ? 'CANCELLED' : 'CONFIRMED', syncState: 'PENDING_PUSH' },
          });
        }
      } else {
        await prisma.workspaceCalendarEvent.create({
          data: {
            userId: user.userId,
            team: d.recipientTeam,
            title,
            description: d.safeMessage, // R4-redacted safe text
            startAt,
            endAt,
            visibility: isConf ? 'Confidential' : 'Internal',
            sourceType: 'DISPATCH_TODO',
            sourceRefId: d.decisionId,
            status: isCancelled ? 'CANCELLED' : 'CONFIRMED',
            syncState: 'PENDING_PUSH',
            createdByName: 'Decision Inbox',
          },
        });
        importedFromWorkspace += 1;
      }
    }

    for (const ms of milestones) {
      if (!ms.dueDate) continue;
      const startAt = new Date(`${ms.dueDate}T10:00:00Z`);
      const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
      const exists = await prisma.workspaceCalendarEvent.findFirst({
        where: {
          userId: user.userId,
          sourceType: 'PROJECT_MILESTONE',
          sourceRefId: ms.id,
        },
      });
      if (!exists) {
        await prisma.workspaceCalendarEvent.create({
          data: {
            userId: user.userId,
            team: ms.project.team,
            title: `${ms.project.name}: ${ms.title}`,
            description: ms.docContent,
            startAt,
            endAt,
            visibility: ms.visibility,
            sourceType: 'PROJECT_MILESTONE',
            sourceRefId: ms.id,
            status: 'CONFIRMED',
            syncState: 'PENDING_PUSH',
            createdByName: ms.authorName,
          },
        });
        importedFromWorkspace += 1;
      }
    }

    const googleSync = await runTwoWayGoogleSync(
      user.userId,
      user.name,
      user.team || 'General'
    );

    res.json({
      importedFromWorkspace,
      ...googleSync,
    });
  })
);

// Universal .ics calendar export (works with Google Calendar, Apple Calendar, Outlook without OAuth keys)
calendarRouter.get(
  '/feed.ics',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const effectiveClearance = resolveEffectiveClearance(user.appRole, req.query.clearance);
    const allowedVis =
      effectiveClearance === 'Confidential' ? ['Internal', 'Confidential'] : ['Internal'];

    const events = await prisma.workspaceCalendarEvent.findMany({
      where: {
        visibility: { in: allowedVis },
        OR: [{ userId: user.userId }, ...(user.team ? [{ team: user.team }] : [])],
      },
      orderBy: { startAt: 'asc' },
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="onestop-workspace.ics"');
    res.send(buildIcsFeed(events));
  })
);
