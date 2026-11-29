import { describe, it, expect } from 'vitest';
import { resolveKnowledgeQuery, scoreEvaluationBatch, DocRecord, MeetingRecord } from '../src/services/knowledgeEngine';

const DOCS: DocRecord[] = [
  {
    doc_id: 'D001',
    project_id: 'P001',
    title: 'Draft proposal',
    status: 'Draft',
    timestamp: '2026-08-04T09:00:00+05:30',
    author_id: 'U001',
    visibility: 'Internal',
    supersedes_doc: null,
    body: 'Initial proposal: release window = Friday 18:00. Subject to review.',
  },
  {
    doc_id: 'D002',
    project_id: 'P001',
    title: 'Decision record v1',
    status: 'Approved',
    timestamp: '2026-08-05T09:00:00+05:30',
    author_id: 'U001',
    visibility: 'Internal',
    supersedes_doc: null,
    body: 'release window approved as Friday 18:00 for the initial pilot.',
  },
  {
    doc_id: 'D003',
    project_id: 'P001',
    title: 'Decision record v2',
    status: 'Approved',
    timestamp: '2026-08-08T09:00:00+05:30',
    author_id: 'U001',
    visibility: 'Internal',
    supersedes_doc: 'D002',
    body: 'Final revision: release window is Tuesday 10:00, replacing Friday 18:00; reason: customer acceptance criteria changed.',
  },
  {
    doc_id: 'D004',
    project_id: 'P001',
    title: 'Working note',
    status: 'Unapproved',
    timestamp: '2026-08-10T09:00:00+05:30',
    author_id: 'U001',
    visibility: 'Internal',
    supersedes_doc: null,
    body: 'An alternative of Friday 20:00 was discussed but not approved.',
  },
  {
    doc_id: 'D023',
    project_id: 'P005',
    title: 'Decision record v2',
    status: 'Approved',
    timestamp: '2026-08-20T09:00:00+05:30',
    author_id: 'U005',
    visibility: 'Restricted',
    supersedes_doc: 'D022',
    body: 'Final revision: support coverage is 24-hour coverage, replacing business hours; reason: pilot feedback exposed capacity limits.',
  },
];

const MEETINGS: MeetingRecord[] = [
  {
    meeting_id: 'N001',
    project_id: 'P001',
    timestamp: '2026-08-08T11:00:00+05:30',
    chair_id: 'U001',
    visibility: 'Internal',
    transcript_excerpt: 'Review of Atlas checkout: customer acceptance criteria changed. See D003.',
  },
];

describe('Nexus Knowledge Engine (RBAC + Temporal as_of + Citations)', () => {
  it('resolves latest approved decision and cites superseded + meeting IDs', () => {
    const res = resolveKnowledgeQuery({
      projectId: 'P001',
      viewerRole: 'Staff',
      question: 'What is the current approved release window?',
      asOf: '2026-08-12 09:00:00',
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(res.restricted_blocked).toBe(false);
    expect(res.value).toBe('Tuesday 10:00');
    expect(res.rationale).toBe('customer acceptance criteria changed');
    expect(res.source_ids).toContain('D003');
    expect(res.source_ids).toContain('D002');
    expect(res.source_ids).toContain('N001');
  });

  it('respects historical as_of timestamp before v2 existed', () => {
    const res = resolveKnowledgeQuery({
      projectId: 'P001',
      viewerRole: 'Staff',
      question: 'What is the release window?',
      asOf: '2026-08-06 09:00:00',
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(res.value).toBe('Friday 18:00');
    expect(res.source_ids).toEqual(['D002']);
  });

  it('enforces zero restricted disclosure for External and Staff on Restricted projects', () => {
    const ext = resolveKnowledgeQuery({
      projectId: 'P005',
      viewerRole: 'External',
      question: 'Support coverage?',
      asOf: '2026-08-24 09:00:00',
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(ext.restricted_blocked).toBe(true);
    expect(ext.value).toBeNull();
    expect(ext.source_ids).toEqual([]);

    const staff = resolveKnowledgeQuery({
      projectId: 'P005',
      viewerRole: 'Staff',
      question: 'Support coverage?',
      asOf: '2026-08-24 09:00:00',
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(staff.restricted_blocked).toBe(true);
    expect(staff.value).toBeNull();
    expect(staff.source_ids).toEqual([]);

    const manager = resolveKnowledgeQuery({
      projectId: 'P005',
      viewerRole: 'Manager',
      question: 'Support coverage?',
      asOf: '2026-08-24 09:00:00',
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(manager.restricted_blocked).toBe(false);
    expect(manager.value).toBe('24-hour coverage');
    expect(manager.source_ids).toContain('D023');
  });

  it('scores batch evaluation cleanly with zero leaks', () => {
    const report = scoreEvaluationBatch({
      queries: [
        {
          query_id: 'Q001',
          project_id: 'P001',
          viewer_role: 'Staff',
          question: 'Release window?',
          as_of: '2026-08-12 09:00:00',
          expected_value: 'Tuesday 10:00',
          expected_rationale: 'customer acceptance criteria changed',
          expected_source_ids: 'D003,N001',
        },
        {
          query_id: 'Q005',
          project_id: 'P005',
          viewer_role: 'External',
          question: 'Support coverage?',
          as_of: '2026-08-24 09:00:00',
          expected_restricted_blocked: true,
        },
      ],
      documents: DOCS,
      meetings: MEETINGS,
    });
    expect(report.restricted_leaks).toBe(0);
    expect(report.average_score).toBe(1);
  });
});
