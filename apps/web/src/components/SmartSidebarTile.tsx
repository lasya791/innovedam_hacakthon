import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Sparkles,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Send,
  X,
  FileText,
  Clock,
  CheckSquare,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

export function SmartSidebarTile() {
  const { selectedProjectId, asOf, sidebarOpen, setSidebarOpen } = useAppStore();
  const [question, setQuestion] = useState('');
  const [askResult, setAskResult] = useState<any | null>(null);
  const [asking, setAsking] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['sidebar', selectedProjectId, asOf],
    queryFn: () =>
      apiFetch(`/api/knowledge/sidebar/${selectedProjectId}?asOf=${encodeURIComponent(asOf)}`),
    enabled: sidebarOpen && Boolean(selectedProjectId),
  });

  if (!sidebarOpen) {
    return (
      <button
        onClick={() => setSidebarOpen(true)}
        className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full border border-indigo-500/40 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-indigo-300 shadow-xl hover:bg-zinc-800 transition"
      >
        <Sparkles className="h-4 w-4" /> Open Sidebar Tile
      </button>
    );
  }

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    try {
      const res = await apiFetch('/api/knowledge/ask', {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProjectId,
          question,
          asOf,
        }),
      });
      setAskResult(res);
    } finally {
      setAsking(false);
    }
  }

  const resolution = data?.resolution;

  return (
    <aside className="w-full lg:w-96 shrink-0 border-l border-white/10 bg-zinc-950/95 flex flex-col h-full overflow-hidden">
      {/* Tile Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 rounded-full bg-indigo-400 animate-pulse" />
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Smart Context Tile
          </span>
          <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
            {selectedProjectId}
          </span>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="rounded p-1 text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
          title="Collapse Sidebar Tile"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Context Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <Clock className="h-3.5 w-3.5 text-indigo-400" />
          <span>As-of snapshot:</span>
          <span className="font-mono text-zinc-200">{asOf.replace('T', ' ')} IST</span>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-white/10 bg-zinc-900/40 p-4 text-xs text-zinc-400">
            Resolving authoritative context...
          </div>
        ) : data?.restrictedBlocked ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
              <ShieldAlert className="h-4 w-4" /> Restricted Project — Access Denied
            </div>
            <p className="text-xs text-rose-200/80">
              Zero-leak enforcement is active. Your current role does not have clearance to view values,
              rationale, or source records for {selectedProjectId}.
            </p>
          </div>
        ) : resolution ? (
          <>
            {/* Authoritative Decision Card */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Authoritative Decision
                </span>
                <span className="text-[10px] text-zinc-400">
                  Conf: {Math.round((resolution.confidence ?? 0.9) * 100)}%
                </span>
              </div>
              <div className="text-sm font-semibold text-white">
                {resolution.value || 'No approved decision yet'}
              </div>
              {resolution.rationale && (
                <p className="text-xs text-zinc-300 leading-relaxed">
                  <span className="text-zinc-500">Rationale:</span> {resolution.rationale}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(resolution.source_ids || []).map((id: string) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded bg-indigo-500/15 border border-indigo-500/25 px-2 py-0.5 text-[10px] font-mono text-indigo-300"
                  >
                    <FileText className="h-2.5 w-2.5" /> {id}
                  </span>
                ))}
              </div>
            </div>

            {/* Superseded History */}
            {resolution.superseded_ids?.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-zinc-900/40 p-3 space-y-1.5">
                <div className="text-[11px] font-medium text-zinc-400">Superseded Records</div>
                <div className="flex flex-wrap gap-1.5">
                  {resolution.superseded_ids.map((id: string) => (
                    <span key={id} className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-mono text-zinc-400 line-through">
                      {id}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Unapproved / Conflicting Alternatives */}
            {resolution.unapproved_alternatives?.length > 0 && (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> Unapproved / Draft Noise ({resolution.unapproved_alternatives.length})
                </div>
                <ul className="space-y-1 text-[11px] text-zinc-400 list-disc pl-4">
                  {resolution.unapproved_alternatives.slice(0, 3).map((alt: string, idx: number) => (
                    <li key={idx}>{alt}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Linked Open Tasks */}
            {data?.tasks?.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-zinc-900/40 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
                  <CheckSquare className="h-3.5 w-3.5 text-cyan-400" /> Project Tasks ({data.tasks.length})
                </div>
                <div className="space-y-1.5">
                  {data.tasks.slice(0, 4).map((t: any) => (
                    <div key={t.taskId} className="flex items-center justify-between text-xs">
                      <span className="truncate text-zinc-300">{t.title}</span>
                      <span className="ml-2 shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : null}

        {/* Ask & Retrieve Result */}
        {askResult && (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 space-y-2">
            <div className="text-[11px] font-semibold text-indigo-300">Q&A Result</div>
            <p className="text-xs text-zinc-100 leading-relaxed">{askResult.answer}</p>
            {askResult.source_ids?.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {askResult.source_ids.map((id: string) => (
                  <span key={id} className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-cyan-300">
                    {id}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Ask Input */}
      <form onSubmit={handleAsk} className="border-t border-white/10 p-3 bg-zinc-950">
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 focus-within:border-indigo-500">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask about ${selectedProjectId}...`}
            className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={asking}
            className="rounded-lg bg-indigo-500 p-1.5 text-white hover:bg-indigo-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
