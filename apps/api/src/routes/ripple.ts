import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { buildAiServiceUrl } from '../lib/env';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { analyzeDecisionRipple, scoreRippleBenchmark } from '../services/rippleEngine';
import { parseRippleWorkbookNode } from '../services/xlsxParser';
import { cancelCalendarEventsForDecision } from '../services/googleCalendar';

export const rippleRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

async function parseRippleUpload(file: Express.Multer.File) {
  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mimetype });
    form.append('file', blob, file.originalname);
    const aiRes = await fetch(buildAiServiceUrl('ripple/ingest'), {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    if (aiRes.ok) {
      return await aiRes.json();
    }
  } catch {
    // Fall back to native SheetJS TypeScript parser whenever Python AI service is offline or cold-starting
  }
  return parseRippleWorkbookNode(file.buffer);
}

rippleRouter.use(requireAuth);

function defaultClearanceForRole(appRole: string): 'Internal' | 'Confidential' {
  return appRole === 'ADMIN' || appRole === 'MANAGER' ? 'Confidential' : 'Internal';
}

// Import PS02_Ripple_Effect.xlsx (supports full dataset replace OR incremental unseen decisions)
rippleRouter.post(
  '/ingest',
  requireRole('ADMIN'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No .xlsx file provided' });
      return;
    }

    let parsed: any;
    try {
      parsed = await parseRippleUpload(req.file);
    } catch (err: any) {
      res.status(400).json({ error: `Invalid .xlsx workbook: ${err?.message || 'parse failed'}` });
      return;
    }

    const isIncremental = Boolean(parsed.incremental_decisions_only);

    // Sort decisions sequentially in timestamp order so reversal references stay consistent
    const sortedDecisions = [...(parsed.decisions || [])]
      .filter((d: any) => d.decision_id)
      .sort((a: any, b: any) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());

    await prisma.$transaction(
      async (tx) => {
        if (!isIncremental) {
          await tx.rippleActionLog.deleteMany();
          await tx.rippleDispatch.deleteMany();
          await tx.businessDecision.deleteMany();
          await tx.rippleDependency.deleteMany();
          await tx.rippleWorkItem.deleteMany();
          await tx.rippleEmployee.deleteMany();

          if (parsed.employees?.length) {
            await tx.rippleEmployee.createMany({
              data: parsed.employees
                .filter((e: any) => e.employee_id)
                .map((e: any) => ({
                  employeeId: e.employee_id,
                  team: e.team || 'General',
                  role: e.role || 'Associate',
                  managerId: e.manager_id || null,
                  clearance: e.clearance || 'Internal',
                })),
              skipDuplicates: true,
            });
          }

          if (parsed.work_items?.length) {
            await tx.rippleWorkItem.createMany({
              data: parsed.work_items
                .filter((w: any) => w.work_id)
                .map((w: any) => ({
                  workId: w.work_id,
                  programId: w.program_id,
                  deliverable: w.deliverable || '',
                  ownerId: w.owner_id,
                  team: w.team || '',
                  status: w.status || 'Open',
                  dueDate: w.due_date ? String(w.due_date).slice(0, 10) : null,
                  visibility: w.visibility || 'Internal',
                })),
              skipDuplicates: true,
            });
          }

          if (parsed.dependencies?.length) {
            await tx.rippleDependency.createMany({
              data: parsed.dependencies
                .filter((dep: any) => dep.dependent_work_id && dep.prerequisite_work_id)
                .map((dep: any) => ({
                  dependentWorkId: dep.dependent_work_id,
                  prerequisiteWorkId: dep.prerequisite_work_id,
                  relationship: dep.relationship || 'requires',
                })),
              skipDuplicates: true,
            });
          }

          if (sortedDecisions.length > 0) {
            await tx.businessDecision.createMany({
              data: sortedDecisions.map((d: any) => ({
                decisionId: d.decision_id,
                timestamp: d.timestamp ? new Date(d.timestamp) : new Date(),
                programId: d.program_id,
                rootWorkId: d.root_work_id,
                deciderId: d.decider_id,
                decisionType: d.decision_type,
                status: d.status || 'Draft',
                visibility: d.visibility || 'Internal',
                reversesId: d.reverses_id || null,
                decisionText: d.decision_text || '',
              })),
              skipDuplicates: true,
            });
          }
        } else {
          for (const d of sortedDecisions) {
            await tx.businessDecision.upsert({
              where: { decisionId: d.decision_id },
              update: {
                timestamp: d.timestamp ? new Date(d.timestamp) : new Date(),
                programId: d.program_id,
                rootWorkId: d.root_work_id,
                deciderId: d.decider_id,
                decisionType: d.decision_type,
                status: d.status || 'Draft',
                visibility: d.visibility || 'Internal',
                reversesId: d.reverses_id || null,
                decisionText: d.decision_text || '',
              },
              create: {
                decisionId: d.decision_id,
                timestamp: d.timestamp ? new Date(d.timestamp) : new Date(),
                programId: d.program_id,
                rootWorkId: d.root_work_id,
                deciderId: d.decider_id,
                decisionType: d.decision_type,
                status: d.status || 'Draft',
                visibility: d.visibility || 'Internal',
                reversesId: d.reverses_id || null,
                decisionText: d.decision_text || '',
              },
            });
          }
        }

        if (sortedDecisions.length > 0) {
          await tx.rippleActionLog.createMany({
            data: sortedDecisions.map((d: any) => ({
              decisionId: d.decision_id,
              actor: req.user!.name,
              eventType: 'INGESTED',
              detail: `${d.status || 'Draft'} ${d.decision_type} (${d.visibility || 'Internal'}) ingested from ${req.file!.originalname}`,
            })),
          });
        }
      },
      { maxWait: 15_000, timeout: 60_000 }
    );

    res.status(201).json({
      status: isIncremental ? 'INCREMENTAL_INGESTED' : 'INGESTED',
      incremental: isIncremental,
      counts: parsed.counts,
    });
  })
);

