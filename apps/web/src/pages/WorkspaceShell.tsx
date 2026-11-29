import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  BellOff,
  Briefcase,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Coins,
  Compass,
  Eye,
  FileEdit,
  FolderKanban,
  GitBranch,
  Headphones,
  Inbox,
  Layers,
  Lock,
  LogOut,
  Megaphone,
  Moon,
  Palette,
  PauseCircle,
  Pencil,
  PenTool,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  UploadCloud,
  Users,
  Wallet,
  Wind,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { GovernanceModal } from '../components/GovernanceModal';
import { TodoBoardView } from '../components/TodoBoardView';
import { ProjectsDocsView } from '../components/ProjectsDocsView';
import { InfiniteWhiteboardView } from '../components/InfiniteWhiteboardView';
import { RelaxBreakView } from '../components/RelaxBreakView';
import { CalendarView } from '../components/CalendarView';

type InboxFilter = 'all' | 'approved' | 'draft' | 'reversals' | 'confidential';

function DecisionTypeIcon({ type, className = 'h-4 w-4' }: { type: string; className?: string }) {
  const t = (type || '').toLowerCase();
  if (t.includes('budget')) return <Wallet className={className} />;
  if (t.includes('reschedule')) return <CalendarClock className={className} />;
  if (t.includes('cancel')) return <XCircle className={className} />;
  if (t.includes('suspend')) return <PauseCircle className={className} />;
  if (t.includes('reverse')) return <RotateCcw className={className} />;
  return <Compass className={className} />;
}

function TeamIcon({ team, className = 'h-3.5 w-3.5' }: { team: string; className?: string }) {
  switch (team) {
    case 'Engineering':
      return <Code2 className={className} />;
    case 'Product':
      return <Compass className={className} />;
    case 'Design':
      return <Palette className={className} />;
    case 'Marketing':
      return <Megaphone className={className} />;
    case 'Sales':
      return <TrendingUp className={className} />;
    case 'Support':
      return <Headphones className={className} />;
    case 'Finance':
      return <Coins className={className} />;
    case 'Legal':
      return <Scale className={className} />;
    case 'Operations':
      return <Wrench className={className} />;
    case 'Security':
      return <Shield className={className} />;
    default:
      return <Briefcase className={className} />;
  }
}

