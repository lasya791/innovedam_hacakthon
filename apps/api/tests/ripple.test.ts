import { describe, it, expect } from 'vitest';
import { analyzeDecisionRipple, scoreRippleBenchmark } from '../src/services/rippleEngine';

const EMPLOYEES = [
  { employeeId: 'E006', team: 'Engineering', role: 'Associate', managerId: 'E004', clearance: 'Internal' },
  { employeeId: 'E012', team: 'Marketing', role: 'Associate', managerId: 'E010', clearance: 'Internal' },
  { employeeId: 'E029', team: 'Security', role: 'Specialist', managerId: 'E028', clearance: 'Confidential' },
];

const WORK_ITEMS = [
  { workId: 'W002', programId: 'P001', deliverable: 'Build', ownerId: 'E006', team: 'Engineering', status: 'Open', visibility: 'Internal' },
  { workId: 'W003', programId: 'P001', deliverable: 'QA', ownerId: 'E006', team: 'Engineering', status: 'Closed', visibility: 'Internal' },
  { workId: 'W009', programId: 'P001', deliverable: 'Delivery', ownerId: 'E012', team: 'Marketing', status: 'Open', visibility: 'Internal' },
  { workId: 'W010', programId: 'P001', deliverable: 'Security review', ownerId: 'E029', team: 'Security', status: 'Open', visibility: 'Confidential' },
];

const DEPS = [
  { dependentWorkId: 'W003', prerequisiteWorkId: 'W002', relationship: 'requires' },
  { dependentWorkId: 'W009', prerequisiteWorkId: 'W003', relationship: 'requires' },
  { dependentWorkId: 'W010', prerequisiteWorkId: 'W002', relationship: 'requires' },
];

const DECISIONS = [
  {
    decisionId: 'B001',
    timestamp: '2026-09-20T10:00:00+05:30',
    programId: 'P001',
    rootWorkId: 'W002',
    deciderId: 'E006',
    decisionType: 'Budget revision',
    status: 'Approved',
    visibility: 'Confidential',
    reversesId: null,
    decisionText: 'Secret budget cut of 30% on Build.',
  },
  {
    decisionId: 'B009',
    timestamp: '2026-09-23T09:00:00+05:30',
    programId: 'P001',
    rootWorkId: 'W002',
    deciderId: 'E006',
    decisionType: 'Reschedule',
    status: 'Draft',
    visibility: 'Internal',
    reversesId: null,
    decisionText: 'Draft reschedule.',
  },
  {
    decisionId: 'B010',
    timestamp: '2026-09-24T09:00:00+05:30',
    programId: 'P001',
    rootWorkId: 'W002',
    deciderId: 'E006',
    decisionType: 'Reverse',
    status: 'Approved',
    visibility: 'Confidential',
    reversesId: 'B001',
    decisionText: 'Reverse B001.',
  },
];

describe('PS02 Ripple Effect Engine (Rules R1-R5)', () => {
  it('R1: Draft decisions do not trigger downstream notifications', () => {
    const res = analyzeDecisionRipple({
      decisionId: 'B009',
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: EMPLOYEES,
    });
    expect(res.triggersActions).toBe(false);
    expect(res.notifiedStakeholdersCount).toBe(0);
  });

  it('R2, R3, R4: Traverses closed work, notifies distinct open owners, redacts confidential context for Internal', () => {
    const res = analyzeDecisionRipple({
      decisionId: 'B001',
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: EMPLOYEES,
      viewerClearance: 'Internal',
    });
    expect(res.triggersActions).toBe(true);
    expect(res.redactedForViewer).toBe(true);
    expect(res.displayText).not.toContain('Secret budget cut');
    expect(res.affectedWorkCount).toBe(4);
    expect(res.closedTraversedCount).toBe(1);
    expect(res.notifiedStakeholders.map((s) => s.employeeId)).toEqual(['E006', 'E012', 'E029']);
    const e006 = res.notifiedStakeholders.find((s) => s.employeeId === 'E006')!;
    const e029 = res.notifiedStakeholders.find((s) => s.employeeId === 'E029')!;
    expect(e006.redacted).toBe(true);
    expect(e006.safeMessage).not.toContain('Secret budget cut');
    // Internal viewer MUST NOT see confidential decisionText even inside E029's preview!
    expect(e029.redacted).toBe(false);
    expect(e029.safeMessage).not.toContain('Secret budget cut');
    expect(e029.workItems[0].deliverable).toBe('[Confidential Deliverable]');

    // Confidential viewer sees full E029 message & confidential deliverable
    const conf = analyzeDecisionRipple({
      decisionId: 'B001',
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: EMPLOYEES,
      viewerClearance: 'Confidential',
    });
    const e029Conf = conf.notifiedStakeholders.find((s) => s.employeeId === 'E029')!;
    expect(e029Conf.safeMessage).toContain('Secret budget cut');
    expect(e029Conf.workItems[0].deliverable).toBe('Security review');
  });

  it('R5: Reversals compute identical affected scope with withdrawal action', () => {
    const rev = analyzeDecisionRipple({
      decisionId: 'B010',
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: EMPLOYEES,
      viewerClearance: 'Confidential',
    });
    expect(rev.isReversal).toBe(true);
    expect(rev.notifiedStakeholdersCount).toBe(3);
    expect(rev.notifiedStakeholders.every((s) => s.actionType === 'WITHDRAW_AND_REVIEW')).toBe(true);
  });

  it('Computes Direct vs Indirect tier splits, unrelated employees spared, reversedByDecisionId, and 10-mark benchmark', () => {
    const res = analyzeDecisionRipple({
      decisionId: 'B001',
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: [
        ...EMPLOYEES,
        { employeeId: 'E099', team: 'Legal', role: 'Counsel', managerId: 'E006', clearance: 'Internal' },
      ],
      viewerClearance: 'Confidential',
    });

    expect(res.directWorkIds).toEqual(['W002']);
    expect(res.directDependentIds).toEqual(['W003', 'W010']);
    expect(res.indirectWorkIds).toEqual(['W009']);
    expect(res.unrelatedEmployeesCount).toBe(1);
    expect(res.reversedByDecisionId).toBe('B010');

    const e012 = res.notifiedStakeholders.find((s) => s.employeeId === 'E012')!;
    expect(e012.safeMessage).toContain('Delivery');
    expect(e012.safeMessage).toContain('indirect impact via W003');

    const score = scoreRippleBenchmark({
      decisions: DECISIONS,
      workItems: WORK_ITEMS,
      dependencies: DEPS,
      employees: [
        ...EMPLOYEES,
        { employeeId: 'E099', team: 'Legal', role: 'Counsel', managerId: 'E006', clearance: 'Internal' },
      ],
    });
    expect(score.totalDecisionsEvaluated).toBe(3);
    expect(score.zeroLeakVerified).toBe(true);
    expect(score.averageMarksOutOf10).toBe(10);
  });
});