// Manual Decision Intake (introduce new Approved, Draft, or Reverse decisions directly)
rippleRouter.post(
  '/decisions',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        decisionId: z.string().min(1),
        programId: z.string().min(1),
        rootWorkId: z.string().min(1),
        decisionType: z.string().min(1),
        status: z.enum(['Approved', 'Draft']),
        visibility: z.enum(['Internal', 'Confidential']),
        reversesId: z.string().optional().nullable(),
        decisionText: z.string().min(1),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;
    const created = await prisma.$transaction(async (tx) => {
      const dec = await tx.businessDecision.upsert({
        where: { decisionId: d.decisionId },
        update: {
          programId: d.programId,
          rootWorkId: d.rootWorkId,
          deciderId: req.user!.personId || req.user!.name,
          decisionType: d.decisionType,
          status: d.status,
          visibility: d.visibility,
          reversesId: d.reversesId || null,
          decisionText: d.decisionText,
          timestamp: new Date(),
        },
        create: {
          decisionId: d.decisionId,
          programId: d.programId,
          rootWorkId: d.rootWorkId,
          deciderId: req.user!.personId || req.user!.name,
          decisionType: d.decisionType,
          status: d.status,
          visibility: d.visibility,
          reversesId: d.reversesId || null,
          decisionText: d.decisionText,
          timestamp: new Date(),
        },
      });

      await tx.rippleActionLog.create({
        data: {
          decisionId: dec.decisionId,
          actor: req.user!.name,
          eventType: 'INGESTED',
          detail: `Submitted ${d.status} ${d.decisionType} (${d.visibility})`,
        },
      });
      return dec;
    });

    res.status(201).json({ decision: created });
  })
);

