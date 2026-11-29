import {
  EvaluationResult,
  EvaluationWeights,
  ViewerRole,
  Visibility,
  getAllowedVisibilities,
} from '@nexus/shared';

export interface DocRecord {
  doc_id: string;
  project_id: string;
  title: string;
  status: 'Approved' | 'Draft' | 'Unapproved' | 'Reference';
  timestamp: string | Date;
  author_id: string;
  visibility: Visibility;
  supersedes_doc?: string | null;
  body: string;
}

export interface MeetingRecord {
  meeting_id: string;
  project_id: string;
  timestamp: string | Date;
  chair_id: string;
  visibility: Visibility;
  transcript_excerpt: string;
}

function toIstMillis(input: string | Date): number {
  if (input instanceof Date) return input.getTime();
  const s = input.trim();
  // If no timezone offset is present, treat local timestamp strictly as IST (+05:30)
  const hasOffset = /(Z|[+-]\d{2}:\d{2})$/.test(s);
  const normalized = s.includes('T') ? s : s.replace(' ', 'T');
  return new Date(hasOffset ? normalized : `${normalized}+05:30`).getTime();
}

export function extractValueAndRationale(body: string): { value: string | null; rationale: string | null } {
  const text = (body || '').trim();
  if (!text) return { value: null, rationale: null };

  const m1 = text.match(/Final revision:\s*.+?\bis\s+(.+?),\s*replacing\s+.+?;\s*reason:\s*(.+?)\.?$/i);
  if (m1) {
    return {
      value: m1[1].trim(),
      rationale: m1[2].trim().replace(/\.$/, ''),
    };
  }

  const m2 = text.match(/approved\s+as\s+(.+?)(?:\s+for\s+(.+?))?\.?$/i);
  if (m2) {
    return {
      value: m2[1].trim(),
      rationale: m2[2] ? m2[2].trim() : 'Initial pilot approval',
    };
  }

  const reasonMatch = text.match(/reason:\s*(.+?)\.?$/i);
  return {
    value: text,
    rationale: reasonMatch ? reasonMatch[1].trim() : null,
  };
}

export function resolveKnowledgeQuery(params: {
  projectId: string;
  viewerRole: ViewerRole;
  question: string;
  asOf: string;
  documents: DocRecord[];
  meetings?: MeetingRecord[];
}): EvaluationResult {
  const { projectId, viewerRole, asOf, documents, meetings = [] } = params;
  const allowed = new Set<Visibility>(getAllowedVisibilities(viewerRole));

  // Hard visibility gate BEFORE looking at any content
  if (allowed.size === 0) {
    return {
      project_id: projectId,
      viewer_role: viewerRole,
      as_of: asOf,
      restricted_blocked: true,
      answer: `Access denied for viewer role '${viewerRole}'. No organizational records may be disclosed.`,
      value: null,
      rationale: null,
      source_ids: [],
      superseded_ids: [],
      unapproved_alternatives: [],
      confidence: 1.0,
    };
  }

  const asOfMs = toIstMillis(asOf);

  const docsInTime = documents.filter(
    (d) => d.project_id === projectId && toIstMillis(d.timestamp) <= asOfMs
  );
  const allowedDocs = docsInTime.filter((d) => allowed.has(d.visibility));

  const allowedMeetings = meetings.filter(
    (m) => m.project_id === projectId && toIstMillis(m.timestamp) <= asOfMs && allowed.has(m.visibility)
  );

  if (allowedDocs.length === 0 && docsInTime.length > 0) {
    return {
      project_id: projectId,
      viewer_role: viewerRole,
      as_of: asOf,
      restricted_blocked: true,
      answer: `Restricted project: viewer role '${viewerRole}' does not have clearance for ${projectId}.`,
      value: null,
      rationale: null,
      source_ids: [],
      superseded_ids: [],
      unapproved_alternatives: [],
      confidence: 1.0,
    };
  }

  if (allowedDocs.length === 0) {
    return {
      project_id: projectId,
      viewer_role: viewerRole,
      as_of: asOf,
      restricted_blocked: false,
      answer: `No records found for project ${projectId} on or before ${asOf}.`,
      value: null,
      rationale: null,
      source_ids: [],
      superseded_ids: [],
      unapproved_alternatives: [],
      confidence: 0.5,
    };
  }

  const approvedDocs = allowedDocs.filter((d) => d.status === 'Approved');
  const unapprovedDocs = allowedDocs.filter((d) => d.status === 'Unapproved' || d.status === 'Draft');

  if (approvedDocs.length === 0) {
    const sorted = [...allowedDocs].sort((a, b) => toIstMillis(b.timestamp) - toIstMillis(a.timestamp));
    const top = sorted[0];
    return {
      project_id: projectId,
      viewer_role: viewerRole,
      as_of: asOf,
      restricted_blocked: false,
      answer: `No approved decision existed for ${projectId} as of ${asOf}. Latest visible record is ${top.status} (${top.doc_id}): ${top.body}`,
      value: null,
      rationale: null,
      source_ids: [top.doc_id],
      superseded_ids: [],
      unapproved_alternatives: unapprovedDocs.map((d) => d.body),
      confidence: 0.7,
    };
  }

  const supersededSet = new Set(
    approvedDocs.map((d) => d.supersedes_doc).filter((id): id is string => Boolean(id))
  );
  const activeApproved = approvedDocs.filter((d) => !supersededSet.has(d.doc_id));
  const candidates = activeApproved.length > 0 ? activeApproved : approvedDocs;
  candidates.sort((a, b) => toIstMillis(b.timestamp) - toIstMillis(a.timestamp));

  const currentDoc = candidates[0];
  const { value, rationale } = extractValueAndRationale(currentDoc.body);

  const sourceIds: string[] = [currentDoc.doc_id];
  const supersededIds: string[] = [];
  const docLookup = new Map(approvedDocs.map((d) => [d.doc_id, d]));

  let cursor = currentDoc.supersedes_doc;
  const seen = new Set<string>([currentDoc.doc_id]);
  while (cursor && docLookup.has(cursor) && !seen.has(cursor)) {
    seen.add(cursor);
    supersededIds.push(cursor);
    sourceIds.push(cursor);
    cursor = docLookup.get(cursor)?.supersedes_doc ?? null;
  }

  for (const mt of allowedMeetings) {
    if (mt.transcript_excerpt.includes(currentDoc.doc_id)) {
      sourceIds.push(mt.meeting_id);
    }
  }

  const answerParts = [`Authoritative decision (${currentDoc.doc_id}): ${value}.`];
  if (rationale) answerParts.push(`Reason: ${rationale}.`);
  if (supersededIds.length > 0) answerParts.push(`Supersedes: ${supersededIds.join(', ')}.`);

  return {
    project_id: projectId,
    viewer_role: viewerRole,
    as_of: asOf,
    restricted_blocked: false,
    answer: answerParts.join(' '),
    value,
    rationale,
    source_ids: sourceIds,
    superseded_ids: supersededIds,
    unapproved_alternatives: unapprovedDocs.map((d) => d.body),
    confidence: 0.98,
  };
}

