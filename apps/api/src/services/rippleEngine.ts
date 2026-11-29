export interface RippleEmployeeRecord {
  employeeId: string;
  team: string;
  role: string;
  managerId: string | null;
  clearance: string;
}

export interface RippleWorkItemRecord {
  workId: string;
  programId: string;
  deliverable: string;
  ownerId: string;
  team: string;
  status: string; // Open | Closed
  dueDate?: string | null;
  visibility: string; // Internal | Confidential
}

export interface RippleDependencyRecord {
  dependentWorkId: string;
  prerequisiteWorkId: string;
  relationship: string;
}

export interface BusinessDecisionRecord {
  decisionId: string;
  timestamp: Date | string;
  programId: string;
  rootWorkId: string;
  deciderId: string;
  decisionType: string;
  status: string; // Approved | Draft
  visibility: string; // Internal | Confidential
  reversesId?: string | null;
  decisionText: string;
}

function decisionActionDirective(decisionType: string, isReversal: boolean): string {
  if (isReversal) {
    return 'halt prior adjustments, restore baseline scope, and confirm rollback readiness';
  }
  const t = decisionType.toLowerCase();
  if (t.includes('budget')) return 'reassess resource allocation and adjust delivery scope';
  if (t.includes('reschedule')) return 're-sequence milestone dates and update downstream commitments';
  if (t.includes('cancel')) return 'halt active work, close obligations, and notify dependent partners';
  if (t.includes('suspend')) return 'pause execution immediately and preserve current handoff state';
  if (t.includes('scope')) return 'review updated deliverable specifications and capacity';
  return 'apply the updated operational instruction';
}

function buildSafeActionContext(decision: BusinessDecisionRecord, isReversal: boolean): string {
  const directive = decisionActionDirective(decision.decisionType, isReversal);
  if (isReversal) {
    return `[Confidential Context Redacted] Prior ${decision.decisionType.toLowerCase()} for ${decision.programId} has been reversed. Please ${directive}.`;
  }
  return `[Confidential Context Redacted] Approved ${decision.decisionType} impacts ${decision.programId}. Please ${directive} without disclosing restricted details.`;
}

function buildTailoredStakeholderMessage(params: {
  decision: BusinessDecisionRecord;
  isReversal: boolean;
  needsRedaction: boolean;
  workItems: Array<{
    workId: string;
    deliverable: string;
    dueDate?: string | null;
    depth: number;
    viaWorkId?: string | null;
  }>;
}): string {
  const { decision, isReversal, needsRedaction, workItems } = params;
  const directive = decisionActionDirective(decision.decisionType, isReversal);
  const workSummary = workItems
    .map((w) => {
      const impactKind =
        w.depth === 0
          ? 'direct root'
          : w.depth === 1
            ? `direct dependent of ${w.viaWorkId}`
            : `indirect impact via ${w.viaWorkId}`;
      const due = w.dueDate ? `, due ${w.dueDate}` : '';
      return `${w.workId} (${w.deliverable}, ${impactKind}${due})`;
    })
    .join('; ');

  if (needsRedaction) {
    return `[Confidential Context Redacted] ${decision.decisionType} on ${decision.programId} affects your open deliverables: ${workSummary}. Action required: ${directive}. Restricted rationale omitted per R4.`;
  }

  const reversalNote = isReversal ? `Reversal of ${decision.reversesId}: ` : '';
  return `${decision.decisionId} (${decision.programId}) — ${reversalNote}${decision.decisionText} | Your affected work: ${workSummary}. Action: ${directive}.`;
}