// Edit an existing business decision (Admin / Manager)
rippleRouter.patch(
  '/decisions/:decisionId',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const decisionId = String(req.params.decisionId);
    const parsed = z
      .object({
        programId: z.string().min(1).optional(),
        rootWorkId: z.string().min(1).optional(),
        decisionType: z.string().min(1).optional(),
        status: z.enum(['Approved', 'Draft']).optional(),
        visibility: z.enum(['Internal', 'Confidential']).optional(),
        reversesId: z.string().nullable().optional(),
        decisionText: z.string().min(1).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.businessDecision.findUnique({ where: { decisionId } });
    if (!existing) {
      res.status(404).json({ error: 'Decision not found' });
      return;
    }

    const d = parsed.data;
    const updated = await prisma.$transaction(async (tx) => {
      const dec = await tx.businessDecision.update({
        where: { decisionId },
        data: {
          ...(d.programId !== undefined ? { programId: d.programId } : {}),
          ...(d.rootWorkId !== undefined ? { rootWorkId: d.rootWorkId } : {}),
          ...(d.decisionType !== undefined ? { decisionType: d.decisionType } : {}),
          ...(d.status !== undefined ? { status: d.status } : {}),
          ...(d.visibility !== undefined ? { visibility: d.visibility } : {}),
          ...(d.reversesId !== undefined ? { reversesId: d.reversesId } : {}),
          ...(d.decisionText !== undefined ? { decisionText: d.decisionText } : {}),
        },
      });

      await tx.rippleActionLog.create({
        data: {
          decisionId,
          actor: req.user!.name,
          eventType: 'UPDATED',
          detail: `Updated decision (${dec.status} · ${dec.decisionType} · ${dec.visibility})`,
        },
      });
      return dec;
    });

    res.json({ decision: updated });
  })
);

// Delete a business decision and its cascade dispatches (Admin / Manager)
rippleRouter.delete(
  '/decisions/:decisionId',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const decisionId = String(req.params.decisionId);
    const existing = await prisma.businessDecision.findUnique({ where: { decisionId } });
    if (!existing) {
      res.status(404).json({ error: 'Decision not found' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.rippleActionLog.deleteMany({ where: { decisionId } });
      await tx.businessDecision.delete({ where: { decisionId } });
    });

    res.json({ deleted: decisionId });
  })
);

// List Decision Inbox items with precomputed ripple counts + redaction for viewer
rippleRouter.get(
  '/decisions',
  asyncHandler(async (req, res) => {
    const requestedClearance =
      req.query.clearance === 'Internal' || req.query.clearance === 'Confidential'
        ? req.query.clearance
        : defaultClearanceForRole(req.user!.appRole);

    const effectiveClearance =
      req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER'
        ? requestedClearance
        : 'Internal';

    const [decisions, workItems, dependencies, employees, dispatches] = await Promise.all([
      prisma.businessDecision.findMany({ orderBy: { timestamp: 'desc' } }),
      prisma.rippleWorkItem.findMany(),
      prisma.rippleDependency.findMany(),
      prisma.rippleEmployee.findMany(),
      prisma.rippleDispatch.findMany(),
    ]);

    const dispatchCountByDecision = new Map<string, { sent: number; acknowledged: number }>();
    for (const disp of dispatches) {
      const entry = dispatchCountByDecision.get(disp.decisionId) ?? { sent: 0, acknowledged: 0 };
      entry.sent += 1;
      if (disp.acknowledged) entry.acknowledged += 1;
      dispatchCountByDecision.set(disp.decisionId, entry);
    }

    const summaries = decisions.map((d) => {
      const ripple = analyzeDecisionRipple({
        decisionId: d.decisionId,
        decisions,
        workItems,
        dependencies,
        employees,
        viewerClearance: effectiveClearance,
      });
      const disp = dispatchCountByDecision.get(d.decisionId) ?? { sent: 0, acknowledged: 0 };
      return {
        decisionId: ripple.decisionId,
        timestamp: ripple.timestamp,
        programId: ripple.programId,
        rootWorkId: ripple.rootWorkId,
        decisionType: ripple.decisionType,
        status: ripple.status,
        visibility: ripple.visibility,
        reversesId: ripple.reversesId,
        reversedByDecisionId: ripple.reversedByDecisionId,
        triggersActions: ripple.triggersActions,
        isReversal: ripple.isReversal,
        redactedForViewer: ripple.redactedForViewer,
        displayText: ripple.displayText,
        affectedWorkCount: ripple.affectedWorkCount,
        indirectWorkCount: ripple.indirectWorkIds.length,
        notifiedStakeholdersCount: ripple.notifiedStakeholdersCount,
        dispatchedCount: disp.sent,
        acknowledgedCount: disp.acknowledged,
      };
    });

    res.json({
      viewerClearance: effectiveClearance,
      decisions: summaries,
    });
  })
);