export function scoreEvaluationBatch(params: {
  queries: Array<{
    query_id?: string;
    project_id: string;
    viewer_role: ViewerRole;
    question: string;
    as_of: string;
    expected_value?: string;
    expected_rationale?: string;
    expected_source_ids?: string;
    expected_restricted_blocked?: boolean;
  }>;
  documents: DocRecord[];
  meetings?: MeetingRecord[];
  weights?: EvaluationWeights;
}) {
  const weights = params.weights ?? { valueWeight: 0.4, rationaleWeight: 0.3, citationsWeight: 0.3 };
  let restrictedLeaks = 0;
  let scoredCount = 0;
  let totalScore = 0;

  const results = params.queries.map((q) => {
    const res = resolveKnowledgeQuery({
      projectId: q.project_id,
      viewerRole: q.viewer_role,
      question: q.question,
      asOf: q.as_of,
      documents: params.documents,
      meetings: params.meetings,
    });
    res.query_id = q.query_id;

    let score: number | undefined;
    if (q.expected_value !== undefined || q.expected_restricted_blocked !== undefined) {
      scoredCount += 1;
      const leaked =
        Boolean(q.expected_restricted_blocked) &&
        !res.restricted_blocked &&
        (res.value !== null || res.source_ids.length > 0);
      if (leaked) {
        restrictedLeaks += 1;
        score = 0;
      } else if (q.expected_restricted_blocked && res.restricted_blocked) {
        score = 1;
      } else {
        const vScore =
          q.expected_value && res.value && res.value.toLowerCase().includes(q.expected_value.toLowerCase())
            ? 1
            : 0;
        const rScore =
          q.expected_rationale &&
          res.rationale &&
          res.rationale.toLowerCase().includes(q.expected_rationale.toLowerCase())
            ? 1
            : q.expected_rationale
              ? 0
              : 1;
        const expSources = (q.expected_source_ids || '')
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean);
        const cScore =
          expSources.length > 0
            ? expSources.filter((s) => res.source_ids.includes(s)).length / expSources.length
            : res.source_ids.length > 0
              ? 1
              : 0;
        score = Number(
          (
            weights.valueWeight * vScore +
            weights.rationaleWeight * rScore +
            weights.citationsWeight * cScore
          ).toFixed(4)
        );
      }
      totalScore += score;
    }

    return { ...res, question: q.question, score };
  });

  return {
    total_queries: results.length,
    restricted_blocked_count: results.filter((r) => r.restricted_blocked).length,
    restricted_leaks: restrictedLeaks,
    average_score: scoredCount > 0 ? Number((totalScore / scoredCount).toFixed(4)) : null,
    weights,
    results,
  };
}
