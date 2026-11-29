import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UploadCloud, CheckCircle2, AlertTriangle, Sparkles, Check } from 'lucide-react';
import { apiFetch } from '../lib/api';

export function AdminIngestionView() {
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const { data: jobsData } = useQuery({
    queryKey: ['admin-jobs'],
    queryFn: () => apiFetch('/api/admin/jobs'),
  });

  async function handleFileUpload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const data = await apiFetch('/api/admin/upload', {
        method: 'POST',
        body: form,
      });
      setUploadResult(data);
      qc.invalidateQueries({ queryKey: ['admin-jobs'] });
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleApproveJob(jobId: string) {
    setApprovingId(jobId);
    try {
      await apiFetch(`/api/admin/jobs/${jobId}/approve`, { method: 'POST' });
      qc.invalidateQueries({ queryKey: ['admin-jobs'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      qc.invalidateQueries({ queryKey: ['timeline'] });
    } finally {
      setApprovingId(null);
    }
  }

  const jobs = jobsData?.jobs || [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-white">Admin Auto-Segregation & Model Training</h2>
        <p className="text-xs text-zinc-400">
          Drag and drop <code className="text-indigo-300">.xlsx</code> workbooks (e.g.{' '}
          <code className="text-indigo-300">PS01_Missing_Context.xlsx</code>) to automatically segregate People,
          Departments, Projects, Decisions, Tasks & Meetings, train the authority classifier, and review conflicts.
        </p>
      </div>

      {/* Drag & Drop Zone */}
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) handleFileUpload(f);
        }}
        className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-500/35 bg-indigo-500/5 p-10 text-center cursor-pointer hover:border-indigo-400/60 transition"
      >
        <UploadCloud className="h-10 w-10 text-indigo-400 mb-3" />
        <div className="text-sm font-medium text-white">
          {uploading ? 'Parsing, training NLP model & segregating entities...' : 'Drop .xlsx file here or click to browse'}
        </div>
        <div className="mt-1 text-xs text-zinc-400">
          Supports multi-sheet workbooks (People, Projects, Documents, Messages, Tasks, Meetings, Access_Rules)
        </div>
        <input
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f);
          }}
        />
      </label>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {uploadResult && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <Sparkles className="h-4 w-4" /> Auto-Segregation & Classifier Complete
            </span>
            <span className="text-xs font-mono text-zinc-400">{uploadResult.parsed?.mode}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {Object.entries(uploadResult.parsed?.counts || {}).map(([k, v]) => (
              <div key={k} className="rounded-lg border border-white/10 bg-zinc-950 p-2.5">
                <div className="text-zinc-500 capitalize">{k}</div>
                <div className="text-base font-semibold text-white">{String(v)}</div>
              </div>
            ))}
          </div>
          {uploadResult.parsed?.training?.trained && (
            <div className="text-xs text-cyan-300">
              Model trained on {uploadResult.parsed.training.samples} samples · Classes:{' '}
              {uploadResult.parsed.training.classes.join(', ')}
            </div>
          )}
        </div>
      )}

      {/* Ingestion Review Queue */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-zinc-200">Ingestion Review Queue</h3>
        {jobs.length === 0 ? (
          <div className="text-xs text-zinc-500">No ingestion jobs yet.</div>
        ) : (
          jobs.map((job: any) => (
            <div key={job.id} className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-white">{job.filename}</div>
                  <div className="text-[11px] text-zinc-400">
                    Status: <span className="text-indigo-300 font-mono">{job.status}</span> ·{' '}
                    {new Date(job.createdAt).toLocaleString()}
                  </div>
                </div>
                {job.status !== 'COMPLETED' ? (
                  <button
                    onClick={() => handleApproveJob(job.id)}
                    disabled={approvingId === job.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {approvingId === job.id ? 'Committing...' : 'Approve & Commit to Knowledge Graph'}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" /> Published
                  </span>
                )}
              </div>

              {job.items?.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950 divide-y divide-white/5">
                  {job.items.slice(0, 25).map((item: any) => (
                    <div key={item.id} className="flex items-center justify-between px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 truncate">
                        <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
                          {item.entityType}
                        </span>
                        <span className="truncate text-zinc-300">
                          {item.payloadJson?.name ||
                            item.payloadJson?.project ||
                            item.payloadJson?.doc_id ||
                            JSON.stringify(item.payloadJson).slice(0, 60)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        {item.conflictFlag && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> Conflict / Draft
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-zinc-400">
                          {Math.round(item.confidenceScore * 100)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