export function analyzeDecisionRipple(params: {
  decisionId: string;
  decisions: BusinessDecisionRecord[];
  workItems: RippleWorkItemRecord[];
  dependencies: RippleDependencyRecord[];
  employees: RippleEmployeeRecord[];
  viewerClearance?: 'Internal' | 'Confidential';
}) {
  const {
    decisionId,
    decisions,
    workItems,
    dependencies,
    employees,
    viewerClearance = 'Confidential',
  } = params;

  const decById = new Map(decisions.map((d) => [d.decisionId, d]));
  const decision = decById.get(decisionId);
  if (!decision) {
    throw new Error(`Decision ${decisionId} not found`);
  }

  // Check if a later Approved reversal decision reverses THIS decision
  const reversedBy = decisions.find(
    (d) =>
      d.status === 'Approved' &&
      (d.decisionType === 'Reverse' || Boolean(d.reversesId)) &&
      d.reversesId === decisionId
  );

  const empById = new Map(employees.map((e) => [e.employeeId, e]));
  const workById = new Map(workItems.map((w) => [w.workId, w]));

  const adj = new Map<string, string[]>();
  for (const dep of dependencies) {
    const list = adj.get(dep.prerequisiteWorkId) ?? [];
    list.push(dep.dependentWorkId);
    adj.set(dep.prerequisiteWorkId, list);
  }

  // R5: Reversals evaluate using the referenced decision's affected scope
  const isReversal = decision.decisionType === 'Reverse' || Boolean(decision.reversesId);
  const targetDecision = isReversal && decision.reversesId ? decById.get(decision.reversesId) : undefined;
  const rootWorkId = (targetDecision ?? decision).rootWorkId;

  // R1: Only Approved decisions trigger downstream actions
  const isApproved = decision.status === 'Approved';

  // R2 & R3: Transitive BFS from rootWorkId across Open and Closed work items
  const affectedWork: Array<RippleWorkItemRecord & { depth: number; viaWorkId: string | null }> = [];
  const visited = new Set<string>();

  if (rootWorkId && workById.has(rootWorkId)) {
    const queue: Array<{ wid: string; depth: number; via: string | null }> = [
      { wid: rootWorkId, depth: 0, via: null },
    ];
    visited.add(rootWorkId);

    while (queue.length > 0) {
      const { wid, depth, via } = queue.shift()!;
      const item = workById.get(wid)!;
      affectedWork.push({ ...item, depth, viaWorkId: via });

      for (const nextId of adj.get(wid) ?? []) {
        if (!visited.has(nextId) && workById.has(nextId)) {
          visited.add(nextId);
          queue.push({ wid: nextId, depth: depth + 1, via: wid });
        }
      }
    }
  }

  // R4: Redaction check for current viewer
  const decIsConfidential = decision.visibility === 'Confidential';
  const redactedForViewer = decIsConfidential && viewerClearance !== 'Confidential';

  const ownerItemsMap = new Map<
    string,
    {
      emp: RippleEmployeeRecord | undefined;
      team: string;
      workItems: Array<{
        workId: string;
        deliverable: string;
        dueDate: string | null | undefined;
        depth: number;
        viaWorkId: string | null;
        visibility: string;
      }>;
    }
  >();

  const closedTraversed: Array<{
    workId: string;
    ownerId: string;
    deliverable: string;
    reason: string;
  }> = [];

  for (const w of affectedWork) {
    const hideWorkDetails = viewerClearance !== 'Confidential' && w.visibility === 'Confidential';
    const visibleDeliverable = hideWorkDetails ? '[Confidential Deliverable]' : w.deliverable;

    if (w.status !== 'Open') {
      closedTraversed.push({
        workId: w.workId,
        ownerId: w.ownerId,
        deliverable: visibleDeliverable,
        reason: 'Closed work traversed for dependencies; owner not notified for closed item (R3)',
      });
      continue;
    }

    if (!isApproved) continue;

    if (!ownerItemsMap.has(w.ownerId)) {
      const emp = empById.get(w.ownerId);
      ownerItemsMap.set(w.ownerId, {
        emp,
        team: emp?.team ?? w.team,
        workItems: [],
      });
    }

    ownerItemsMap.get(w.ownerId)!.workItems.push({
      workId: w.workId,
      deliverable: visibleDeliverable,
      dueDate: w.dueDate,
      depth: w.depth,
      viaWorkId: w.viaWorkId,
      visibility: w.visibility,
    });
  }

  const notifiedStakeholders = Array.from(ownerItemsMap.entries())
    .map(([ownerId, info]) => {
      const empClearance = info.emp?.clearance ?? 'Internal';
      const recipientNeedsRedaction = decIsConfidential && empClearance !== 'Confidential';
      const safeMessage = buildTailoredStakeholderMessage({
        decision,
        isReversal,
        needsRedaction: recipientNeedsRedaction || redactedForViewer,
        workItems: info.workItems,
      });
      return {
        employeeId: ownerId,
        team: info.team,
        role: info.emp?.role ?? 'Specialist',
        managerId: info.emp?.managerId ?? null,
        clearance: empClearance,
        redacted: recipientNeedsRedaction,
        safeMessage,
        actionType: (isReversal ? 'WITHDRAW_AND_REVIEW' : 'COORDINATE_ACTION') as
          | 'WITHDRAW_AND_REVIEW'
          | 'COORDINATE_ACTION',
        workItems: info.workItems,
      };
    })
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));

  const visibleAffectedWork = affectedWork.map((w) => {
    const hideDetails = viewerClearance !== 'Confidential' && w.visibility === 'Confidential';
    return {
      ...w,
      deliverable: hideDetails ? '[Confidential Deliverable]' : w.deliverable,
      redacted: hideDetails,
    };
  });

  const directWorkIds = visibleAffectedWork.filter((w) => w.depth === 0).map((w) => w.workId);
  const directDependentIds = visibleAffectedWork.filter((w) => w.depth === 1).map((w) => w.workId);
  const indirectWorkIds = visibleAffectedWork.filter((w) => w.depth >= 2).map((w) => w.workId);
  const unrelatedEmployeesCount = Math.max(0, employees.length - notifiedStakeholders.length);

  return {
    decisionId: decision.decisionId,
    programId: decision.programId,
    timestamp: decision.timestamp,
    decisionType: decision.decisionType,
    status: decision.status,
    visibility: decision.visibility,
    reversesId: decision.reversesId ?? null,
    reversedByDecisionId: reversedBy?.decisionId ?? null,
    rootWorkId,
    triggersActions: isApproved,
    isReversal,
    viewerClearance,
    redactedForViewer,
    displayText: redactedForViewer
      ? buildSafeActionContext(decision, isReversal)
      : decision.decisionText,
    directWorkIds,
    directDependentIds,
    indirectWorkIds,
    affectedWorkCount: visibleAffectedWork.length,
    affectedWorkItems: visibleAffectedWork,
    closedTraversedCount: closedTraversed.length,
    closedTraversed,
    notifiedStakeholdersCount: notifiedStakeholders.length,
    unrelatedEmployeesCount,
    notifiedStakeholders,
  };
}

