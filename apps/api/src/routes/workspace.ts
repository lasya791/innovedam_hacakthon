import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getAllowedVisibilitiesForAppRole, requireAuth, requireRole } from '../middleware/auth';
import type { Server as SocketServer } from 'socket.io';

export function createWorkspaceRouter(io?: SocketServer): Router {
  const router = Router();
  router.use(requireAuth);

  // --- TASKS & MANAGER NOTIFICATIONS ---
  router.get('/tasks', async (req, res) => {
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    if (allowedVis.length === 0) {
      res.json({ tasks: [] });
      return;
    }

    const mineOnly = req.query.mine === 'true';
    const tasks = await prisma.task.findMany({
      where: {
        visibility: { in: allowedVis },
        ...(mineOnly && req.user!.personId ? { ownerId: req.user!.personId } : {}),
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });
    res.json({ tasks });
  });

  router.post('/tasks', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
    const parsed = z
      .object({
        projectId: z.string().min(1),
        ownerId: z.string().min(1),
        title: z.string().min(1),
        dueDate: z.string().optional(),
        visibility: z.enum(['Internal', 'Restricted']).default('Internal'),
        notifyUserId: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const task = await prisma.task.create({
      data: {
        taskId: `LIVE-T-${Date.now()}`,
        projectId: parsed.data.projectId,
        ownerId: parsed.data.ownerId,
        title: parsed.data.title,
        status: 'Open',
        dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
        visibility: parsed.data.visibility,
        origin: 'LIVE',
      },
    });

    if (parsed.data.notifyUserId) {
      const notif = await prisma.taskNotification.create({
        data: {
          taskId: task.taskId,
          senderId: req.user!.userId,
          recipientId: parsed.data.notifyUserId,
          message: `${req.user!.name} assigned you task: ${task.title}`,
        },
      });
      io?.to(`user:${parsed.data.notifyUserId}`).emit('task:notification', notif);
    }

    res.status(201).json({ task });
  });

  router.patch('/tasks/:taskId', async (req, res) => {
    const parsed = z.object({ status: z.enum(['Open', 'In progress', 'Done']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = await prisma.task.update({
      where: { taskId: String(req.params.taskId) },
      data: { status: parsed.data.status },
    });
    res.json({ task: updated });
  });

  router.post('/tasks/:taskId/notify', requireRole('ADMIN', 'MANAGER'), async (req, res) => {
    const parsed = z
      .object({
        recipientId: z.string().min(1),
        message: z.string().min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const notif = await prisma.taskNotification.create({
      data: {
        taskId: String(req.params.taskId),
        senderId: req.user!.userId,
        recipientId: parsed.data.recipientId,
        message: parsed.data.message,
      },
    });
    io?.to(`user:${parsed.data.recipientId}`).emit('task:notification', notif);
    res.status(201).json({ notification: notif });
  });

  router.get('/notifications', async (req, res) => {
    const notifications = await prisma.taskNotification.findMany({
      where: { recipientId: req.user!.userId },
      include: { sender: { select: { name: true, appRole: true } }, task: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({ notifications });
  });

  router.patch('/notifications/:id/read', async (req, res) => {
    const existing = await prisma.taskNotification.findFirst({
      where: { id: String(req.params.id), recipientId: req.user!.userId },
    });
    if (!existing) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    const notif = await prisma.taskNotification.update({
      where: { id: existing.id },
      data: { read: true },
    });
    res.json({ notification: notif });
  });

  // --- MEETING SCHEDULES ---
  router.get('/meetings', async (req, res) => {
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    if (allowedVis.length === 0) {
      res.json({ meetings: [] });
      return;
    }
    const meetings = await prisma.meeting.findMany({
      where: { visibility: { in: allowedVis } },
      orderBy: { timestamp: 'asc' },
    });
    res.json({ meetings });
  });

  router.post('/meetings', requireRole('ADMIN', 'MANAGER', 'STAFF'), async (req, res) => {
    const parsed = z
      .object({
        projectId: z.string().min(1),
        timestamp: z.string().min(1),
        transcriptExcerpt: z.string().min(1),
        visibility: z.enum(['Internal', 'Restricted']).default('Internal'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const meeting = await prisma.meeting.create({
      data: {
        meetingId: `LIVE-N-${Date.now()}`,
        projectId: parsed.data.projectId,
        timestamp: new Date(parsed.data.timestamp),
        chairId: req.user!.personId || req.user!.userId,
        visibility: parsed.data.visibility,
        transcriptExcerpt: parsed.data.transcriptExcerpt,
        origin: 'LIVE',
      },
    });
    res.status(201).json({ meeting });
  });

  // --- TEAM CHAT (origin = LIVE, visibility-enforced) ---
  router.get('/chat/:projectId', async (req, res) => {
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    if (allowedVis.length === 0) {
      res.json({ messages: [] });
      return;
    }
    const messages = await prisma.message.findMany({
      where: {
        projectId: String(req.params.projectId),
        visibility: { in: allowedVis },
      },
      orderBy: { timestamp: 'asc' },
      take: 150,
    });
    res.json({ messages });
  });

  router.post('/chat/:projectId', async (req, res) => {
    const projectId = String(req.params.projectId);
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    const parsed = z
      .object({
        body: z.string().min(1),
        visibility: z.enum(['Internal', 'Restricted']).default('Internal'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!allowedVis.includes(parsed.data.visibility)) {
      res.status(403).json({ error: 'Insufficient clearance to post in this channel' });
      return;
    }

    const msg = await prisma.message.create({
      data: {
        messageId: `LIVE-M-${Date.now()}`,
        projectId,
        timestamp: new Date(),
        authorId: req.user!.name,
        channel: 'chat',
        visibility: parsed.data.visibility,
        body: parsed.data.body,
        origin: 'LIVE',
      },
    });
    io?.to(`project:${projectId}`).emit('chat:message', msg);
    res.status(201).json({ message: msg });
  });

  // --- TEAM WHITEBOARD (Excalidraw JSON persisted per project) ---
  router.get('/whiteboard/:projectId', async (req, res) => {
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    if (allowedVis.length === 0) {
      res.status(403).json({ error: 'Restricted' });
      return;
    }
    const board = await prisma.whiteboard.findFirst({
      where: {
        projectId: String(req.params.projectId),
        visibility: { in: allowedVis },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ whiteboard: board });
  });

  router.put('/whiteboard/:projectId', async (req, res) => {
    const projectId = String(req.params.projectId);
    const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
    const parsed = z
      .object({
        title: z.string().default('Team Whiteboard'),
        elements: z.array(z.any()),
        visibility: z.enum(['Internal', 'Restricted']).default('Internal'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!allowedVis.includes(parsed.data.visibility)) {
      res.status(403).json({ error: 'Insufficient clearance' });
      return;
    }

    const existing = await prisma.whiteboard.findFirst({
      where: { projectId },
    });

    const whiteboard = existing
      ? await prisma.whiteboard.update({
          where: { id: existing.id },
          data: {
            title: parsed.data.title,
            elements: parsed.data.elements,
            updatedBy: req.user!.name,
          },
        })
      : await prisma.whiteboard.create({
          data: {
            projectId,
            title: parsed.data.title,
            elements: parsed.data.elements,
            visibility: parsed.data.visibility,
            updatedBy: req.user!.name,
          },
        });

    io?.to(`project:${projectId}`).emit('whiteboard:update', whiteboard);
    res.json({ whiteboard });
  });

  return router;
}
