import { Router } from 'express';
import { z } from 'zod';
import { appRoleToViewerRole, ViewerRole } from '@nexus/shared';
import { prisma } from '../lib/prisma';
import { buildAiServiceUrl } from '../lib/env';
import { getAllowedVisibilitiesForAppRole, requireAuth } from '../middleware/auth';
import { DocRecord, MeetingRecord, resolveKnowledgeQuery } from '../services/knowledgeEngine';

export const knowledgeRouter = Router();

knowledgeRouter.use(requireAuth);

function formatDocRecord(d: {
  docId: string;
  projectId: string;
  title: string;
  status: 'Approved' | 'Draft' | 'Unapproved' | 'Reference';
  timestamp: Date;
  authorId: string;
  visibility: 'Internal' | 'Restricted';
  supersedesDoc: string | null;
  body: string;
}): DocRecord {
  return {
    doc_id: d.docId,
    project_id: d.projectId,
    title: d.title,
    status: d.status,
    timestamp: d.timestamp,
    author_id: d.authorId,
    visibility: d.visibility,
    supersedes_doc: d.supersedesDoc,
    body: d.body,
  };
}

function formatMeetingRecord(m: {
  meetingId: string;
  projectId: string;
  timestamp: Date;
  chairId: string;
  visibility: 'Internal' | 'Restricted';
  transcriptExcerpt: string;
}): MeetingRecord {
  return {
    meeting_id: m.meetingId,
    project_id: m.projectId,
    timestamp: m.timestamp,
    chair_id: m.chairId,
    visibility: m.visibility,
    transcript_excerpt: m.transcriptExcerpt,
  };
}

// Overview for Dashboard, Departments, People & Projects (strictly filtered by visibility)
knowledgeRouter.get('/overview', async (req, res) => {
  const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);

  if (allowedVis.length === 0) {
    res.json({
      departments: [],
      people: [],
      projects: [],
      documents: [],
      conflicts: [],
      restrictedNotice: 'External accounts have no internal organizational access.',
    });
    return;
  }

  const [departments, people, projects, documents, conflicts] = await Promise.all([
    prisma.department.findMany({ orderBy: { name: 'asc' } }),
    prisma.person.findMany({ orderBy: { personId: 'asc' } }),
    prisma.project.findMany({ include: { department: true }, orderBy: { projectId: 'asc' } }),
    prisma.document.findMany({
      where: { visibility: { in: allowedVis } },
      orderBy: { timestamp: 'desc' },
    }),
    prisma.conflict.findMany({ orderBy: { createdAt: 'desc' } }),
  ]);

  // Only expose projects that have at least one visible record (or no records yet)
  const visibleProjectIds = new Set(documents.map((d) => d.projectId));
  const filteredProjects =
    req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER'
      ? projects
      : projects.filter((p) => visibleProjectIds.has(p.projectId));

  res.json({
    departments,
    people,
    projects: filteredProjects,
    documents,
    conflicts: conflicts.filter((c) => visibleProjectIds.has(c.projectId)),
  });
});

// Decision & Context Timeline with optional as_of time-travel filter
knowledgeRouter.get('/timeline', async (req, res) => {
  const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
  if (allowedVis.length === 0) {
    res.json({ items: [] });
    return;
  }

  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const asOf = typeof req.query.asOf === 'string' && req.query.asOf ? new Date(req.query.asOf) : undefined;

  const [documents, meetings] = await Promise.all([
    prisma.document.findMany({
      where: {
        visibility: { in: allowedVis },
        ...(projectId ? { projectId } : {}),
        ...(asOf && !Number.isNaN(asOf.getTime()) ? { timestamp: { lte: asOf } } : {}),
      },
      orderBy: { timestamp: 'desc' },
    }),
    prisma.meeting.findMany({
      where: {
        visibility: { in: allowedVis },
        ...(projectId ? { projectId } : {}),
        ...(asOf && !Number.isNaN(asOf.getTime()) ? { timestamp: { lte: asOf } } : {}),
      },
      orderBy: { timestamp: 'desc' },
    }),
  ]);

  res.json({ documents, meetings });
});

