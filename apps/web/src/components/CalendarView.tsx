import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { apiFetch, apiUrl } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

interface CalendarViewProps {
  effectiveClearance: 'Internal' | 'Confidential';
  appRole: string;
  userTeam?: string | null;
  onToast: (text: string, tone: 'ok' | 'err') => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toLocalDateKey(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function CalendarView({
  effectiveClearance,
  appRole,
  userTeam,
  onToast,
}: CalendarViewProps) {
  const qc = useQueryClient();
  const token = useAppStore((s) => s.token);
  const isPrivileged = appRole === 'ADMIN' || appRole === 'MANAGER';

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const [cursorYear, setCursorYear] = useState(now.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState(todayKey);
  const [syncing, setSyncing] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSetupHelp, setShowSetupHelp] = useState(false);

  // Add event form
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDate, setEvtDate] = useState(todayKey);
  const [evtStart, setEvtStart] = useState('10:00');
  const [evtEnd, setEvtEnd] = useState('11:00');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtVis, setEvtVis] = useState<'Internal' | 'Confidential'>('Internal');

  const { data, isLoading } = useQuery({
    queryKey: ['calendar-events', effectiveClearance],
    queryFn: () =>
      apiFetch<any>(`/api/calendar/events?clearance=${effectiveClearance}`),
  });

  const events: any[] = data?.events || [];
  const oauthConfigured: boolean = Boolean(data?.oauthConfigured);
  const connected: boolean = Boolean(data?.connected);
  const connection = data?.connection;

  // Build month grid cells
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(cursorYear, cursorMonth, 1);
    const startOffset = firstOfMonth.getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const cells: Array<{ dateKey: string; dayNum: number; inMonth: boolean }> = [];