rippleRouter.get(
  '/decisions/:decisionId',
  asyncHandler(async (req, res) => {
    const decisionId = String(req.params.decisionId);
    const requestedClearance =
      req.query.clearance === 'Internal' || req.query.clearance === 'Confidential'
        ? req.query.clearance
        : defaultClearanceForRole(req.user!.appRole);

    const effectiveClearance =
      req.user!.appRole === 'ADMIN' || req.user!.appRole === 'MANAGER'
        ? requestedClearance
        : 'Internal';

    const [decisions, workItems, dependencies, employees, dispatches, actionLogs] = await Promise.all([
      prisma.businessDecision.findMany(),
      prisma.rippleWorkItem.findMany(),
      prisma.rippleDependency.findMany(),
      prisma.rippleEmployee.findMany(),
      prisma.rippleDispatch.findMany({ where: { decisionId }, orderBy: { recipientId: 'asc' } }),
      prisma.rippleActionLog.findMany({ where: { decisionId }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);

    try {
      const analysis = analyzeDecisionRipple({
        decisionId,
        decisions,
        workItems,
        dependencies,
        employees,
        viewerClearance: effectiveClearance,
      });
      res.json({ analysis, dispatches, actionLogs });
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  })
);

// Dispatch safe notifications; if this is a Reversal, automatically mark prior decision's dispatches WITHDRAWN
rippleRouter.post(
  '/decisions/:decisionId/dispatch',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const decisionId = String(req.params.decisionId);
    const [decisions, workItems, dependencies, employees] = await Promise.all([
      prisma.businessDecision.findMany(),
      prisma.rippleWorkItem.findMany(),
      prisma.rippleDependency.findMany(),
      prisma.rippleEmployee.findMany(),
    ]);

    let analysis;
    try {
      analysis = analyzeDecisionRipple({
        decisionId,
        decisions,
        workItems,
        dependencies,
        employees,
        viewerClearance: 'Confidential',
      });
    } catch (err: any) {
      res.status(404).json({ error: err.message });
      return;
    }

    if (!analysis.triggersActions) {
      res.status(400).json({ error: 'R1: Draft decisions cannot dispatch downstream notifications.' });
      return;
    }

    const created = await prisma.$transaction(async (tx) => {
      await tx.rippleDispatch.deleteMany({ where: { decisionId } });
      const rows = [];
      for (const s of analysis.notifiedStakeholders) {
        const row = await tx.rippleDispatch.create({
          data: {
            decisionId,
            recipientId: s.employeeId,
            recipientTeam: s.team,
            workIds: s.workItems.map((w) => w.workId),
            safeMessage: s.safeMessage,
            redacted: s.redacted,
            status: 'PENDING',
            dispatchedBy: req.user!.name,
          },
        });
        rows.push(row);
      }

      await tx.rippleActionLog.create({
        data: {
          decisionId,
          actor: req.user!.name,
          eventType: 'DISPATCHED',
          detail: `Dispatched ${rows.length} targeted notifications (${rows.filter((r) => r.redacted).length} redacted per R4)`,
        },
      });

      // R5: Withdraw prior actions of the reversed decision
      if (analysis.isReversal && analysis.reversesId) {
        const withdrawn = await tx.rippleDispatch.updateMany({
          where: { decisionId: analysis.reversesId },
          data: { status: 'WITHDRAWN' },
        });
        await tx.rippleActionLog.create({
          data: {
            decisionId: analysis.reversesId,
            actor: req.user!.name,
            eventType: 'WITHDRAWN',
            detail: `Actions withdrawn by reversal ${decisionId} (${withdrawn.count} notifications marked WITHDRAWN)`,
          },
        });
      }

      return rows;
    });

    if (analysis.isReversal && analysis.reversesId) {
      void cancelCalendarEventsForDecision(analysis.reversesId).catch(() => {});
    }

    res.status(201).json({ dispatches: created });
  })
);

// Undispatch / recall previously sent notifications cleanly while preserving RippleActionLog & cancelling Calendar events
rippleRouter.post(
  '/decisions/:decisionId/undispatch',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const decisionId = String(req.params.decisionId);
    const existingCount = await prisma.rippleDispatch.count({ where: { decisionId } });
    if (existingCount === 0) {
      res.status(400).json({ error: 'No dispatched notifications exist for this decision.' });
      return;
    }

    const deleted = await prisma.$transaction(async (tx) => {
      const removed = await tx.rippleDispatch.deleteMany({ where: { decisionId } });
      await tx.rippleActionLog.create({
        data: {
          decisionId,
          actor: req.user!.name,
          eventType: 'UNDISPATCHED',
          detail: `Undispatched ${removed.count} notification(s) (recalled from stakeholder To-Do; governance log retained)`,
        },
      });
      return removed;
    });

    void cancelCalendarEventsForDecision(decisionId).catch(() => {});

    res.json({ undispatchedCount: deleted.count });
  })
);