export function WorkspaceShell() {
  const { user, token, setAuth, logout, theme, toggleTheme } = useAppStore();
  const qc = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [regeneratedCode, setRegeneratedCode] = useState<string | null>(null);
  const [regenBusy, setRegenBusy] = useState(false);

  // Keep user role, team, and organization synced live on workspace reload
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    apiFetch<{ user: any }>('/api/auth/me')
      .then((res) => {
        if (!cancelled && res?.user) {
          setAuth(token, res.user);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, setAuth]);

  const [filter, setFilter] = useState<InboxFilter>('all');
  const [workspaceSection, setWorkspaceSection] = useState<
    'inbox' | 'todo' | 'projects' | 'calendar' | 'whiteboard' | 'relax'
  >('inbox');
  const [whiteboardPreset, setWhiteboardPreset] = useState<{
    boardKey: string;
    title: string;
    team: string;
  } | null>(null);
  const [inboxExpanded, setInboxExpanded] = useState(true);
  const [impactExpanded, setImpactExpanded] = useState(true);
  const [stakeholdersExpanded, setStakeholdersExpanded] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [highlightedOwner, setHighlightedOwner] = useState<string | null>(null);

  const [showNewModal, setShowNewModal] = useState(false);
  const [editingDecisionId, setEditingDecisionId] = useState<string | null>(null);
  const [decisionModalError, setDecisionModalError] = useState<string | null>(null);
  const [savingDecision, setSavingDecision] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showEvalModal, setShowEvalModal] = useState(false);
  const [showAccessModal, setShowAccessModal] = useState(false);
  const [evalReport, setEvalReport] = useState<any | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});

  // New Decision Intake Form state
  const [newDec, setNewDec] = useState({
    decisionId: `B${String(Math.floor(61 + Math.random() * 30))}`,
    programId: 'P001',
    rootWorkId: 'W001',
    decisionType: 'Budget revision',
    status: 'Approved' as 'Approved' | 'Draft',
    visibility: 'Internal' as 'Internal' | 'Confidential',
    reversesId: '',
    decisionText: '',
  });

  const isPrivileged = user?.appRole === 'ADMIN' || user?.appRole === 'MANAGER';
  const canManageAccess = isPrivileged || user?.appRole === 'TEAM_LEAD';
  const [clearanceOverride, setClearanceOverride] = useState<'Confidential' | 'Internal'>(
    isPrivileged ? 'Confidential' : 'Internal'
  );
  useEffect(() => {
    setClearanceOverride(isPrivileged ? 'Confidential' : 'Internal');
  }, [isPrivileged]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calState = params.get('calendar');
    if (calState) {
      setWorkspaceSection('calendar');
      setStatusMsg({
        text:
          calState === 'connected'
            ? 'Google Calendar connected — two-way sync active'
            : 'Google Calendar authorization cancelled or incomplete',
        tone: calState === 'connected' ? 'ok' : 'err',
      });
      window.history.replaceState({}, '', '/app');
    }
  }, []);

  const effectiveClearance = isPrivileged ? clearanceOverride : 'Internal';

  const { data: govBadgeData } = useQuery({
    queryKey: ['governance-overview'],
    queryFn: () => apiFetch<any>('/api/governance/overview'),
    enabled: canManageAccess,
    staleTime: 15_000,
  });
  const pendingApprovalsCount: number = govBadgeData?.pendingUsers?.length || 0;

  const { data: todoBadgeData } = useQuery({
    queryKey: ['teamspace-todos', effectiveClearance, false],
    queryFn: () => apiFetch<any>(`/api/teamspace/todos?clearance=${effectiveClearance}&mine=false`),
    staleTime: 15_000,
  });
  const pendingTodosCount: number = (todoBadgeData?.todos || []).filter(
    (t: any) => t.status === 'PENDING' || t.status === 'BLOCKED'
  ).length;

  const [importing, setImporting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const { data: listData, isLoading: listLoading } = useQuery({
    queryKey: ['ripple-decisions', effectiveClearance],
    queryFn: () => apiFetch(`/api/ripple/decisions?clearance=${effectiveClearance}`),
  });

  const decisions: any[] = listData?.decisions || [];

  const filteredDecisions = useMemo(() => {
    return decisions.filter((d) => {
      if (filter === 'approved' && d.status !== 'Approved') return false;
      if (filter === 'draft' && d.status !== 'Draft') return false;
      if (filter === 'reversals' && !d.isReversal) return false;
      if (filter === 'confidential' && d.visibility !== 'Confidential') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          d.decisionId.toLowerCase().includes(q) ||
          d.programId.toLowerCase().includes(q) ||
          d.decisionType.toLowerCase().includes(q) ||
          (d.displayText || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [decisions, filter, searchQuery]);

  const activeDecisionId =
    filteredDecisions.find((d) => d.decisionId === selectedId)?.decisionId ||
    filteredDecisions[0]?.decisionId ||
    null;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
        if (e.key === 'Escape') {
          setSearchQuery('');
          (document.activeElement as HTMLElement).blur();
        }
        return;
      }
      if (filteredDecisions.length === 0) return;
      const idx = filteredDecisions.findIndex((d) => d.decisionId === activeDecisionId);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = filteredDecisions[(idx + 1) % filteredDecisions.length];
        if (next) setSelectedId(next.decisionId);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev =
          filteredDecisions[(idx - 1 + filteredDecisions.length) % filteredDecisions.length];
        if (prev) setSelectedId(prev.decisionId);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredDecisions, activeDecisionId]);

  useEffect(() => {
    setHighlightedOwner(null);
  }, [activeDecisionId]);

  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ['ripple-decision-detail', activeDecisionId, effectiveClearance],
    queryFn: () =>
      apiFetch(`/api/ripple/decisions/${activeDecisionId}?clearance=${effectiveClearance}`),
    enabled: Boolean(activeDecisionId),
  });

  const analysis = detailData?.analysis;
  const dispatches: any[] = detailData?.dispatches || [];
  const actionLogs: any[] = detailData?.actionLogs || [];
  const dispatchByRecipient = new Map(dispatches.map((d) => [d.recipientId, d]));

  const rippleWaves = useMemo(() => {
    if (!analysis?.affectedWorkItems) return [];
    const map = new Map<number, any[]>();
    for (const w of analysis.affectedWorkItems) {
      const list = map.get(w.depth) ?? [];
      list.push(w);
      map.set(w.depth, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [analysis]);

  const affectedTeams = useMemo(() => {
    if (!analysis?.notifiedStakeholders) return [];
    return Array.from(new Set(analysis.notifiedStakeholders.map((s: any) => s.team))) as string[];
  }, [analysis]);

  async function handleFileImport(file: File) {
    setImporting(true);
    setStatusMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch('/api/ripple/ingest', { method: 'POST', body: form });
      setStatusMsg({
        text: res.incremental
          ? `Added ${res.counts?.decisions ?? 0} sequential unseen decisions`
          : `Imported ${res.counts?.decisions ?? 0} decisions & ${res.counts?.work_items ?? 0} work items`,
        tone: 'ok',
      });
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail'] });
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Import failed', tone: 'err' });
    } finally {
      setImporting(false);
    }
  }

  async function handleCreateOrEditDecision(e: React.FormEvent) {
    e.preventDefault();
    setDecisionModalError(null);
    setSavingDecision(true);
    try {
      const payload = {
        ...newDec,
        reversesId: newDec.decisionType === 'Reverse' ? newDec.reversesId || null : null,
      };
      if (editingDecisionId) {
        await apiFetch(`/api/ripple/decisions/${editingDecisionId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatusMsg({ text: `Updated decision ${editingDecisionId}`, tone: 'ok' });
        setSelectedId(editingDecisionId);
      } else {
        await apiFetch('/api/ripple/decisions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatusMsg({ text: `Submitted decision ${newDec.decisionId}`, tone: 'ok' });
        setSelectedId(newDec.decisionId);
      }
      setShowNewModal(false);
      setEditingDecisionId(null);
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail'] });
    } catch (err: any) {
      const msg = err.message || 'Could not save decision';
      setDecisionModalError(msg);
      setStatusMsg({ text: msg, tone: 'err' });
    } finally {
      setSavingDecision(false);
    }
  }

  function openNewDecisionModal() {
    setEditingDecisionId(null);
    setDecisionModalError(null);
    const maxNum = decisions.reduce((max, d) => {
      const m = String(d.decisionId || '').match(/^B(\d+)$/i);
      const n = m ? parseInt(m[1], 10) : 0;
      return n > max ? n : max;
    }, decisions.length);
    const nextNum = maxNum + 1;
    setNewDec({
      decisionId: `B${String(nextNum).padStart(3, '0')}`,
      programId: 'P001',
      rootWorkId: 'W001',
      decisionType: 'Budget revision',
      status: 'Approved',
      visibility: 'Internal',
      reversesId: '',
      decisionText: '',
    });
    setShowNewModal(true);
  }

  function openEditDecisionModal() {
    if (!analysis) return;
    if (analysis.redactedForViewer) {
      setStatusMsg({
        text: 'Switch to Confidential view in the top bar before editing a Confidential decision.',
        tone: 'err',
      });
      return;
    }
    setDecisionModalError(null);
    setEditingDecisionId(analysis.decisionId);
    setNewDec({
      decisionId: analysis.decisionId,
      programId: analysis.programId,
      rootWorkId: analysis.rootWorkId,
      decisionType: analysis.decisionType,
      status: analysis.status,
      visibility: analysis.visibility,
      reversesId: analysis.reversesId || '',
      decisionText: analysis.displayText || '',
    });
    setShowNewModal(true);
  }

  async function handleDeleteDecision(decisionId: string) {
    try {
      await apiFetch(`/api/ripple/decisions/${decisionId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSelectedId(null);
      setStatusMsg({ text: `Deleted decision ${decisionId}`, tone: 'ok' });
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail'] });
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Could not delete decision', tone: 'err' });
    }
  }

  async function handleRunBenchmark(file?: File) {
    setEvaluating(true);
    try {
      const options: RequestInit = { method: 'POST' };
      if (file) {
        const form = new FormData();
        form.append('file', file);
        options.body = form;
      }
      const report = await apiFetch('/api/ripple/evaluate', options);
      setEvalReport(report);
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Benchmark failed', tone: 'err' });
    } finally {
      setEvaluating(false);
    }
  }

  async function handleDispatch() {
    if (!activeDecisionId) return;
    setDispatching(true);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/ripple/decisions/${activeDecisionId}/dispatch`, { method: 'POST' });
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail', activeDecisionId] });
      qc.invalidateQueries({ queryKey: ['teamspace-todos'] });
      qc.invalidateQueries({ queryKey: ['calendar-events'] });
      setStatusMsg({
        text: `Dispatched notifications to ${analysis?.notifiedStakeholdersCount ?? 0} owners`,
        tone: 'ok',
      });
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Dispatch failed', tone: 'err' });
    } finally {
      setDispatching(false);
    }
  }

  async function handleUndispatch() {
    if (!activeDecisionId) return;
    setDispatching(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ undispatchedCount: number }>(
        `/api/ripple/decisions/${activeDecisionId}/undispatch`,
        { method: 'POST' }
      );
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail', activeDecisionId] });
      qc.invalidateQueries({ queryKey: ['teamspace-todos'] });
      qc.invalidateQueries({ queryKey: ['calendar-events'] });
      setStatusMsg({
        text: `Undispatched ${res.undispatchedCount} notification(s) cleanly (logged in governance audit)`,
        tone: 'ok',
      });
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Undispatch failed', tone: 'err' });
    } finally {
      setDispatching(false);
    }
  }

  async function updateDispatchStatus(
    dispatchId: string,
    status: 'PENDING' | 'ACKNOWLEDGED' | 'BLOCKED',
    feedbackNote?: string
  ) {
    try {
      await apiFetch(`/api/ripple/dispatches/${dispatchId}/ack`, {
        method: 'PATCH',
        body: JSON.stringify({
          acknowledged: status === 'ACKNOWLEDGED',
          status,
          ...(feedbackNote !== undefined ? { feedbackNote } : {}),
        }),
      });
      qc.invalidateQueries({ queryKey: ['ripple-decisions'] });
      qc.invalidateQueries({ queryKey: ['ripple-decision-detail', activeDecisionId] });
    } catch (err: any) {
      setStatusMsg({ text: err.message || 'Could not update status', tone: 'err' });
    }
  }

  const counts = {
    all: decisions.length,
    approved: decisions.filter((d) => d.status === 'Approved').length,
    draft: decisions.filter((d) => d.status === 'Draft').length,
    reversals: decisions.filter((d) => d.isReversal).length,
    confidential: decisions.filter((d) => d.visibility === 'Confidential').length,
  };

  const totalDispatched = decisions.filter((d) => d.dispatchedCount > 0).length;
  const ackedCount = dispatches.filter((d) => d.acknowledged).length;

  return (
    <div
      data-theme={theme}
      className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] tracking-[-0.01em] transition-colors duration-200"
    >
      {/* 1. Minimal Icon Rail (clean, zero duplicate clutter) */}
      <aside className="flex w-[56px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-rail)] py-4">
        <div className="flex flex-col items-center gap-3.5">
          <button
            onClick={() => setWorkspaceSection('inbox')}
            title="OneStop · Decision Inbox"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs transition hover:bg-[var(--bg-card-hover)]"
          >
            <Layers className="h-4 w-4" />
          </button>

          <div className="h-px w-5 bg-[var(--border-subtle)]" />

          <button
            onClick={() => {
              if (workspaceSection !== 'inbox') {
                setWorkspaceSection('inbox');
                setInboxExpanded(true);
              } else {
                setInboxExpanded((v) => !v);
              }
            }}
            title="Toggle Decision Inbox"
            className={`flex h-9 w-9 items-center justify-center rounded-xl border shadow-xs transition hover:bg-[var(--bg-card-hover)] ${
              workspaceSection === 'inbox'
                ? 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-card)]/60 text-[var(--text-secondary)]'
            }`}
          >
            <Inbox className="h-[17px] w-[17px]" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2.5 shrink-0">
          <button
            onClick={logout}
            title="Sign out"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] transition"
          >
            <LogOut className="h-4 w-4" />
          </button>

          <button
            onClick={() => {
              setRegeneratedCode(null);
              setShowAccountModal(true);
            }}
            title={`${user?.name || 'User'} · ${user?.appRole || 'STAFF'} (Account & Recovery Code)`}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] text-[11px] font-semibold hover:border-indigo-400 transition"
          >
            {(user?.name || 'O').charAt(0).toUpperCase()}
          </button>
        </div>
      </aside>

      {/* 2. Clean Huly Bento Sidebar */}
      <aside className="flex w-[244px] shrink-0 flex-col justify-between gap-3 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5">
        <div className="flex-1 min-h-0 space-y-4 overflow-y-auto pr-0.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[16px] font-semibold tracking-[-0.02em]">OneStop</span>
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              {user?.appRole || 'STAFF'}
            </span>
          </div>

          <div className="flex h-9 items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 focus-within:border-[var(--border-strong)] transition">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Run search..."
                className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>
            <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-muted)]">
              ⌘K
            </kbd>
          </div>

          {/* Expandable / Collapsible Decision Inbox Tile carrying all sub-tiles */}
          <div className="space-y-1.5">
            <button
              onClick={() => setInboxExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-2 text-[12.5px] font-semibold transition hover:bg-[var(--bg-card-hover)]"
              style={{ boxShadow: 'var(--card-shadow)' }}
            >
              <span className="flex items-center gap-2">
                {inboxExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                )}
                <Inbox className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                <span>Decision Inbox</span>
              </span>
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                {counts.all}
              </span>
            </button>

            {inboxExpanded && (
              <nav className="space-y-1 pt-0.5 animate-fade-in">
                {(
                  [
                    { id: 'all', label: 'All Decisions', count: counts.all, icon: Layers },
                    { id: 'approved', label: 'Approved Actions', count: counts.approved, icon: CheckCircle2 },
                    { id: 'draft', label: 'Drafts (Inert)', count: counts.draft, icon: FileEdit },
                    { id: 'reversals', label: 'Reversals', count: counts.reversals, icon: RotateCcw },
                    { id: 'confidential', label: 'Confidential', count: counts.confidential, icon: ShieldCheck },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const isActive = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setWorkspaceSection('inbox');
                        setFilter(item.id);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12px] transition ${
                        workspaceSection === 'inbox' && isActive
                          ? 'border border-[var(--border-strong)] bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-xs'
                          : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-card)]/60 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)]">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span>{item.label}</span>
                      </span>
                      <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {item.count}
                      </kbd>
                    </button>
                  );
                })}
              </nav>
            )}
          </div>

          {/* Unified Team Workspace Modules */}
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            <div className="px-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              Workspace
            </div>
            <nav className="space-y-1">
              {[
                { id: 'todo' as const, label: 'To-Do', icon: CheckSquare, badge: pendingTodosCount },
                { id: 'projects' as const, label: 'Projects & Docs', icon: FolderKanban },
                { id: 'calendar' as const, label: 'Calendar', icon: CalendarDays },
                { id: 'whiteboard' as const, label: 'Whiteboard', icon: PenTool },
                { id: 'relax' as const, label: 'Relax Break', icon: Wind },
              ].map((mod) => {
                const Icon = mod.icon;
                const active = workspaceSection === mod.id;
                return (
                  <button
                    key={mod.id}
                    onClick={() => setWorkspaceSection(mod.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12px] transition ${
                      active
                        ? 'border border-[var(--border-strong)] bg-[var(--bg-card)] font-medium text-[var(--text-primary)] shadow-xs'
                        : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-card)]/60 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)]">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span>{mod.label}</span>
                    </span>
                    {mod.badge !== undefined && mod.badge > 0 && (
                      <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {mod.badge}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        <div
          style={{ backgroundImage: 'var(--top-sheen)' }}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Coordinated
            </span>
            <span className="font-mono font-semibold text-[var(--text-primary)]">
              {totalDispatched}/{counts.approved}
            </span>
          </div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">{user?.email}</div>
        </div>
      </aside>

      {/* 3. Main Gallery / Obsidian Bento Workspace */}
      <div className="flex flex-1 flex-col bg-[var(--bg-canvas)] min-w-0">
        <header className="flex h-[62px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-7 gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              {workspaceSection === 'inbox'
                ? 'Decision Inbox'
                : workspaceSection === 'todo'
                  ? 'Team To-Do'
                  : workspaceSection === 'projects'
                    ? 'Projects & Timeline Docs'
                    : workspaceSection === 'calendar'
                      ? 'Workspace Calendar'
                      : workspaceSection === 'whiteboard'
                        ? 'Infinite Whiteboard'
                        : 'Relax & Reset'}
            </h1>
            {statusMsg && (
              <span
                className="truncate rounded-full px-3 py-1 text-[11.5px] font-medium"
                style={{
                  backgroundColor:
                    statusMsg.tone === 'ok' ? 'var(--pill-mint-bg)' : 'var(--pill-rose-bg)',
                  color: statusMsg.tone === 'ok' ? 'var(--pill-mint-fg)' : 'var(--pill-rose-fg)',
                }}
              >
                {statusMsg.text}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={toggleTheme}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" /> Light
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" /> Dark
                </>
              )}
            </button>

            {isPrivileged && (
              <>
                <div className="flex h-8 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-0.5 text-[12px]">
                  <Eye className="ml-2 mr-1.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <button
                    onClick={() => setClearanceOverride('Confidential')}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${effectiveClearance === 'Confidential'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    Confidential
                  </button>
                  <button
                    onClick={() => setClearanceOverride('Internal')}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${effectiveClearance === 'Internal'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    Internal View
                  </button>
                </div>

                <button
                  onClick={openNewDecisionModal}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition"
                >
                  <Plus className="h-3.5 w-3.5" /> New Decision
                </button>

                <button
                  onClick={() => {
                    setShowEvalModal(true);
                    handleRunBenchmark();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition"
                >
                  <Award className="h-3.5 w-3.5" /> Benchmark
                </button>
              </>
            )}

            {canManageAccess && (
              <button
                onClick={() => setShowAccessModal(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Access &amp; Firewall</span>
                {pendingApprovalsCount > 0 && (
                  <span
                    style={{ backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }}
                    className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                  >
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>
            )}

            {user?.appRole === 'ADMIN' && (
              <label
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold hover:opacity-90 transition"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>{importing ? 'Importing...' : 'Import .xlsx'}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileImport(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </header>

        {/* Main Bento Body: Decision Inbox OR Unified Workspace Tiles */}
        {workspaceSection === 'todo' ? (
          <TodoBoardView
            effectiveClearance={effectiveClearance}
            userTeam={user?.team}
            onInspectDecision={(decisionId) => {
              setSelectedId(decisionId);
              setFilter('all');
              setWorkspaceSection('inbox');
            }}
            onToast={(text, tone) => setStatusMsg({ text, tone })}
          />
        ) : workspaceSection === 'projects' && user ? (
          <ProjectsDocsView
            effectiveClearance={effectiveClearance}
            user={user}
            onOpenWhiteboard={(boardKey, title, team) => {
              setWhiteboardPreset({ boardKey, title, team });
              setWorkspaceSection('whiteboard');
            }}
            onToast={(text, tone) => setStatusMsg({ text, tone })}
          />
        ) : workspaceSection === 'calendar' ? (
          <CalendarView
            effectiveClearance={effectiveClearance}
            appRole={user?.appRole || 'STAFF'}
            userTeam={user?.team}
            onToast={(text, tone) => setStatusMsg({ text, tone })}
          />
        ) : workspaceSection === 'whiteboard' ? (
          <InfiniteWhiteboardView
            theme={theme}
            effectiveClearance={effectiveClearance}
            initialBoard={whiteboardPreset}
            appRole={user?.appRole || 'STAFF'}
            userTeam={user?.team}
            onToast={(text, tone) => setStatusMsg({ text, tone })}
          />
        ) : workspaceSection === 'relax' ? (
          <RelaxBreakView />
        ) : (
        <div className="flex flex-1 min-h-0">
          {/* Left Bento List Card */}
          <div className="w-[372px] shrink-0 p-5 pr-2.5 flex flex-col min-h-0">
            <div
              style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
              className="flex flex-1 flex-col min-h-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
                <span className="text-[14px] font-semibold tracking-tight">Incoming</span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {filteredDecisions.length} items
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {listLoading ? (
                  <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                    Loading decisions...
                  </div>
                ) : filteredDecisions.length === 0 ? (
                  <div className="p-8 text-center">
                    <Inbox className="h-6 w-6 mx-auto mb-2 text-[var(--text-muted)]" />
                    <p className="text-[13px] font-medium">No matching decisions</p>
                  </div>
                ) : (
                  filteredDecisions.map((d) => {
                    const selected = d.decisionId === activeDecisionId;
                    return (
                      <button
                        key={d.decisionId}
                        onClick={() => setSelectedId(d.decisionId)}
                        className={`w-full text-left px-4 py-3.5 transition-colors ${selected
                          ? 'bg-[var(--bg-card-selected)]'
                          : 'hover:bg-[var(--bg-card-hover)]'
                          }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                              style={
                                d.status === 'Approved'
                                  ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                                  : { backgroundColor: 'var(--pill-neutral-bg)', color: 'var(--pill-neutral-fg)' }
                              }
                            >
                              {d.status}
                            </span>
                            <span
                              className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                              style={
                                d.visibility === 'Confidential'
                                  ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                                  : { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                              }
                            >
                              {d.visibility}
                            </span>
                            {d.isReversal && (
                              <span
                                className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                                style={{ backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }}
                              >
                                Reversal
                              </span>
                            )}
                            {d.reversedByDecisionId && (
                              <span
                                className="rounded-md px-2 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                              >
                                Reversed by {d.reversedByDecisionId}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)]">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)]">
                            <DecisionTypeIcon type={d.decisionType} className="h-3.5 w-3.5" />
                          </span>
                          <span className="truncate">
                            {d.decisionId} · {d.decisionType}
                          </span>
                        </div>

                        <div className="mt-2 flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1.5 font-mono">
                            <Clock className="h-3 w-3" />
                            {d.programId} · {d.rootWorkId}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3" /> {d.notifiedStakeholdersCount}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Bento Detail Canvas */}
          <div className="flex-1 overflow-y-auto p-5 pl-2.5">
            <div className="mx-auto max-w-4xl space-y-4">
              {detailLoading ? (
                <div className="h-44 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] animate-pulse" />
              ) : !analysis ? (
                <div className="flex h-[65vh] flex-col items-center justify-center text-center">
                  <Inbox className="h-7 w-7 text-[var(--text-muted)] mb-2" />
                  <p className="text-[14px] font-medium text-[var(--text-secondary)]">
                    Select a decision to inspect downstream responsibilities
                  </p>
                </div>
              ) : (
                <div key={analysis.decisionId} className="space-y-4 animate-fade-in">
                  {/* 1. Decision Overview Bento Card */}
                  <section
                    style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-primary)]">
                          <DecisionTypeIcon type={analysis.decisionType} className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 text-[11.5px] font-mono text-[var(--text-muted)]">
                            <span>{analysis.decisionId}</span>
                            <span>·</span>
                            <span>
                              {analysis.programId} / {analysis.rootWorkId}
                            </span>
                          </div>
                          <h2 className="text-[19px] font-semibold tracking-[-0.02em] mt-0.5">
                            {analysis.decisionType}
                          </h2>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                          style={
                            analysis.status === 'Approved'
                              ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                              : { backgroundColor: 'var(--pill-neutral-bg)', color: 'var(--pill-neutral-fg)' }
                          }
                        >
                          {analysis.status}
                        </span>
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
                          style={
                            analysis.visibility === 'Confidential'
                              ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                              : { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                          }
                        >
                          {analysis.visibility === 'Confidential' ? (
                            <Lock className="h-3 w-3" />
                          ) : (
                            <ShieldCheck className="h-3 w-3" />
                          )}
                          {analysis.visibility}
                        </span>

                        {isPrivileged && (
                          <>
                            <button
                              onClick={openEditDecisionModal}
                              title="Edit decision"
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            {confirmDeleteId === analysis.decisionId ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => handleDeleteDecision(analysis.decisionId)}
                                  style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                                  className="h-7 rounded-lg px-2.5 text-[11px] font-semibold"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-7 rounded-lg border border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-muted)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteId(analysis.decisionId)}
                                title="Delete decision"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">
                      {analysis.displayText}
                    </p>

                    {!analysis.triggersActions && (
                      <div
                        className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                        style={{ backgroundColor: 'var(--pill-neutral-bg)', color: 'var(--text-secondary)' }}
                      >
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>Rule R1:</strong> Draft decision — downstream ripple is previewed below with 0 notifications triggered.
                        </span>
                      </div>
                    )}
                    {analysis.redactedForViewer && (
                      <div
                        className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                        style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                      >
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>Rule R4 (Minimized Disclosure):</strong> Confidential details redacted for Internal View — safe operational context shown.
                        </span>
                      </div>
                    )}
                    {analysis.isReversal && (
                      <div
                        className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                        style={{ backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }}
                      >
                        <RotateCcw className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>Rule R5 (Decision Reversal):</strong> Withdraws prior instructions from{' '}
                          <code className="font-mono font-semibold">{analysis.reversesId}</code> across identical affected scope.
                        </span>
                      </div>
                    )}
                    {analysis.reversedByDecisionId && (
                      <div
                        className="flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
                        style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                      >
                        <RotateCcw className="h-4 w-4 shrink-0" />
                        <span>
                          <strong>Withdrawn by Reversal:</strong> This decision was later reversed by{' '}
                          <button
                            onClick={() => setSelectedId(analysis.reversedByDecisionId)}
                            className="font-mono font-semibold underline"
                          >
                            {analysis.reversedByDecisionId}
                          </button>
                          .
                        </span>
                      </div>
                    )}

                    {/* Clean Bento Stat Strip including Indirect Impact & Unrelated Shielded */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                      {[
                        {
                          label: 'Direct (Root/L1)',
                          value: (analysis.directWorkIds?.length || 0) + (analysis.directDependentIds?.length || 0),
                          icon: GitBranch,
                        },
                        {
                          label: 'Indirect (L2+)',
                          value: analysis.indirectWorkIds?.length || 0,
                          icon: Layers,
                        },
                        {
                          label: 'Owners Notified',
                          value: analysis.notifiedStakeholdersCount,
                          icon: Users,
                        },
                        {
                          label: 'Unrelated Spared',
                          value: analysis.unrelatedEmployeesCount ?? 0,
                          icon: ShieldCheck,
                        },
                        {
                          label: 'Teams Touched',
                          value: affectedTeams.length,
                          icon: Building2,
                        },
                      ].map((m) => {
                        const Icon = m.icon;
                        return (
                          <div
                            key={m.label}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3 flex items-center gap-2.5"
                          >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)]">
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <div className="text-[10.5px] text-[var(--text-muted)]">{m.label}</div>
                              <div className="text-[16px] font-semibold leading-tight">{m.value}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {affectedTeams.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11.5px] text-[var(--text-muted)] mr-1">
                          Impacted teams:
                        </span>
                        {affectedTeams.map((team) => (
                          <span
                            key={team}
                            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                          >
                            <TeamIcon team={team} className="h-3 w-3" />
                            {team}
                          </span>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 2. Downstream Ripple Cascade (Explicit Direct vs Indirect) */}
                  <section
                    style={{ boxShadow: 'var(--card-shadow)' }}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => setImpactExpanded((v) => !v)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <div className="flex items-center gap-2 text-[14px] font-semibold tracking-tight">
                        {impactExpanded ? (
                          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                        )}
                        <GitBranch className="h-4 w-4 text-[var(--text-secondary)]" />
                        <span>Direct & Indirect Impact Discovery (R2 & R3)</span>
                      </div>
                      <span className="text-[11.5px] text-[var(--text-muted)]">
                        {impactExpanded ? 'Click a work tile to highlight its owner' : `${analysis.affectedWorkCount} work items`}
                      </span>
                    </button>

                    {impactExpanded && (
                    <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 animate-fade-in">
                      {rippleWaves.map(([depth, items], waveIdx) => (
                        <div key={depth} className="flex items-center gap-2.5 shrink-0">
                          <div className="w-[224px] space-y-2">
                            <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-[var(--text-muted)]">
                              <span>
                                {depth === 0
                                  ? 'Direct Root (W0)'
                                  : depth === 1
                                    ? 'Direct Impact (W1)'
                                    : `Indirect Impact (W${depth})`}
                              </span>
                              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-1.5 py-0.5 font-mono text-[10px]">
                                {items.length}
                              </kbd>
                            </div>

                            {items.map((w: any) => {
                              const isOpen = w.status === 'Open';
                              const isSelectedOwner = highlightedOwner === w.ownerId;
                              return (
                                <button
                                  key={w.workId}
                                  onClick={() =>
                                    setHighlightedOwner(isSelectedOwner ? null : w.ownerId)
                                  }
                                  className={`w-full text-left rounded-xl border p-3 flex items-start gap-2.5 transition ${isSelectedOwner
                                    ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)] shadow-sm'
                                    : isOpen
                                      ? 'border-[var(--border-subtle)] bg-[var(--bg-subcard)] hover:border-[var(--border-strong)]'
                                      : 'border-dashed border-[var(--border-subtle)] bg-[var(--bg-subcard)] opacity-65 hover:opacity-100'
                                    }`}
                                >
                                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)] mt-0.5">
                                    <TeamIcon team={w.team} className="h-3.5 w-3.5" />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between text-[11px]">
                                      <span className="font-mono font-semibold">{w.workId}</span>
                                      <span
                                        className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                                        style={
                                          isOpen
                                            ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                                            : { backgroundColor: 'var(--pill-neutral-bg)', color: 'var(--pill-neutral-fg)' }
                                        }
                                      >
                                        {isOpen ? 'Open' : 'Closed'}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 text-[12.5px] font-medium truncate">
                                      {w.deliverable}
                                    </div>
                                    <div className="mt-1 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                                      <span>
                                        {w.team} · <strong className="text-[var(--text-secondary)]">{w.ownerId}</strong>
                                      </span>
                                      {w.viaWorkId && <span className="font-mono">← {w.viaWorkId}</span>}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {waveIdx < rippleWaves.length - 1 && (
                            <ArrowRight className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                    )}
                  </section>

                  {/* 3. Accountable Stakeholders + Feedback-Driven Coordination */}
                  <section
                    style={{ boxShadow: 'var(--card-shadow)' }}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
                  >
                    <div className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 ${stakeholdersExpanded ? 'border-b border-[var(--border-subtle)]' : ''}`}>
                      <button
                        type="button"
                        onClick={() => setStakeholdersExpanded((v) => !v)}
                        className="flex items-center gap-2.5 text-left"
                      >
                        {stakeholdersExpanded ? (
                          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                        )}
                        <Users className="h-4 w-4 text-[var(--text-secondary)]" />
                        <span className="text-[14px] font-semibold tracking-tight">
                          Targeted Stakeholders & Coordination ({analysis.notifiedStakeholdersCount})
                        </span>
                        {dispatches.length > 0 && (
                          <span
                            className="rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                            style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                          >
                            {ackedCount}/{dispatches.length} ack
                          </span>
                        )}
                      </button>

                      {isPrivileged && analysis.triggersActions && (
                        <div className="flex flex-wrap items-center gap-2">
                          {dispatches.length > 0 && (
                            <button
                              onClick={handleUndispatch}
                              disabled={dispatching}
                              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subcard)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition disabled:opacity-50"
                            >
                              <BellOff className="h-3.5 w-3.5" />
                              Undispatch
                            </button>
                          )}
                          <button
                            onClick={handleDispatch}
                            disabled={dispatching}
                            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold hover:opacity-90 transition disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {dispatching
                              ? 'Working...'
                              : dispatches.length > 0
                                ? 'Re-Dispatch Notifications'
                                : 'Dispatch Notifications'}
                          </button>
                        </div>
                      )}
                    </div>

                    {stakeholdersExpanded && (analysis.notifiedStakeholders.length === 0 ? (
                      <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
                        {analysis.triggersActions
                          ? 'No open downstream work items require stakeholder notification.'
                          : 'Draft decisions do not trigger stakeholder notifications (Rule R1).'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 animate-fade-in">
                        {analysis.notifiedStakeholders.map((s: any) => {
                          const dispatched = dispatchByRecipient.get(s.employeeId);
                          const isHighlighted = highlightedOwner === s.employeeId;
                          const dStatus = dispatched?.status || 'NOT_SENT';
                          return (
                            <div
                              key={s.employeeId}
                              className={`rounded-xl border p-4 space-y-3 transition ${isHighlighted
                                ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)] shadow-sm'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-subcard)]'
                                }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] text-[var(--text-secondary)]">
                                    <TeamIcon team={s.team} className="h-4 w-4" />
                                  </span>
                                  <div>
                                    <div className="text-[13px] font-semibold">
                                      {s.employeeId} · {s.team} ({s.role})
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {s.managerId ? `Mgr: ${s.managerId}` : 'Lead'} · {s.clearance}
                                    </div>
                                  </div>
                                </div>

                                <span
                                  className="rounded-md px-2 py-0.5 font-mono text-[9.5px] font-semibold"
                                  style={
                                    dStatus === 'WITHDRAWN'
                                      ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                                      : dStatus === 'ACKNOWLEDGED'
                                        ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                                        : { backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }
                                  }
                                >
                                  {dStatus === 'NOT_SENT' ? s.actionType : dStatus}
                                </span>
                              </div>

                              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-[12px] leading-[1.5] text-[var(--text-secondary)]">
                                {s.safeMessage}
                              </div>

                              <div className="flex flex-wrap gap-1">
                                {s.workItems.map((wi: any) => (
                                  <span
                                    key={wi.workId}
                                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                                  >
                                    {wi.workId} · {wi.deliverable}
                                  </span>
                                ))}
                              </div>

                              {dispatched && dStatus !== 'WITHDRAWN' && (
                                <div className="pt-1 space-y-2 border-t border-[var(--border-subtle)]">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      onClick={() =>
                                        updateDispatchStatus(
                                          dispatched.id,
                                          dispatched.acknowledged ? 'PENDING' : 'ACKNOWLEDGED'
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10.5px] font-semibold transition"
                                      style={
                                        dispatched.acknowledged
                                          ? {
                                            backgroundColor: 'var(--pill-mint-bg)',
                                            color: 'var(--pill-mint-fg)',
                                            borderColor: 'transparent',
                                          }
                                          : {
                                            backgroundColor: 'var(--bg-card)',
                                            color: 'var(--text-primary)',
                                            borderColor: 'var(--border-strong)',
                                          }
                                      }
                                    >
                                      {dispatched.acknowledged ? (
                                        <>
                                          <CheckCircle2 className="h-3 w-3" /> Acked
                                        </>
                                      ) : (
                                        <>
                                          <Check className="h-3 w-3" /> Acknowledge
                                        </>
                                      )}
                                    </button>
                                    <button
                                      onClick={() => updateDispatchStatus(dispatched.id, 'BLOCKED')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    >
                                      Flag Conflict
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={feedbackDrafts[dispatched.id] ?? dispatched.feedbackNote ?? ''}
                                      onChange={(e) =>
                                        setFeedbackDrafts((prev) => ({
                                          ...prev,
                                          [dispatched.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Add coordination feedback..."
                                      className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                                    />
                                    <button
                                      onClick={() =>
                                        updateDispatchStatus(
                                          dispatched.id,
                                          dispatched.status === 'BLOCKED' ? 'BLOCKED' : 'ACKNOWLEDGED',
                                          feedbackDrafts[dispatched.id] ?? ''
                                        )
                                      }
                                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-primary)]"
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </section>

                  {/* 4. Governance & Coordinated Action Log */}
                  <section
                    style={{ boxShadow: 'var(--card-shadow)' }}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
                      <div className="flex items-center gap-2 text-[13px] font-semibold">
                        <Activity className="h-4 w-4 text-[var(--text-secondary)]" />
                        <span>Action & Governance Log ({actionLogs.length})</span>
                      </div>
                    </div>
                    {actionLogs.length === 0 ? (
                      <div className="p-5 text-center text-[12px] text-[var(--text-muted)]">
                        No dispatch or acknowledgement events logged yet for {analysis.decisionId}.
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {actionLogs.map((log: any) => (
                          <div key={log.id} className="flex items-center justify-between px-5 py-2.5 text-[12px]">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="rounded px-2 py-0.5 font-mono text-[10px] font-semibold"
                                style={
                                  log.eventType === 'WITHDRAWN'
                                    ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                                    : log.eventType === 'ACKNOWLEDGED'
                                      ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                                      : { backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }
                                }
                              >
                                {log.eventType}
                              </span>
                              <span className="font-medium text-[var(--text-primary)]">{log.actor}</span>
                              <span className="text-[var(--text-secondary)]">{log.detail}</span>
                            </div>
                            <span className="font-mono text-[10.5px] text-[var(--text-muted)] shrink-0 ml-2">
                              {new Date(log.createdAt).toLocaleTimeString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Modal: New / Edit Decision */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateOrEditDecision}
            className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-semibold">
                {editingDecisionId ? `Edit Decision ${editingDecisionId}` : 'Introduce New Business Decision'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewModal(false);
                  setEditingDecisionId(null);
                  setDecisionModalError(null);
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {decisionModalError && (
              <div
                className="rounded-lg px-3 py-2 text-[12px]"
                style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
              >
                {decisionModalError}
              </div>
            )}
            <div className="grid grid-cols-3 gap-3 text-[12px]">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Decision ID</label>
                <input
                  required
                  disabled={Boolean(editingDecisionId)}
                  value={newDec.decisionId}
                  onChange={(e) => setNewDec({ ...newDec, decisionId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Program ID</label>
                <input
                  required
                  value={newDec.programId}
                  onChange={(e) => setNewDec({ ...newDec, programId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Root Work ID</label>
                <input
                  required
                  value={newDec.rootWorkId}
                  onChange={(e) => setNewDec({ ...newDec, rootWorkId: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-[12px]">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Type</label>
                <select
                  value={newDec.decisionType}
                  onChange={(e) => setNewDec({ ...newDec, decisionType: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                >
                  <option>Budget revision</option>
                  <option>Reschedule</option>
                  <option>Scope change</option>
                  <option>Suspend</option>
                  <option>Cancel</option>
                  <option>Reverse</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Status</label>
                <select
                  value={newDec.status}
                  onChange={(e) => setNewDec({ ...newDec, status: e.target.value as any })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                >
                  <option value="Approved">Approved</option>
                  <option value="Draft">Draft</option>
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Visibility</label>
                <select
                  value={newDec.visibility}
                  onChange={(e) => setNewDec({ ...newDec, visibility: e.target.value as any })}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                >
                  <option value="Internal">Internal</option>
                  <option value="Confidential">Confidential</option>
                </select>
              </div>
            </div>

            {newDec.decisionType === 'Reverse' && (
              <div className="text-[12px]">
                <label className="block text-[var(--text-muted)] mb-1">Reverses Decision ID</label>
                <input
                  value={newDec.reversesId}
                  onChange={(e) => setNewDec({ ...newDec, reversesId: e.target.value })}
                  placeholder="e.g. B008"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 font-mono"
                />
              </div>
            )}

            <div className="text-[12px]">
              <label className="block text-[var(--text-muted)] mb-1">Decision Details</label>
              <textarea
                required
                rows={3}
                value={newDec.decisionText}
                onChange={(e) => setNewDec({ ...newDec, decisionText: e.target.value })}
                placeholder="Describe the business decision..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-2"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowNewModal(false);
                  setEditingDecisionId(null);
                }}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-[12px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDecision}
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="rounded-xl px-4 py-1.5 text-[12px] font-semibold disabled:opacity-50"
              >
                {savingDecision ? 'Saving...' : editingDecisionId ? 'Save Changes' : 'Submit Decision'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: PS02 10-Mark Benchmark & Jury Unseen Test */}
      {showEvalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 space-y-4 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4" />
                <h3 className="text-[16px] font-semibold">PS02 10-Mark Benchmark & Jury Test</h3>
              </div>
              <button onClick={() => setShowEvalModal(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="text-[var(--text-secondary)]">
                Evaluates sequential decisions on Stakeholder Accuracy (3), Indirect Discovery (2), Communication (2), Reversal/Draft (2), Confidentiality (1).
              </span>
              <label
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                {evaluating ? 'Scoring...' : 'Upload Jury .xlsx'}
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleRunBenchmark(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {evalReport && (
              <div className="space-y-3 overflow-y-auto pr-1">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Decisions Tested</div>
                    <div className="text-[18px] font-semibold">{evalReport.totalDecisionsEvaluated}</div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">Average Benchmark</div>
                    <div className="text-[18px] font-semibold">{evalReport.averageMarksOutOf10} / 10</div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3">
                    <div className="text-[11px] text-[var(--text-muted)]">R4 Confidentiality</div>
                    <div className="text-[18px] font-semibold" style={{ color: 'var(--pill-mint-fg)' }}>
                      {evalReport.zeroLeakVerified ? 'ZERO LEAKS' : 'LEAK FOUND'}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-[11.5px]">
                  {(evalReport.cases || []).slice(0, 20).map((c: any) => (
                    <div key={c.decisionId} className="flex items-center justify-between px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold">{c.decisionId}</span>
                        <span className="text-[var(--text-muted)]">
                          {c.status} · {c.visibility}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono">
                        <span>{c.affectedWorkIds.length} work</span>
                        <span>{c.notifiedRecipientIds.length} owners</span>
                        <span style={{ color: 'var(--pill-mint-fg)' }}>{c.marksOutOf10}/10</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {user && canManageAccess && (
        <GovernanceModal
          open={showAccessModal}
          onClose={() => setShowAccessModal(false)}
          user={user}
          onSessionChanged={() => {
            setShowAccessModal(false);
            logout();
          }}
          onToast={(text, tone) => setStatusMsg({ text, tone })}
        />
      )}

      {user && showAccountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <h3 className="text-[15px] font-semibold">Account &amp; Credential Recovery</h3>
              </div>
              <button
                onClick={() => setShowAccountModal(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subcard)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3.5 text-[12px] space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">{user.name}</div>
              <div className="text-[var(--text-muted)]">{user.email}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Organization: <strong>{user.organizationName || 'Workspace'}</strong> · Team:{' '}
                <strong>{user.team || (user.appRole === 'ADMIN' ? 'All Organization Teams' : '—')}</strong> · Role:{' '}
                <span className="font-mono">{user.appRole}</span>
              </div>
            </div>

            <div className="space-y-2 text-[12px]">
              <p className="text-[var(--text-secondary)]">
                Generate a personal <strong>Backup Recovery Code</strong> so you can reset your password anytime without waiting for email delivery.
              </p>

              {regeneratedCode ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
                  <div className="text-[11px] text-emerald-300 font-medium">
                    Save this backup recovery code now (shown once):
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-black/30 px-3 py-2 font-mono text-[13px] text-white">
                    <span>{regeneratedCode}</span>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(regeneratedCode);
                        setStatusMsg({ text: 'Backup recovery code copied', tone: 'ok' });
                      }}
                      className="text-[11px] font-sans text-indigo-300 hover:underline"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  disabled={regenBusy}
                  onClick={async () => {
                    setRegenBusy(true);
                    try {
                      const res = await apiFetch<{ recoveryCode: string }>('/api/auth/recovery-code/regenerate', {
                        method: 'POST',
                      });
                      setRegeneratedCode(res.recoveryCode);
                    } catch (err: any) {
                      setStatusMsg({ text: err.message || 'Could not generate recovery code', tone: 'err' });
                    } finally {
                      setRegenBusy(false);
                    }
                  }}
                  style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                  className="w-full rounded-xl py-2 text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {regenBusy ? 'Generating...' : 'Generate New Backup Recovery Code'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
