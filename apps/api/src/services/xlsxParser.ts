import * as XLSX from 'xlsx';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function normalizeCol(col: unknown): string {
  return String(col ?? '').trim().toLowerCase().replace(/\s+/g, '_');
}

function toIstIso(val: unknown): string | null {
  if (val == null || val === '') return null;
  let parsed: Date;
  if (val instanceof Date) {
    parsed = val;
  } else if (typeof val === 'number') {
    // Excel serial date fallback if cellDates didn't convert
    const d = XLSX.SSF.parse_date_code(val);
    if (!d) return null;
    parsed = new Date(Date.UTC(d.y, d.m - 1, d.d, d.H || 0, d.M || 0, d.S || 0));
  } else {
    const text = String(val).trim();
    if (!text) return null;
    // Interpret naive timestamps without timezone offset as IST (+05:30)
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
    const isoCandidate = text.includes('T') ? text : text.replace(' ', 'T');
    parsed = new Date(hasTz ? isoCandidate : `${isoCandidate}+05:30`);
    if (Number.isNaN(parsed.getTime())) {
      parsed = new Date(text);
    }
  }
  if (Number.isNaN(parsed.getTime())) return null;

  const istDate = new Date(parsed.getTime() + IST_OFFSET_MS);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istDate.getUTCDate()).padStart(2, '0');
  const hh = String(istDate.getUTCHours()).padStart(2, '0');
  const mm = String(istDate.getUTCMinutes()).padStart(2, '0');
  const ss = String(istDate.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}+05:30`;
}

function cleanCellValue(val: unknown): any {
  if (val == null) return null;
  if (val instanceof Date) {
    return toIstIso(val);
  }
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return null;
    return String(val);
  }
  if (typeof val === 'boolean') return val;
  const text = String(val).trim();
  return text === '' ? null : text;
}

function readSheetRecords(wb: XLSX.WorkBook, candidateNames: string[]): Array<Record<string, any>> {
  const sheetMap = new Map<string, string>();
  for (const name of wb.SheetNames) {
    sheetMap.set(name.trim().toLowerCase(), name);
  }

  let matchedName: string | undefined;
  for (const candidate of candidateNames) {
    const found = sheetMap.get(candidate.trim().toLowerCase());
    if (found) {
      matchedName = found;
      break;
    }
  }
  if (!matchedName) return [];

  const ws = wb.Sheets[matchedName];
  if (!ws) return [];

  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, {
    defval: null,
    raw: true,
  });

  const records: Array<Record<string, any>> = [];
  for (const rawRow of rawRows) {
    const rec: Record<string, any> = {};
    let hasNonNull = false;
    for (const [k, v] of Object.entries(rawRow)) {
      const normKey = normalizeCol(k);
      if (!normKey || normKey.startsWith('__empty')) continue;
      const cleaned = cleanCellValue(v);
      rec[normKey] = cleaned;
      if (cleaned !== null) hasNonNull = true;
    }
    if (hasNonNull) records.push(rec);
  }
  return records;
}

export function parseRippleWorkbookNode(buffer: Buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  if (!wb.SheetNames.length) {
    throw new Error('Uploaded Excel workbook contains no sheets.');
  }

  const employees = readSheetRecords(wb, ['Employees']);
  const workItems = readSheetRecords(wb, ['Work_Items', 'WorkItems']);
  const dependencies = readSheetRecords(wb, ['Dependencies']);
  let decisions = readSheetRecords(wb, ['Decisions']);
  const rules = readSheetRecords(wb, ['Rules']);

  // Single-sheet fallback for unseen Jury Decisions workbooks
  if (decisions.length === 0 && wb.SheetNames.length === 1) {
    const single = readSheetRecords(wb, [wb.SheetNames[0]]);
    if (single.length > 0 && 'decision_id' in single[0]) {
      decisions = single;
    }
  }

  for (const d of decisions) {
    d.timestamp = toIstIso(d.timestamp);
    d.visibility = d.visibility || 'Internal';
    d.status = d.status || 'Draft';
  }
  for (const w of workItems) {
    w.visibility = w.visibility || 'Internal';
    w.status = w.status || 'Open';
    if (w.due_date) {
      const iso = toIstIso(w.due_date);
      if (iso) w.due_date = iso.slice(0, 10);
    }
  }

  const incrementalOnly =
    decisions.length > 0 &&
    employees.length === 0 &&
    workItems.length === 0 &&
    dependencies.length === 0;

  return {
    incremental_decisions_only: incrementalOnly,
    counts: {
      employees: employees.length,
      work_items: workItems.length,
      dependencies: dependencies.length,
      decisions: decisions.length,
      rules: rules.length,
    },
    employees,
    work_items: workItems,
    dependencies,
    decisions,
    rules,
  };
}

export function parseKnowledgeWorkbookNode(buffer: Buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  if (!wb.SheetNames.length) {
    throw new Error('Uploaded Excel workbook contains no sheets.');
  }

  const people = readSheetRecords(wb, ['People', 'Users', 'Employees']);
  const projects = readSheetRecords(wb, ['Projects']);
  const documents = readSheetRecords(wb, ['Documents', 'Docs']);
  const messages = readSheetRecords(wb, ['Messages', 'Chats']);
  const tasks = readSheetRecords(wb, ['Tasks']);
  const meetings = readSheetRecords(wb, ['Meetings']);
  const accessRulesRaw = readSheetRecords(wb, ['Access_Rules', 'AccessRules']);
  let queries = readSheetRecords(wb, ['Practice_Queries', 'Validation_Queries', 'Queries', 'Validation']);

  if (queries.length === 0 && documents.length === 0 && wb.SheetNames.length === 1) {
    const single = readSheetRecords(wb, [wb.SheetNames[0]]);
    if (single.length > 0 && 'question' in single[0]) {
      queries = single;
    }
  }

  for (const d of documents) {
    d.timestamp = toIstIso(d.timestamp);
    d.visibility = d.visibility || 'Internal';
    d.status = d.status || 'Draft';
  }
  for (const m of messages) {
    m.timestamp = toIstIso(m.timestamp);
    m.visibility = m.visibility || 'Internal';
  }
  for (const t of tasks) {
    t.due_date = toIstIso(t.due_date);
    t.visibility = t.visibility || 'Internal';
  }
  for (const mt of meetings) {
    mt.timestamp = toIstIso(mt.timestamp);
    mt.visibility = mt.visibility || 'Internal';
  }
  for (const q of queries) {
    q.as_of = toIstIso(q.as_of) || toIstIso(new Date());
  }

  const departments = Array.from(new Set(people.map((p) => p.team).filter(Boolean))).sort();
  const accessRules: Record<string, string[]> = {
    External: [],
    Staff: ['Internal'],
    Manager: ['Internal', 'Restricted'],
  };
  for (const rule of accessRulesRaw) {
    const role = rule.viewer_role;
    const allowedRaw = rule.allowed_visibility;
    if (role) {
      if (!allowedRaw || String(allowedRaw).toLowerCase() === 'none') {
        accessRules[role] = [];
      } else {
        accessRules[role] = String(allowedRaw)
          .replace(/,/g, ';')
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
  }

  const docById = new Map(documents.filter((d) => d.doc_id).map((d) => [d.doc_id, d]));
  const supersededIds = new Set(documents.map((d) => d.supersedes_doc).filter(Boolean));

  const reviewItems: Array<{
    entity_type: string;
    payload: any;
    confidence_score: number;
    conflict_flag: boolean;
  }> = [];

  for (const p of people) {
    reviewItems.push({ entity_type: 'PERSON', payload: p, confidence_score: 0.99, conflict_flag: false });
  }
  for (const dept of departments) {
    reviewItems.push({
      entity_type: 'DEPARTMENT',
      payload: { name: dept },
      confidence_score: 0.99,
      conflict_flag: false,
    });
  }
  for (const proj of projects) {
    reviewItems.push({ entity_type: 'PROJECT', payload: proj, confidence_score: 0.99, conflict_flag: false });
  }
  for (const doc of documents) {
    const status = doc.status || 'Draft';
    const isSuperseded = supersededIds.has(doc.doc_id);
    let isConflict = status === 'Unapproved' || status === 'Draft' || isSuperseded;
    let conf = status === 'Approved' && !isSuperseded ? 0.97 : status === 'Approved' ? 0.78 : 0.62;
    if (doc.supersedes_doc && !docById.has(doc.supersedes_doc)) {
      isConflict = true;
      conf = 0.55;
    }
    reviewItems.push({
      entity_type: 'DOCUMENT',
      payload: { ...doc, is_superseded: isSuperseded },
      confidence_score: conf,
      conflict_flag: isConflict,
    });
  }

  const mode =
    queries.length > 0 && documents.length === 0 && people.length === 0
      ? 'EVALUATION_ONLY'
      : queries.length > 0
      ? 'DATASET_AND_QUERIES'
      : 'DATASET_ONLY';

  return {
    mode,
    counts: {
      people: people.length,
      departments: departments.length,
      projects: projects.length,
      documents: documents.length,
      messages: messages.length,
      tasks: tasks.length,
      meetings: meetings.length,
      queries: queries.length,
    },
    departments: departments.map((name) => ({ name })),
    people,
    projects,
    documents,
    messages,
    tasks,
    meetings,
    access_rules: accessRules,
    queries,
    review_items: reviewItems,
    training: null,
  };
}
