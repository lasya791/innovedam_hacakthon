import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseRippleWorkbookNode } from '../src/services/xlsxParser';
import { scoreRippleBenchmark } from '../src/services/rippleEngine';

function buildBufferFromSheets(sheets: Record<string, any[][]>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Native Node .xlsx ingestion and PS02 training/jury evaluation', () => {
  it('parses full PS02 6-sheet workbooks and scores 10/10 with zero leaks', () => {
    const buf = buildBufferFromSheets({
      Readme: [['Problem', 'PS02']],
      Employees: [
        ['employee_id', 'team', 'role', 'manager_id', 'clearance'],
        ['E101', 'Product', 'Lead', null, 'Confidential'],
        ['E102', 'Engineering', 'Staff', 'E101', 'Internal'],
        ['E103', 'Marketing', 'Manager', 'E101', 'Internal'],
        ['E104', 'Finance', 'Analyst', 'E101', 'Confidential'],
      ],
      Work_Items: [
        ['work_id', 'program_id', 'deliverable', 'owner_id', 'team', 'status', 'due_date', 'visibility'],
        ['W101', 'P010', 'API Core', 'E102', 'Engineering', 'Open', '2026-10-10', 'Internal'],
        ['W102', 'P010', 'Load QA', 'E102', 'Engineering', 'Closed', '2026-10-12', 'Internal'],
        ['W103', 'P010', 'Launch PR', 'E103', 'Marketing', 'Open', '2026-10-15', 'Internal'],
        ['W104', 'P010', 'Audit Signoff', 'E104', 'Finance', 'Open', '2026-10-18', 'Confidential'],
      ],
      Dependencies: [
        ['dependent_work_id', 'prerequisite_work_id', 'relationship'],
        ['W102', 'W101', 'requires'],
        ['W103', 'W101', 'requires'],
        ['W104', 'W102', 'requires'],
      ],
      Decisions: [
        [
          'decision_id',
          'timestamp',
          'program_id',
          'root_work_id',
          'decider_id',
          'decision_type',
          'status',
          'visibility',
          'reverses_id',
          'decision_text',
        ],
        [
          'B901',
          '2026-10-01T09:00:00+05:30',
          'P010',
          'W101',
          'E101',
          'Budget revision',
          'Approved',
          'Confidential',
          null,
          'Secret vendor cut of 20% impacts timeline.',
        ],
        [
          'B902',
          '2026-10-02T09:00:00+05:30',
          'P010',
          'W101',
          'E101',
          'Reschedule',
          'Draft',
          'Internal',
          null,
          'Draft exploratory timeline shift.',
        ],
      ],
      Rules: [['rule', 'description'], ['R1', 'Draft stays inert']],
    });

    const parsed = parseRippleWorkbookNode(buf);
    expect(parsed.incremental_decisions_only).toBe(false);
    expect(parsed.counts).toEqual({
      employees: 4,
      work_items: 4,
      dependencies: 3,
      decisions: 2,
      rules: 1,
    });

    const report = scoreRippleBenchmark({
      decisions: parsed.decisions.map((d) => ({
        decisionId: d.decision_id,
        timestamp: d.timestamp,
        programId: d.program_id,
        rootWorkId: d.root_work_id,
        deciderId: d.decider_id,
        decisionType: d.decision_type,
        status: d.status,
        visibility: d.visibility,
        reversesId: d.reverses_id,
        decisionText: d.decision_text,
      })),
      workItems: parsed.work_items.map((w) => ({
        workId: w.work_id,
        programId: w.program_id,
        deliverable: w.deliverable,
        ownerId: w.owner_id,
        team: w.team,
        status: w.status,
        dueDate: w.due_date,
        visibility: w.visibility,
      })),
      dependencies: parsed.dependencies.map((dep) => ({
        dependentWorkId: dep.dependent_work_id,
        prerequisiteWorkId: dep.prerequisite_work_id,
        relationship: dep.relationship,
      })),
      employees: parsed.employees.map((e) => ({
        employeeId: e.employee_id,
        team: e.team,
        role: e.role,
        managerId: e.manager_id,
        clearance: e.clearance,
      })),
    });

    expect(report.totalDecisionsEvaluated).toBe(2);
    expect(report.zeroLeakVerified).toBe(true);
    expect(report.averageMarksOutOf10).toBe(10);
  });

  it('parses single-sheet unseen Jury decisions incrementally with expected truth columns', () => {
    const buf = buildBufferFromSheets({
      Decisions: [
        [
          'decision_id',
          'timestamp',
          'program_id',
          'root_work_id',
          'decider_id',
          'decision_type',
          'status',
          'visibility',
          'reverses_id',
          'decision_text',
          'expected_triggers_actions',
        ],
        [
          'B999',
          '2026-10-05T11:30:00+05:30',
          'P010',
          'W101',
          'E101',
          'Reverse',
          'Approved',
          'Confidential',
          'B901',
          'Reverse B901.',
          'true',
        ],
      ],
    });

    const parsed = parseRippleWorkbookNode(buf);
    expect(parsed.incremental_decisions_only).toBe(true);
    expect(parsed.counts.decisions).toBe(1);
    expect(parsed.decisions[0].reverses_id).toBe('B901');
  });
});
