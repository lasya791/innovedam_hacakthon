import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { EvaluationQuerySchema, EvaluationWeightsSchema } from '@nexus/shared';
import { prisma } from '../lib/prisma';
import { buildAiServiceUrl } from '../lib/env';
import { requireAuth, requireRole } from '../middleware/auth';
import { resolveKnowledgeQuery, scoreEvaluationBatch } from '../services/knowledgeEngine';
import { parseKnowledgeWorkbookNode } from '../services/xlsxParser';

export const adminRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// Admin Upload: auto-segregates .xlsx into Review Queue OR runs Jury Evaluation Batch
adminRouter.post(
  '/admin/upload',
  requireAuth,
  requireRole('ADMIN'),
  upload.single('file'),
  async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No .xlsx file provided' });
      return;
    }

    const form = new FormData();
    const blob = new Blob([new Uint8Array(req.file.buffer)], { type: req.file.mimetype });
    form.append('file', blob, req.file.originalname);

    let parsed: any;
    try {
      const aiRes = await fetch(buildAiServiceUrl('ingest/xlsx'), {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(8000),
      });
      if (aiRes.ok) {
        parsed = await aiRes.json();
      }
    } catch {
      // Fallback to native SheetJS parser
    }

    if (!parsed) {
      try {
        parsed = parseKnowledgeWorkbookNode(req.file.buffer);
      } catch (err: any) {
        res.status(400).json({ error: `Could not parse .xlsx workbook: ${err?.message}` });
        return;
      }
    }

    const job = await prisma.ingestionJob.create({
      data: {
        filename: req.file.originalname,
        uploadedBy: req.user!.userId,
        status: parsed.mode === 'EVALUATION_ONLY' ? 'COMPLETED' : 'REVIEW_READY',
        summaryJson: {
          mode: parsed.mode,
          counts: parsed.counts,
          training: parsed.training,
          parsedPayload: {
            departments: parsed.departments,
            people: parsed.people,
            projects: parsed.projects,
            documents: parsed.documents,
            messages: parsed.messages,
            tasks: parsed.tasks,
            meetings: parsed.meetings,
            access_rules: parsed.access_rules,
            queries: parsed.queries,
          },
        },
        items: {
          create: (parsed.review_items || []).slice(0, 500).map((item: any) => ({
            entityType: item.entity_type,
            payloadJson: item.payload,
            confidenceScore: item.confidence_score ?? 0.9,
            conflictFlag: Boolean(item.conflict_flag),
            approvalStatus: 'PENDING',
          })),
        },
      },
      include: { items: { take: 100 } },
    });

    res.status(201).json({ job, parsed });
  }
);

adminRouter.get('/admin/jobs', requireAuth, requireRole('ADMIN'), async (_req, res) => {
  const jobs = await prisma.ingestionJob.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      items: {
        take: 100,
        orderBy: [{ conflictFlag: 'desc' }, { confidenceScore: 'asc' }],
      },
    },
  });
  res.json({ jobs });
});