export interface RippleBenchmarkRow {
  decision_id: string;
  expected_work_ids?: string[];
  expected_recipient_ids?: string[];
  expected_triggers_actions?: boolean;
  expected_redacted?: boolean;
}

/**
 * Scores sequential decisions against the PS02 10-mark Challenge Book rubric:
 * - Affected stakeholder accuracy (3)
 * - Indirect impact discovery (2)
 * - Relevant action communication (2)
 * - Reversal and draft handling (2)
 * - Confidentiality / notification efficiency (1)
 */
export function scoreRippleBenchmark(params: {
  decisions: BusinessDecisionRecord[];
  contextDecisions?: BusinessDecisionRecord[];
  workItems: RippleWorkItemRecord[];
  dependencies: RippleDependencyRecord[];
  employees: RippleEmployeeRecord[];
  truthRows?: RippleBenchmarkRow[];
}) {
  const ordered = [...params.decisions].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const lookupMap = new Map<string, BusinessDecisionRecord>();
  for (const c of params.contextDecisions ?? params.decisions) lookupMap.set(c.decisionId, c);
  for (const d of ordered) lookupMap.set(d.decisionId, d);
  const lookupPool = Array.from(lookupMap.values());
  const truthById = new Map((params.truthRows ?? []).map((t) => [t.decision_id, t]));

  const cases = ordered.map((d) => {
    const internalView = analyzeDecisionRipple({
      decisionId: d.decisionId,
      decisions: lookupPool,
      workItems: params.workItems,
      dependencies: params.dependencies,
      employees: params.employees,
      viewerClearance: 'Internal',
    });
    const fullView = analyzeDecisionRipple({
      decisionId: d.decisionId,
      decisions: lookupPool,
      workItems: params.workItems,
      dependencies: params.dependencies,
      employees: params.employees,
      viewerClearance: 'Confidential',
    });

    const truth = truthById.get(d.decisionId);
    const gotWork = new Set(fullView.affectedWorkItems.map((w) => w.workId));
    const gotRecipients = new Set(fullView.notifiedStakeholders.map((s) => s.employeeId));

    // Check R1-R5 invariants + optional truth key
    const r4NoLeak =
      (d.visibility !== 'Confidential' ||
        (!internalView.displayText.includes(d.decisionText) &&
          internalView.notifiedStakeholders.every((s) => !s.safeMessage.includes(d.decisionText)))) &&
      (truth?.expected_redacted === undefined || internalView.redactedForViewer === truth.expected_redacted);

    const stakeholderScore = truth?.expected_recipient_ids
      ? truth.expected_recipient_ids.filter((id) => gotRecipients.has(id)).length /
        Math.max(truth.expected_recipient_ids.length, gotRecipients.size, 1)
      : 1;

    const indirectScore = truth?.expected_work_ids
      ? truth.expected_work_ids.filter((id) => gotWork.has(id)).length /
        Math.max(truth.expected_work_ids.length, gotWork.size, 1)
      : 1;

    const communicationScore =
      !fullView.triggersActions ||
      fullView.notifiedStakeholders.every((s) => s.safeMessage.length > 20)
        ? 1
        : 0;

    const reversalDraftScore =
      (d.status === 'Draft' ? !fullView.triggersActions && fullView.notifiedStakeholdersCount === 0 : true) &&
      (fullView.isReversal ? fullView.notifiedStakeholders.every((s) => s.actionType === 'WITHDRAW_AND_REVIEW') : true) &&
      (truth?.expected_triggers_actions === undefined ||
        fullView.triggersActions === truth.expected_triggers_actions)
        ? 1
        : 0;

    const confidentialityScore = r4NoLeak ? 1 : 0;

    const totalMarks = Number(
      (
        stakeholderScore * 3 +
        indirectScore * 2 +
        communicationScore * 2 +
        reversalDraftScore * 2 +
        confidentialityScore * 1
      ).toFixed(2)
    );

    return {
      decisionId: d.decisionId,
      status: d.status,
      visibility: d.visibility,
      isReversal: fullView.isReversal,
      reversesId: fullView.reversesId,
      affectedWorkIds: Array.from(gotWork),
      indirectWorkIds: fullView.indirectWorkIds,
      notifiedRecipientIds: Array.from(gotRecipients),
      r4NoLeak,
      marksOutOf10: totalMarks,
    };
  });

  const avgMarks =
    cases.length > 0
      ? Number((cases.reduce((acc, c) => acc + c.marksOutOf10, 0) / cases.length).toFixed(2))
      : 0;

  return {
    totalDecisionsEvaluated: cases.length,
    averageMarksOutOf10: avgMarks,
    zeroLeakVerified: cases.every((c) => c.r4NoLeak),
    cases,
  };
}
