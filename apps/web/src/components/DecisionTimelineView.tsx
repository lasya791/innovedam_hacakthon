import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle, FileText, GitCommitHorizontal, Clock, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

export function DecisionTimelineView() {
  const { selectedProjectId, setSelectedProjectId, asOf, setAsOf } = useAppStore();

  const { data: overview } = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiFetch('/api/knowledge/overview'),
  });

  const { data: timeline, isLoading } = useQuery({
    queryKey: ['timeline', selectedProjectId, asOf],
    queryFn: () =>
      apiFetch(
        `/api/knowledge/timeline?projectId=${encodeURIComponent(selectedProjectId)}&asOf=${encodeURIComponent(asOf)}`
      ),
  });

  const projects = overview?.projects || [];
  const departments = overview?.departments || [];
  const documents = timeline?.documents || [];
  const meetings = timeline?.meetings || [];

  return (
    <div className="space-y-6">
      {/* Top Controls + as_of Time-Travel Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Decision & Context Timeline</h2>
          <p className="text-xs text-zinc-400">
            Trace why decisions changed, who approved them, and inspect any historical point in time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
          >
            {projects.length === 0 ? (
              <option value="P001">P001 · Atlas checkout</option>
            ) : (
              projects.map((p: any) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.projectId} · {p.name}
                </option>
              ))
            )}
          </select>

          <div className="flex items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5">
            <Clock className="h-3.5 w-3.5 text-indigo-300" />
            <span className="text-[11px] text-indigo-200">as_of (IST):</span>
            <input
              type="datetime-local"
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
              className="bg-transparent text-xs font-mono text-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Departments & Health Summary Strip */}
      {departments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs text-zinc-400 mr-1">
            <Users className="h-3.5 w-3.5" /> Teams:
          </span>
          {departments.map((d: any) => (
            <span
              key={d.id}
              className="rounded-full border border-white/10 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-300"
            >
              {d.name}
            </span>
          ))}
        </div>
      )}

      {/* Timeline Feed */}
      {isLoading ? (
        <div className="text-sm text-zinc-400">Loading timeline...</div>
      ) : documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-sm text-zinc-400">
          No visible records for <span className="font-mono text-zinc-200">{selectedProjectId}</span> on or before{' '}
          <span className="font-mono text-zinc-200">{asOf}</span>. Upload <code className="text-indigo-300">PS01_Missing_Context.xlsx</code> in Admin Ingestion to populate your ecosystem.
        </div>
      ) : (
        <div className="relative space-y-4 pl-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-white/10">
          {documents.map((doc: any) => {
            const isApproved = doc.status === 'Approved';
            const isUnapproved = doc.status === 'Unapproved' || doc.status === 'Draft';
            return (
              <div
                key={doc.docId}
                className={`relative rounded-xl border p-4 transition ${
                  isApproved
                    ? 'border-emerald-500/25 bg-emerald-500/5'
                    : isUnapproved
                      ? 'border-amber-500/25 bg-amber-500/5'
                      : 'border-white/10 bg-zinc-900/40'
                }`}
              >
                <span
                  className={`absolute -left-[21px] top-5 h-2.5 w-2.5 rounded-full ring-4 ring-[#09090b] ${
                    isApproved ? 'bg-emerald-400' : isUnapproved ? 'bg-amber-400' : 'bg-zinc-500'
                  }`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isApproved ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : isUnapproved ? (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    ) : (
                      <FileText className="h-4 w-4 text-zinc-400" />
                    )}
                    <span className="text-sm font-semibold text-white">{doc.title}</span>
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
                      {doc.docId}
                    </span>
                    <span className="rounded bg-white/5 px-2 py-0.5 text-[10px] text-zinc-300">
                      {doc.status}
                    </span>
                    {doc.supersedesDoc && (
                      <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-300">
                        <GitCommitHorizontal className="h-3 w-3" /> Supersedes {doc.supersedesDoc}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                    <span>{doc.visibility}</span>
                    <span>·</span>
                    <span className="font-mono">{new Date(doc.timestamp).toLocaleString()}</span>
                  </div>
                </div>
                <p className="mt-2 text-sm text-zinc-200">{doc.body}</p>
              </div>
            );
          })}

          {meetings.map((mt: any) => (
            <div key={mt.meetingId} className="relative rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
              <span className="absolute -left-[21px] top-5 h-2.5 w-2.5 rounded-full bg-cyan-400 ring-4 ring-[#09090b]" />
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-cyan-300">Meeting Transcript · {mt.meetingId}</span>
                <span className="font-mono text-zinc-500">{new Date(mt.timestamp).toLocaleString()}</span>
              </div>
              <p className="mt-1.5 text-sm text-zinc-200">{mt.transcriptExcerpt}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