// Smart Sidebar Tile Context Payload for a selected Project
knowledgeRouter.get('/sidebar/:projectId', async (req, res) => {
  const projectId = String(req.params.projectId);
  const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
  const viewerRole: ViewerRole = appRoleToViewerRole(req.user!.appRole);
  const asOf =
    typeof req.query.asOf === 'string' && req.query.asOf
      ? req.query.asOf
      : new Date().toISOString();

  if (allowedVis.length === 0) {
    res.json({
      restrictedBlocked: true,
      message: 'Access restricted for External role.',
      resolution: null,
      tasks: [],
      meetings: [],
    });
    return;
  }

  const [docs, meetings, tasks] = await Promise.all([
    prisma.document.findMany({
      where: { projectId, origin: 'DATASET' },
      orderBy: { timestamp: 'asc' },
    }),
    prisma.meeting.findMany({
      where: { projectId, origin: 'DATASET' },
      orderBy: { timestamp: 'asc' },
    }),
    prisma.task.findMany({
      where: { projectId, visibility: { in: allowedVis } },
      orderBy: { dueDate: 'asc' },
    }),
  ]);

  const resolution = resolveKnowledgeQuery({
    projectId,
    viewerRole,
    question: `Current authoritative state for ${projectId}`,
    asOf,
    documents: docs.map(formatDocRecord),
    meetings: meetings.map(formatMeetingRecord),
  });

  res.json({
    restrictedBlocked: resolution.restricted_blocked,
    resolution,
    tasks: resolution.restricted_blocked ? [] : tasks,
    meetings: resolution.restricted_blocked
      ? []
      : meetings.filter((m) => allowedVis.includes(m.visibility)),
  });
});

// Ask & Retrieve inside the Smart Sidebar Tile (Zero-Leak + Audit Log)
knowledgeRouter.post('/ask', async (req, res) => {
  const parsed = z
    .object({
      projectId: z.string().min(1),
      question: z.string().min(1),
      asOf: z.string().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { projectId, question, asOf } = parsed.data;
  const effectiveAsOf = asOf || new Date().toISOString();
  const viewerRole = appRoleToViewerRole(req.user!.appRole);

  const [docs, meetings] = await Promise.all([
    prisma.document.findMany({ where: { projectId, origin: 'DATASET' } }),
    prisma.meeting.findMany({ where: { projectId, origin: 'DATASET' } }),
  ]);

  let result;
  try {
    const aiRes = await fetch(buildAiServiceUrl('query'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: projectId,
        viewer_role: viewerRole,
        question,
        as_of: effectiveAsOf,
        documents: docs.map(formatDocRecord),
        meetings: meetings.map(formatMeetingRecord),
      }),
    });
    if (aiRes.ok) {
      result = await aiRes.json();
    }
  } catch {
    // Fallback to deterministic TypeScript engine if Python AI service is offline
  }

  if (!result) {
    result = resolveKnowledgeQuery({
      projectId,
      viewerRole,
      question,
      asOf: effectiveAsOf,
      documents: docs.map(formatDocRecord),
      meetings: meetings.map(formatMeetingRecord),
    });
  }

  await prisma.auditLog.create({
    data: {
      userId: req.user!.userId,
      viewerRole,
      action: 'SIDEBAR_ASK',
      projectId,
      asOf: effectiveAsOf,
      citedIds: result.source_ids ?? [],
      restrictedBlocked: Boolean(result.restricted_blocked),
    },
  });

  res.json(result);
});

// One-Click Promote live chat/note into a Decision Record (origin = LIVE so test dataset stays untouched)
knowledgeRouter.post('/promote', async (req, res) => {
  const parsed = z
    .object({
      projectId: z.string().min(1),
      title: z.string().min(1),
      body: z.string().min(1),
      visibility: z.enum(['Internal', 'Restricted']).default('Internal'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const allowedVis = getAllowedVisibilitiesForAppRole(req.user!.appRole);
  if (!allowedVis.includes(parsed.data.visibility)) {
    res.status(403).json({ error: 'Insufficient clearance for selected visibility' });
    return;
  }

  const docId = `LIVE-D-${Date.now()}`;
  const doc = await prisma.document.create({
    data: {
      docId,
      projectId: parsed.data.projectId,
      title: parsed.data.title,
      status: req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER' ? 'Approved' : 'Draft',
      timestamp: new Date(),
      authorId: req.user!.personId || req.user!.userId,
      visibility: parsed.data.visibility,
      body: parsed.data.body,
      origin: 'LIVE',
    },
  });

  res.status(201).json({ document: doc });
});
