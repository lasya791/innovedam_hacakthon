import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Filter,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface TodoBoardViewProps {
  effectiveClearance: 'Internal' | 'Confidential';
  userTeam?: string | null;
  onInspectDecision: (decisionId: string) => void;
  onToast: (text: string, tone: 'ok' | 'err') => void;
}

type StatusFilter = 'ALL' | 'PENDING' | 'BLOCKED' | 'ACKNOWLEDGED' | 'WITHDRAWN';

export function TodoBoardView({
  effectiveClearance,
  userTeam,
  onInspectDecision,
  onToast,
}: TodoBoardViewProps) {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [mineOnly, setMineOnly] = useState(false);
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['teamspace-todos', effectiveClearance, mineOnly],
    queryFn: () =>
      apiFetch<{ todos: any[] }>(
        `/api/teamspace/todos?clearance=${effectiveClearance}&mine=${mineOnly}`
      ),
  });

  const todos: any[] = data?.todos || [];

  const counts = useMemo(
    () => ({
      ALL: todos.length,
      PENDING: todos.filter((t) => t.status === 'PENDING').length,
      BLOCKED: todos.filter((t) => t.status === 'BLOCKED').length,
      ACKNOWLEDGED: todos.filter((t) => t.status === 'ACKNOWLEDGED').length,
      WITHDRAWN: todos.filter((t) => t.status === 'WITHDRAWN').length,
    }),
    [todos]
  );

  const visible = useMemo(
    () =>
      statusFilter === 'ALL' ? todos : todos.filter((t) => t.status === statusFilter),
    [todos, statusFilter]
  );

  async function updateTodoStatus(
    id: string,
    status: 'PENDING' | 'ACKNOWLEDGED' | 'BLOCKED',
    feedbackNote?: string
  ) {
    setBusyId(id);
    try {
      await apiFetch(`/api/ripple/dispatches/${id}/ack`, {
        method: 'PATCH',
        body: JSON.stringify({
          acknowledged: status === 'ACKNOWLEDGED',
          status,
          ...(feedbackNote !== undefined ? { feedbackNote } : {}),
        }),
      });
      await qc.invalidateQueries({ queryKey: ['teamspace-todos'] });
      await qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      await qc.invalidateQueries({ queryKey: ['ripple-decision-detail'] });
      onToast(`Updated action item to ${status}`, 'ok');
    } catch (err: any) {
      onToast(err.message || 'Could not update To-Do status', 'err');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Header Bento Card */}
        <section
          style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)]">
                <CheckSquare className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em]">
                  Team Action To-Do
                </h2>
                <p className="text-[12.5px] text-[var(--text-muted)]">
                  Collects dispatched Decision Inbox actions cleanly under Rules R1, R4 &amp; R5 (drafts excluded, confidential context redacted, reversals marked withdrawn).
                </p>
              </div>
            </div>

            <button
              onClick={() => setMineOnly((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-[12px] font-medium transition ${
                mineOnly
                  ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subcard)] text-[var(--text-secondary)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              {mineOnly ? `My Scope (${userTeam || 'Me'})` : 'All Teams'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'ALL', label: 'All Actions' },
                { id: 'PENDING', label: 'Pending' },
                { id: 'BLOCKED', label: 'Flagged Conflicts' },
                { id: 'ACKNOWLEDGED', label: 'Completed / Acked' },
                { id: 'WITHDRAWN', label: 'Withdrawn (R5)' },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((pill) => (
              <button
                key={pill.id}
                onClick={() => setStatusFilter(pill.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition ${
                  statusFilter === pill.id
                    ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-subcard)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{pill.label}</span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {counts[pill.id]}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Action Items List */}
        {isLoading ? (
          <div className="h-32 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] animate-pulse" />
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-10 text-center space-y-2">
            <CheckSquare className="h-6 w-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-[13.5px] font-medium">No dispatched action items match this view</p>
            <p className="text-[12px] text-[var(--text-muted)]">
              Dispatch an Approved decision from the Decision Inbox to populate actionable stakeholder To-Dos here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((t) => {
              const isWithdrawn = t.status === 'WITHDRAWN';
              return (
                <div
                  key={t.id}
                  style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                        style={
                          isWithdrawn
                            ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                            : t.status === 'ACKNOWLEDGED'
                              ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                              : t.status === 'BLOCKED'
                                ? { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                                : { backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }
                        }
                      >
                        {t.status}
                      </span>
                      <span className="font-mono text-[11.5px] font-semibold">
                        {t.decisionId} · {t.programId}
                      </span>
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        {t.recipientId} ({t.recipientTeam})
                      </span>
                      {t.redacted && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                        >
                          <Lock className="h-2.5 w-2.5" /> R4 Safe Context
                        </span>
                      )}
                      {t.isReversal && (
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{ backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }}
                        >
                          <RotateCcw className="h-2.5 w-2.5" /> Reversal Action
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => onInspectDecision(t.decisionId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      Inspect {t.decisionId} <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>

                  <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3.5 py-2.5 text-[12.5px] leading-[1.55] text-[var(--text-secondary)]">
                    {t.safeMessage}
                  </p>

                  {t.workDetails?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {t.workDetails.map((w: any) => (
                        <span
                          key={w.workId}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]"
                        >
                          {w.workId} · {w.deliverable}
                          {w.dueDate ? ` (due ${w.dueDate})` : ''}
                        </span>
                      ))}
                    </div>
                  )}

                  {!isWithdrawn && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                      <div className="flex items-center gap-2">
                        <button
                          disabled={busyId === t.id}
                          onClick={() =>
                            updateTodoStatus(
                              t.id,
                              t.acknowledged ? 'PENDING' : 'ACKNOWLEDGED'
                            )
                          }
                          style={
                            t.acknowledged
                              ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                              : { backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11.5px] font-semibold"
                        >
                          {t.acknowledged ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" /> Done (Acked)
                            </>
                          ) : (
                            <>
                              <Check className="h-3.5 w-3.5" /> Mark Complete
                            </>
                          )}
                        </button>
                        <button
                          disabled={busyId === t.id}
                          onClick={() => updateTodoStatus(t.id, 'BLOCKED')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5" /> Flag Conflict
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 flex-1 max-w-md">
                        <input
                          type="text"
                          value={feedbackDrafts[t.id] ?? t.feedbackNote ?? ''}
                          onChange={(e) =>
                            setFeedbackDrafts((p) => ({ ...p, [t.id]: e.target.value }))
                          }
                          placeholder="Add status note..."
                          className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1 text-[11.5px] focus:outline-none"
                        />
                        <button
                          disabled={busyId === t.id}
                          onClick={() =>
                            updateTodoStatus(
                              t.id,
                              t.status === 'BLOCKED' ? 'BLOCKED' : 'ACKNOWLEDGED',
                              feedbackDrafts[t.id] ?? ''
                            )
                          }
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-2.5 py-1 text-[11px] font-medium"
                        >
                          Save Note
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