    for (let i = 0; i < startOffset; i++) {
      const d = new Date(cursorYear, cursorMonth, 1 - (startOffset - i));
      cells.push({
        dateKey: toLocalDateKey(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(cursorYear, cursorMonth, d);
      cells.push({
        dateKey: toLocalDateKey(dt),
        dayNum: d,
        inMonth: true,
      });
    }
    while (cells.length % 7 !== 0) {
      const last = cells[cells.length - 1];
      const d = new Date(`${last.dateKey}T12:00:00`);
      d.setDate(d.getDate() + 1);
      cells.push({
        dateKey: toLocalDateKey(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const ev of events) {
      const dayKey = toLocalDateKey(new Date(ev.startAt));
      const list = map.get(dayKey) ?? [];
      list.push(ev);
      map.set(dayKey, list);
    }
    return map;
  }, [events]);

  const selectedDayEvents = eventsByDay.get(selectedDay) ?? [];

  async function refreshCalendar() {
    await qc.invalidateQueries({ queryKey: ['calendar-events'] });
  }

  async function handleConnectGoogle() {
    if (!oauthConfigured) {
      setShowSetupHelp(true);
      return;
    }
    try {
      const res = await apiFetch<{ url: string }>('/api/calendar/google/auth-url');
      window.location.href = res.url;
    } catch (err: any) {
      onToast(err.message || 'Could not start Google OAuth', 'err');
    }
  }

  async function handleDisconnectGoogle() {
    try {
      await apiFetch('/api/calendar/google/disconnect', { method: 'DELETE' });
      onToast('Disconnected Google Calendar', 'ok');
      await refreshCalendar();
    } catch (err: any) {
      onToast(err.message || 'Could not disconnect', 'err');
    }
  }

  async function handleSyncNow() {
    setSyncing(true);
    try {
      const res = await apiFetch<any>('/api/calendar/sync', { method: 'POST' });
      onToast(
        res.connected
          ? `Synced two-way with Google Calendar (Pushed ${res.pushedCount}, Pulled ${res.pulledCount}, Workspace items +${res.importedFromWorkspace})`
          : `Synced ${res.importedFromWorkspace} Decision/Milestone items into Workspace Calendar`,
        'ok'
      );
      await refreshCalendar();
    } catch (err: any) {
      onToast(err.message || 'Sync failed', 'err');
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    try {
      const startIso = new Date(`${evtDate}T${evtStart}:00`).toISOString();
      const endIso = new Date(`${evtDate}T${evtEnd}:00`).toISOString();
      const res = await apiFetch<{ event: any; pushedToGoogle: boolean }>('/api/calendar/events', {
        method: 'POST',
        body: JSON.stringify({
          title: evtTitle,
          description: evtDesc,
          startAt: startIso,
          endAt: endIso,
          team: userTeam || 'General',
          visibility: isPrivileged ? evtVis : 'Internal',
        }),
      });
      setShowAddModal(false);
      setEvtTitle('');
      setEvtDesc('');
      setSelectedDay(evtDate);
      onToast(
        res.pushedToGoogle
          ? `Added "${res.event.title}" & synced to Google Calendar`
          : `Added "${res.event.title}" to Workspace Calendar`,
        'ok'
      );
      await refreshCalendar();
    } catch (err: any) {
      onToast(err.message || 'Could not create calendar event', 'err');
    }
  }

  async function handleDeleteEvent(id: string) {
    try {
      await apiFetch(`/api/calendar/events/${id}`, { method: 'DELETE' });
      onToast('Deleted calendar event', 'ok');
      await refreshCalendar();
    } catch (err: any) {
      onToast(err.message || 'Could not delete event', 'err');
    }
  }

  async function handleDownloadIcs() {
    try {
      const res = await fetch(apiUrl(`/api/calendar/feed.ics?clearance=${effectiveClearance}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Could not export .ics');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'onestop-workspace.ics';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      onToast(err.message || 'Export failed', 'err');
    }
  }

  function shiftMonth(delta: number) {
    const dt = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(dt.getFullYear());
    setCursorMonth(dt.getMonth());
  }

  const monthLabel = new Date(cursorYear, cursorMonth, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex flex-1 flex-col min-h-0 p-5 gap-4 overflow-y-auto">
      {/* Top Sync & Controls Bento Bar */}
      <section
        style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)]">
            <CalendarIcon className="h-5 w-5" />
          </span>
          <div>
            <div className="text-[16px] font-semibold tracking-tight flex items-center gap-2">
              <span>Workspace &amp; Google Calendar</span>
              <span
                className="rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                style={
                  connected
                    ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                    : { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                }
              >
                {connected
                  ? `Connected${connection?.googleEmail ? `: ${connection.googleEmail}` : ''}`
                  : oauthConfigured
                    ? 'Ready to Connect Google'
                    : 'Local + .ics Mode (OAuth ready)'}
              </span>
            </div>
            <p className="text-[12px] text-[var(--text-muted)]">
              Two-way sync honors Rules R1 (drafts excluded), R4 (Confidential descriptions redacted on Google export), and R5 (reversals cancel events).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {connected ? (
            <button
              onClick={handleDisconnectGoogle}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Unplug className="h-3.5 w-3.5" /> Disconnect
            </button>
          ) : (
            <button
              onClick={handleConnectGoogle}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subcard)] px-3 font-medium hover:bg-[var(--bg-card-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Connect Google Calendar
            </button>
          )}

          <button
            onClick={handleDownloadIcs}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3.5 w-3.5" /> Export .ics
          </button>

          <button
            disabled={syncing}
            onClick={handleSyncNow}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 font-medium hover:bg-[var(--bg-card-hover)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing...' : 'Sync Two-Way'}
          </button>

          <button
            onClick={() => {
              setEvtDate(selectedDay);
              setShowAddModal(true);
            }}
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3.5 font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Add Event
          </button>
        </div>
      </section>

      {showSetupHelp && !oauthConfigured && (
        <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-4 text-[12px] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Enable Live Google Calendar Two-Way Sync</span>
            <button onClick={() => setShowSetupHelp(false)}>
              <X className="h-4 w-4 text-[var(--text-muted)]" />
            </button>
          </div>
          <p className="text-[var(--text-secondary)]">
            1. Enable <strong>Google Calendar API</strong> in Google Cloud Console and create an OAuth 2.0 Web Client with redirect URI{' '}
            <code className="rounded bg-[var(--bg-subcard)] px-1.5 py-0.5 font-mono">
              {typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000'}/api/calendar/google/callback
            </code>.
          </p>
          <p className="text-[var(--text-secondary)]">
            2. Add <code className="rounded bg-[var(--bg-subcard)] px-1.5 py-0.5 font-mono">GOOGLE_CLIENT_ID</code> and{' '}
            <code className="rounded bg-[var(--bg-subcard)] px-1.5 py-0.5 font-mono">GOOGLE_CLIENT_SECRET</code> to{' '}
            <code className="rounded bg-[var(--bg-subcard)] px-1.5 py-0.5 font-mono">apps/api/.env</code> and restart the API — then click <strong>Connect Google Calendar</strong> again. Meanwhile, local events &amp; <strong>Export .ics</strong> work immediately.
          </p>
        </div>
      )}

      {/* Main Grid: Month Calendar + Selected Day Agenda */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1 min-h-0">
        {/* Month View */}
        <section
          style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
          className="lg:col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 flex flex-col"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[16px] font-semibold tracking-tight">{monthLabel}</h3>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => shiftMonth(-1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  const t = new Date();
                  setCursorYear(t.getFullYear());
                  setCursorMonth(t.getMonth());
                  setSelectedDay(t.toISOString().slice(0, 10));
                }}
                className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 text-[11.5px] font-medium"
              >
                Today
              </button>
              <button
                onClick={() => shiftMonth(1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[var(--text-muted)] mb-2">
            {WEEKDAYS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 flex-1">
            {calendarDays.map((cell) => {
              const dayEvents = eventsByDay.get(cell.dateKey) ?? [];
              const isSelected = cell.dateKey === selectedDay;
              return (
                <button
                  key={cell.dateKey}
                  onClick={() => setSelectedDay(cell.dateKey)}
                  className={`min-h-[82px] rounded-xl border p-2 text-left flex flex-col justify-between transition ${
                    isSelected
                      ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-subcard)] hover:bg-[var(--bg-card-hover)]'
                  } ${!cell.inMonth ? 'opacity-45' : ''}`}
                >
                  <span className="font-mono text-[11px] font-semibold">{cell.dayNum}</span>
                  <div className="space-y-1 w-full overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        className={`truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          ev.status === 'CANCELLED' ? 'line-through' : ''
                        }`}
                        style={
                          ev.status === 'CANCELLED'
                            ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                            : ev.sourceType === 'PROJECT_MILESTONE'
                              ? { backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }
                              : ev.sourceType === 'DISPATCH_TODO'
                                ? { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                                : { backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }
                        }
                      >
                        {ev.title}
                      </div>
                    ))}
                    {dayEvents.length > 2 && (
                      <div className="text-[9.5px] font-mono text-[var(--text-muted)]">
                        +{dayEvents.length - 2} more
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right Selected Day Agenda */}
        <section
          style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 flex flex-col space-y-3"
        >
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-[14px] font-semibold">Agenda · {selectedDay}</h4>
              <p className="text-[11px] text-[var(--text-muted)]">
                {selectedDayEvents.length} scheduled item{selectedDayEvents.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">Loading...</div>
          ) : selectedDayEvents.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-6 text-center text-[12px] text-[var(--text-muted)]">
              Nothing scheduled on this date. Click <strong>Add Event</strong> or <strong>Sync Two-Way</strong> to pull milestones, dispatched actions, and Google Calendar events.
            </div>
          ) : (
            <div className="space-y-2.5 overflow-y-auto">
              {selectedDayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3.5 space-y-2 text-[12px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className={`font-semibold ${ev.status === 'CANCELLED' ? 'line-through' : ''}`}>
                        {ev.title}
                      </div>
                      <div className="font-mono text-[10.5px] text-[var(--text-muted)] mt-0.5">
                        {new Date(ev.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                        {new Date(ev.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {ev.sourceType}
                      </div>
                    </div>

                    <button
                      onClick={() => handleDeleteEvent(ev.id)}
                      title="Delete event"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {ev.description && (
                    <p className="text-[11.5px] text-[var(--text-secondary)] leading-[1.5]">
                      {ev.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5">
                      {ev.syncState}
                    </span>
                    {ev.visibility === 'Confidential' && (
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold"
                        style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                      >
                        <Lock className="h-2.5 w-2.5" /> Confidential (R4 Safe Export)
                      </span>
                    )}
                    {ev.status === 'CANCELLED' && (
                      <span
                        className="rounded px-1.5 py-0.5 font-semibold"
                        style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                      >
                        CANCELLED / WITHDRAWN
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Add Event Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateEvent}
            className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 space-y-4 shadow-2xl text-[12px]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold">Add Workspace Calendar Event</h3>
              <button type="button" onClick={() => setShowAddModal(false)}>
                <X className="h-4 w-4 text-[var(--text-muted)]" />
              </button>
            </div>

            <div>
              <label className="block text-[var(--text-muted)] mb-1">Event Title</label>
              <input
                required
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                placeholder="e.g. Q4 Engineering Sync"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={evtDate}
                  onChange={(e) => setEvtDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Start</label>
                <input
                  type="time"
                  required
                  value={evtStart}
                  onChange={(e) => setEvtStart(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">End</label>
                <input
                  type="time"
                  required
                  value={evtEnd}
                  onChange={(e) => setEvtEnd(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block text-[var(--text-muted)] mb-1">Notes</label>
              <textarea
                rows={2}
                value={evtDesc}
                onChange={(e) => setEvtDesc(e.target.value)}
                placeholder="Synced to Google Calendar when connected (Confidential events export R4-safe summary)."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-2"
              />
            </div>

            {isPrivileged && (
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Visibility</label>
                <select
                  value={evtVis}
                  onChange={(e) => setEvtVis(e.target.value as any)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                >
                  <option value="Internal">Internal</option>
                  <option value="Confidential">Confidential (R4 Redacted on External Sync)</option>
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="rounded-xl px-4 py-1.5 font-semibold"
              >
                Save &amp; Sync
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