// Update stakeholder status (ACKNOWLEDGED / PENDING / BLOCKED) + optional feedback note
rippleRouter.patch(
  '/dispatches/:id/ack',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        acknowledged: z.boolean(),
        status: z.enum(['PENDING', 'ACKNOWLEDGED', 'BLOCKED']).optional(),
        feedbackNote: z.string().max(400).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const id = String(req.params.id);
    const existing = await prisma.rippleDispatch.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'Dispatch record not found' });
      return;
    }

    const nextStatus = parsed.data.status ?? (parsed.data.acknowledged ? 'ACKNOWLEDGED' : 'PENDING');
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.rippleDispatch.update({
        where: { id },
        data: {
          acknowledged: parsed.data.acknowledged,
          status: nextStatus,
          ...(parsed.data.feedbackNote !== undefined ? { feedbackNote: parsed.data.feedbackNote } : {}),
        },
      });

      await tx.rippleActionLog.create({
        data: {
          decisionId: existing.decisionId,
          actor: `${existing.recipientId} (${req.user!.name})`,
          eventType: parsed.data.feedbackNote ? 'FEEDBACK' : 'ACKNOWLEDGED',
          detail: parsed.data.feedbackNote
            ? `Status -> ${nextStatus}: "${parsed.data.feedbackNote}"`
            : `Stakeholder ${existing.recipientId} marked ${nextStatus}`,
        },
      });

      return row;
    });
    res.json({ dispatch: updated });
  })
);