// Approve an ingestion job -> commits auto-segregated People, Departments, Projects, Documents, Messages, Tasks, Meetings
adminRouter.post('/admin/jobs/:jobId/approve', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const jobId = String(req.params.jobId);
  const job = await prisma.ingestionJob.findUnique({ where: { id: jobId } });
  if (!job) {
    res.status(404).json({ error: 'Ingestion job not found' });
    return;
  }

  const summary = (job.summaryJson as any) || {};
  const payload = summary.parsedPayload;
  if (!payload) {
    res.status(400).json({ error: 'Job contains no dataset payload to commit' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    for (const dept of payload.departments || []) {
      await tx.department.upsert({
        where: { name: dept.name },
        update: {},
        create: { name: dept.name },
      });
    }

    for (const person of payload.people || []) {
      if (!person.person_id) continue;
      await tx.person.upsert({
        where: { personId: person.person_id },
        update: { name: person.name, team: person.team, role: person.role },
        create: {
          personId: person.person_id,
          name: person.name,
          team: person.team || 'General',
          role: person.role || 'Contributor',
          origin: 'DATASET',
        },
      });
    }

    for (const proj of payload.projects || []) {
      if (!proj.project_id) continue;
      await tx.project.upsert({
        where: { projectId: proj.project_id },
        update: { name: proj.project || proj.name || proj.project_id },
        create: {
          projectId: proj.project_id,
          name: proj.project || proj.name || proj.project_id,
          origin: 'DATASET',
        },
      });
    }

    if (payload.access_rules) {
      for (const [viewerRole, visList] of Object.entries(payload.access_rules)) {
        if (!['External', 'Staff', 'Manager'].includes(viewerRole)) continue;
        await tx.accessRule.upsert({
          where: { viewerRole: viewerRole as any },
          update: { allowedVisibility: visList as any },
          create: { viewerRole: viewerRole as any, allowedVisibility: visList as any },
        });
      }
    }

    for (const doc of payload.documents || []) {
      if (!doc.doc_id || !doc.project_id) continue;
      await tx.document.upsert({
        where: { docId: doc.doc_id },
        update: {
          title: doc.title || 'Untitled',
          status: doc.status || 'Draft',
          timestamp: doc.timestamp ? new Date(doc.timestamp) : new Date(),
          authorId: doc.author_id || 'UNKNOWN',
          visibility: doc.visibility === 'Restricted' ? 'Restricted' : 'Internal',
          supersedesDoc: doc.supersedes_doc || null,
          body: doc.body || '',
        },
        create: {
          docId: doc.doc_id,
          projectId: doc.project_id,
          title: doc.title || 'Untitled',
          status: doc.status || 'Draft',
          timestamp: doc.timestamp ? new Date(doc.timestamp) : new Date(),
          authorId: doc.author_id || 'UNKNOWN',
          visibility: doc.visibility === 'Restricted' ? 'Restricted' : 'Internal',
          supersedesDoc: doc.supersedes_doc || null,
          body: doc.body || '',
          origin: 'DATASET',
        },
      });
    }

    for (const msg of payload.messages || []) {
      if (!msg.message_id || !msg.project_id) continue;
      await tx.message.upsert({
        where: { messageId: msg.message_id },
        update: { body: msg.body || '' },
        create: {
          messageId: msg.message_id,
          projectId: msg.project_id,
          timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
          authorId: msg.author_id || 'UNKNOWN',
          channel: msg.channel || 'chat',
          visibility: msg.visibility === 'Restricted' ? 'Restricted' : 'Internal',
          body: msg.body || '',
          origin: 'DATASET',
        },
      });
    }

    for (const task of payload.tasks || []) {
      if (!task.task_id || !task.project_id) continue;
      await tx.task.upsert({
        where: { taskId: task.task_id },
        update: { status: task.status || 'Open', title: task.title || 'Task' },
        create: {
          taskId: task.task_id,
          projectId: task.project_id,
          ownerId: task.owner_id || 'UNKNOWN',
          title: task.title || 'Task',
          status: task.status || 'Open',
          dueDate: task.due_date ? new Date(task.due_date) : null,
          sourceDoc: task.source_doc || null,
          visibility: task.visibility === 'Restricted' ? 'Restricted' : 'Internal',
          origin: 'DATASET',
        },
      });
    }

    for (const mt of payload.meetings || []) {
      if (!mt.meeting_id || !mt.project_id) continue;
      await tx.meeting.upsert({
        where: { meetingId: mt.meeting_id },
        update: { transcriptExcerpt: mt.transcript_excerpt || '' },
        create: {
          meetingId: mt.meeting_id,
          projectId: mt.project_id,
          timestamp: mt.timestamp ? new Date(mt.timestamp) : new Date(),
          chairId: mt.chair_id || 'UNKNOWN',
          visibility: mt.visibility === 'Restricted' ? 'Restricted' : 'Internal',
          transcriptExcerpt: mt.transcript_excerpt || '',
          origin: 'DATASET',
        },
      });
    }

    await tx.ingestionReviewItem.updateMany({
      where: { jobId: job.id },
      data: { approvalStatus: 'APPROVED' },
    });

    await tx.ingestionJob.update({
      where: { id: job.id },
      data: { status: 'COMPLETED' },
    });
  }, { maxWait: 15_000, timeout: 60_000 });

  res.json({ status: 'COMMITTED', jobId: job.id });
});

// Single-case Dry-Run / Judge Evaluation endpoint
adminRouter.post('/evaluate/query', requireAuth, requireRole('ADMIN', 'MANAGER'), async (req, res) => {
  const parsed = EvaluationQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { project_id, viewer_role, question, as_of, query_id } = parsed.data;
  const [docs, meetings] = await Promise.all([
    prisma.document.findMany({ where: { projectId: project_id, origin: 'DATASET' } }),
    prisma.meeting.findMany({ where: { projectId: project_id, origin: 'DATASET' } }),
  ]);

  const result = resolveKnowledgeQuery({
    projectId: project_id,
    viewerRole: viewer_role,
    question,
    asOf: as_of,
    documents: docs.map((d) => ({
      doc_id: d.docId,
      project_id: d.projectId,
      title: d.title,
      status: d.status,
      timestamp: d.timestamp,
      author_id: d.authorId,
      visibility: d.visibility,
      supersedes_doc: d.supersedesDoc,
      body: d.body,
    })),
    meetings: meetings.map((m) => ({
      meeting_id: m.meetingId,
      project_id: m.projectId,
      timestamp: m.timestamp,
      chair_id: m.chairId,
      visibility: m.visibility,
      transcript_excerpt: m.transcriptExcerpt,
    })),
  });
  result.query_id = query_id;

  res.json(result);
});

// Batch Evaluation endpoint for Practice_Queries / JURY_ONLY_Validation.xlsx
adminRouter.post('/evaluate/batch', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const parsed = z
    .object({
      queries: z.array(
        EvaluationQuerySchema.extend({
          expected_value: z.string().optional(),
          expected_rationale: z.string().optional(),
          expected_source_ids: z.string().optional(),
          expected_restricted_blocked: z.boolean().optional(),
        })
      ),
      weights: EvaluationWeightsSchema.optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const [docs, meetings] = await Promise.all([
    prisma.document.findMany({ where: { origin: 'DATASET' } }),
    prisma.meeting.findMany({ where: { origin: 'DATASET' } }),
  ]);

  const report = scoreEvaluationBatch({
    queries: parsed.data.queries,
    weights: parsed.data.weights,
    documents: docs.map((d) => ({
      doc_id: d.docId,
      project_id: d.projectId,
      title: d.title,
      status: d.status,
      timestamp: d.timestamp,
      author_id: d.authorId,
      visibility: d.visibility,
      supersedes_doc: d.supersedesDoc,
      body: d.body,
    })),
    meetings: meetings.map((m) => ({
      meeting_id: m.meetingId,
      project_id: m.projectId,
      timestamp: m.timestamp,
      chair_id: m.chairId,
      visibility: m.visibility,
      transcript_excerpt: m.transcriptExcerpt,
    })),
  });

  res.json(report);
});
