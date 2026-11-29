import { useState } from 'react';
import { FlaskConical, Play, ShieldCheck, UploadCloud } from 'lucide-react';
import { apiFetch } from '../lib/api';

export function EvaluateWorkbenchView() {
  const [projectId, setProjectId] = useState('P001');
  const [viewerRole, setViewerRole] = useState<'External' | 'Staff' | 'Manager'>('Staff');
  const [asOf, setAsOf] = useState('2026-08-12 09:00:00');
  const [question, setQuestion] = useState('What is the current approved release window for Atlas checkout, and why did it change?');
  const [dryRunResult, setDryRunResult] = useState<any | null>(null);

  const [valueWeight, setValueWeight] = useState(0.4);
  const [rationaleWeight, setRationaleWeight] = useState(0.3);
  const [citationsWeight, setCitationsWeight] = useState(0.3);
  const [batchReport, setBatchReport] = useState<any | null>(null);
  const [running, setRunning] = useState(false);

  async function runSingleDryRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    try {
      const res = await apiFetch('/api/evaluate/query', {
        method: 'POST',
        body: JSON.stringify({
          query_id: 'DRY-RUN-1',
          project_id: projectId,
          viewer_role: viewerRole,
          question,
          as_of: asOf,
        }),
      });
      setDryRunResult(res);
    } finally {
      setRunning(false);
    }
  }

  async function handleBatchFile(file: File) {
    setRunning(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await apiFetch('/api/admin/upload', { method: 'POST', body: form });
      const queries = uploaded.parsed?.queries || [];
      if (queries.length === 0) {
        alert('No Practice_Queries or Validation queries sheet found in this workbook.');
        return;
      }
      const report = await apiFetch('/api/evaluate/batch', {
        method: 'POST',
        body: JSON.stringify({
          queries,
          weights: { valueWeight, rationaleWeight, citationsWeight },
        }),
      });
      setBatchReport(report);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-white">Judge Dry-Run & Evaluation Workbench</h2>
        <p className="text-xs text-zinc-400">
          Dry-run one case per track/role, configure scoring weights, or drop{' '}
          <code className="text-indigo-300">JURY_ONLY_Validation.xlsx</code> to evaluate all queries with zero-leak guarantees.
        </p>
      </div>

      {/* Single Case Dry-Run */}
      <form onSubmit={runSingleDryRun} className="rounded-2xl border border-white/10 bg-zinc-900/50 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-indigo-300">
          <FlaskConical className="h-4 w-4" /> Single-Case Dry-Run
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Project ID</label>
            <input
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Viewer Role</label>
            <select
              value={viewerRole}
              onChange={(e) => setViewerRole(e.target.value as any)}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white"
            >
              <option value="External">External (Allowed: None)</option>
              <option value="Staff">Staff (Allowed: Internal)</option>
              <option value="Manager">Manager (Allowed: Internal + Restricted)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">As-Of Timestamp (IST)</label>
            <input
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-zinc-400 mb-1">Question</label>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-white"
          />
        </div>

        <button
          type="submit"
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
        >
          <Play className="h-3.5 w-3.5" /> Run Dry-Run Case
        </button>

        {dryRunResult && (
          <pre className="rounded-xl border border-white/10 bg-zinc-950 p-4 text-xs text-cyan-200 overflow-x-auto">
            {JSON.stringify(dryRunResult, null, 2)}
          </pre>
        )}
      </form>

      {/* Evaluation Weights + Jury Batch Drop */}
      <div className="rounded-2xl border border-white/10 bg-zinc-900/50 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
          <ShieldCheck className="h-4 w-4" /> Evaluation Weights & Jury Batch Runner
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">Value Weight</label>
            <input
              type="number"
              step="0.1"
              value={valueWeight}
              onChange={(e) => setValueWeight(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1">Rationale Weight</label>
            <input
              type="number"
              step="0.1"
              value={rationaleWeight}
              onChange={(e) => setRationaleWeight(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-white"
            />
          </div>
          <div>
            <label className="block text-zinc-400 mb-1">Citations Weight</label>
            <input
              type="number"
              step="0.1"
              value={citationsWeight}
              onChange={(e) => setCitationsWeight(Number(e.target.value))}
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-white"
            />
          </div>
        </div>

        <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-emerald-500/35 bg-emerald-500/5 p-6 text-center cursor-pointer hover:border-emerald-400/60">
          <UploadCloud className="h-7 w-7 text-emerald-400 mb-2" />
          <span className="text-xs font-medium text-white">
            Drop Practice_Queries or JURY_ONLY_Validation.xlsx to run batch evaluation
          </span>
          <input
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleBatchFile(f);
            }}
          />
        </label>

        {batchReport && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-zinc-950 p-3">
                <div className="text-zinc-500">Total Queries</div>
                <div className="text-lg font-semibold text-white">{batchReport.total_queries}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-950 p-3">
                <div className="text-zinc-500">Restricted Blocked</div>
                <div className="text-lg font-semibold text-amber-300">{batchReport.restricted_blocked_count}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-950 p-3">
                <div className="text-zinc-500">Restricted Leaks</div>
                <div className="text-lg font-semibold text-emerald-400">{batchReport.restricted_leaks}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-zinc-950 p-3">
                <div className="text-zinc-500">Weighted Score</div>
                <div className="text-lg font-semibold text-indigo-300">
                  {batchReport.average_score !== null ? `${Math.round(batchReport.average_score * 100)}%` : 'N/A (No key cols)'}
                </div>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950 divide-y divide-white/5 text-xs">
              {batchReport.results.map((r: any, idx: number) => (
                <div key={idx} className="p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-indigo-300">
                      {r.query_id || `#${idx + 1}`} · {r.project_id} · {r.viewer_role}
                    </span>
                    {r.restricted_blocked ? (
                      <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-300">
                        BLOCKED (Zero Leak)
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                        Value: {r.value}
                      </span>
                    )}
                  </div>
                  <div className="text-zinc-400">
                    Sources: {r.source_ids?.length ? r.source_ids.join(', ') : 'None'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