// 10-Mark Jury Benchmark Evaluator (runs all decisions or uploaded unseen test workbook sequentially)
rippleRouter.post(
  '/evaluate',
  requireRole('ADMIN', 'MANAGER'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const [existingDecisions, workItems, dependencies, employees] = await Promise.all([
      prisma.businessDecision.findMany(),
      prisma.rippleWorkItem.findMany(),
      prisma.rippleDependency.findMany(),
      prisma.rippleEmployee.findMany(),
    ]);

    let targetDecisions = existingDecisions;
    let evalWorkItems = workItems;
    let evalDependencies = dependencies;
    let evalEmployees = employees;
    let truthRows: any[] = [];

    if (req.file) {
      let parsed: any;
      try {
        parsed = await parseRippleUpload(req.file);
      } catch (err: any) {
        res.status(400).json({ error: `Invalid Jury .xlsx workbook: ${err?.message || 'parse failed'}` });
        return;
      }
      if (!parsed.incremental_decisions_only) {
        if (parsed.employees?.length) {
          evalEmployees = parsed.employees.filter((e: any) => e.employee_id).map((e: any) => ({
            employeeId: e.employee_id,
            team: e.team || 'General',
            role: e.role || 'Associate',
            managerId: e.manager_id || null,
            clearance: e.clearance || 'Internal',
          }));
        }
        if (parsed.work_items?.length) {
          evalWorkItems = parsed.work_items.filter((w: any) => w.work_id).map((w: any) => ({
            workId: w.work_id,
            programId: w.program_id,
            deliverable: w.deliverable || '',
            ownerId: w.owner_id,
            team: w.team || '',
            status: w.status || 'Open',
            dueDate: w.due_date ? String(w.due_date).slice(0, 10) : null,
            visibility: w.visibility || 'Internal',
          }));
        }
        if (parsed.dependencies?.length) {
          evalDependencies = parsed.dependencies
            .filter((dep: any) => dep.dependent_work_id && dep.prerequisite_work_id)
            .map((dep: any, idx: number) => ({
              id: `eval-dep-${idx}`,
              dependentWorkId: dep.dependent_work_id,
              prerequisiteWorkId: dep.prerequisite_work_id,
              relationship: dep.relationship || 'requires',
            }));
        }
      }
      if (parsed.decisions?.length) {
        const mapped = parsed.decisions.map((d: any) => ({
          decisionId: d.decision_id,
          timestamp: d.timestamp ? new Date(d.timestamp) : new Date(),
          programId: d.program_id,
          rootWorkId: d.root_work_id,
          deciderId: d.decider_id,
          decisionType: d.decision_type,
          status: d.status || 'Draft',
          visibility: d.visibility || 'Internal',
          reversesId: d.reverses_id || null,
          decisionText: d.decision_text || '',
        }));
        truthRows = parsed.decisions
          .filter(
            (d: any) =>
              d.expected_work_ids ||
              d.expected_affected_work ||
              d.expected_recipient_ids ||
              d.expected_stakeholders ||
              d.expected_triggers_actions !== undefined ||
              d.expected_redacted !== undefined
          )
          .map((d: any) => {
            const rawWork = d.expected_work_ids ?? d.expected_affected_work;
            const rawRecipients = d.expected_recipient_ids ?? d.expected_stakeholders;
            const parseBool = (val: any) =>
              val === undefined || val === null
                ? undefined
                : typeof val === 'boolean'
                ? val
                : String(val).trim().toLowerCase() === 'true';
            return {
              decision_id: d.decision_id,
              expected_work_ids: rawWork
                ? String(rawWork).split(/[;,]/).map((s: string) => s.trim()).filter(Boolean)
                : undefined,
              expected_recipient_ids: rawRecipients
                ? String(rawRecipients).split(/[;,]/).map((s: string) => s.trim()).filter(Boolean)
                : undefined,
              expected_triggers_actions: parseBool(d.expected_triggers_actions),
              expected_redacted: parseBool(d.expected_redacted),
            };
          });
        targetDecisions = mapped;
      }
    }

    const report = scoreRippleBenchmark({
      decisions: targetDecisions,
      contextDecisions: existingDecisions,
      workItems: evalWorkItems,
      dependencies: evalDependencies,
      employees: evalEmployees,
      truthRows,
    });

    res.json(report);
  })
);
