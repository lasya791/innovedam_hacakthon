import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Excalidraw } from '@excalidraw/excalidraw';
import { Bell, Calendar, CheckSquare, MessageSquare, Send, Sparkles, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

export function TasksModuleView() {
  const qc = useQueryClient();
  const { user, selectedProjectId } = useAppStore();
  const [newTitle, setNewTitle] = useState('');
  const [ownerId, setOwnerId] = useState('U006');
  const [notifyUserId, setNotifyUserId] = useState('');
  const isManagerOrAdmin = user?.appRole === 'ADMIN' || user?.appRole === 'MANAGER';

  const { data: tasksData } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => apiFetch('/api/workspace/tasks'),
  });
  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch('/api/workspace/notifications'),
  });
  const { data: usersData } = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch('/api/auth/users'),
    enabled: isManagerOrAdmin,
  });

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await apiFetch('/api/workspace/tasks', {
      method: 'POST',
      body: JSON.stringify({
        projectId: selectedProjectId,
        ownerId,
        title: newTitle,
        notifyUserId: notifyUserId || undefined,
      }),
    });
    setNewTitle('');
    qc.invalidateQueries({ queryKey: ['tasks'] });
  }

  async function toggleStatus(taskId: string, current: string) {
    const next = current === 'Done' ? 'Open' : current === 'Open' ? 'In progress' : 'Done';
    await apiFetch(`/api/workspace/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    qc.invalidateQueries({ queryKey: ['tasks'] });
  }

  const tasks = tasksData?.tasks || [];
  const notifications = notifData?.notifications || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Employee Task Tile & Hierarchy Nudges</h2>
          <p className="text-xs text-zinc-400">
            Track assigned tasks and receive live Manager/Admin notifications directly in your tile.
          </p>
        </div>
      </div>

      {/* Notifications Banner */}
      {notifications.length > 0 && (
        <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
            <Bell className="h-4 w-4" /> Task Notifications ({notifications.filter((n: any) => !n.read).length} unread)
          </div>
          {notifications.slice(0, 4).map((n: any) => (
            <div key={n.id} className="flex items-center justify-between text-xs text-zinc-200">
              <span>{n.message}</span>
              {!n.read && (
                <button
                  onClick={async () => {
                    await apiFetch(`/api/workspace/notifications/${n.id}/read`, { method: 'PATCH' });
                    qc.invalidateQueries({ queryKey: ['notifications'] });
                  }}
                  className="text-[11px] text-indigo-300 hover:underline"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Admin / Manager Task Assignment & Notification Form */}
      {isManagerOrAdmin && (
        <form onSubmit={createTask} className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4 flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] text-zinc-400 mb-1">Assign New Task ({selectedProjectId})</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Verify HR onboarding policy"
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Owner ID</label>
            <input
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="w-24 rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Notify Employee</label>
            <select
              value={notifyUserId}
              onChange={(e) => setNotifyUserId(e.target.value)}
              className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white"
            >
              <option value="">No notification</option>
              {(usersData?.users || []).map((u: any) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.team || u.appRole})
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" /> Assign & Notify
          </button>
        </form>
      )}

      {/* Tasks List */}
      <div className="rounded-2xl border border-white/10 bg-zinc-900/40 divide-y divide-white/5">
        {tasks.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">No tasks visible for your role yet.</div>
        ) : (
          tasks.map((t: any) => (
            <div key={t.taskId} className="flex items-center justify-between px-4 py-3 text-xs">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => toggleStatus(t.taskId, t.status)}
                  className="text-zinc-400 hover:text-indigo-400"
                  title="Cycle task status"
                >
                  <CheckSquare className="h-4 w-4" />
                </button>
                <div>
                  <div className="font-medium text-white">{t.title}</div>
                  <div className="text-[11px] text-zinc-500">
                    {t.taskId} · {t.projectId} · Owner: {t.ownerId} {t.sourceDoc ? `· Source: ${t.sourceDoc}` : ''}
                  </div>
                </div>
              </div>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] text-zinc-300">
                {t.status}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function MeetingsModuleView() {
  const qc = useQueryClient();
  const { selectedProjectId, user } = useAppStore();
  const [timestamp, setTimestamp] = useState('2026-11-29T10:00');
  const [agenda, setAgenda] = useState('');

  const { data } = useQuery({
    queryKey: ['meetings'],
    queryFn: () => apiFetch('/api/workspace/meetings'),
  });

  async function scheduleMeeting(e: React.FormEvent) {
    e.preventDefault();
    if (!agenda.trim()) return;
    await apiFetch('/api/workspace/meetings', {
      method: 'POST',
      body: JSON.stringify({
        projectId: selectedProjectId,
        timestamp: new Date(timestamp).toISOString(),
        transcriptExcerpt: agenda,
      }),
    });
    setAgenda('');
    qc.invalidateQueries({ queryKey: ['meetings'] });
  }

  const meetings = data?.meetings || [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-white">Meeting Schedules & Decision Syncs</h2>
        <p className="text-xs text-zinc-400">
          Schedule cross-team syncs and inspect dataset meeting transcripts.
        </p>
      </div>

      {user?.appRole !== 'EXTERNAL' && (
        <form onSubmit={scheduleMeeting} className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4 flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] text-zinc-400 mb-1">Meeting Agenda ({selectedProjectId})</label>
            <input
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              placeholder="Cross-team architecture alignment"
              className="w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">Date & Time</label>
            <input
              type="datetime-local"
              value={timestamp}
              onChange={(e) => setTimestamp(e.target.value)}
              className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-400"
          >
            <Calendar className="h-3.5 w-3.5" /> Schedule
          </button>
        </form>
      )}

      <div className="space-y-3">
        {meetings.map((m: any) => (
          <div key={m.meetingId} className="rounded-xl border border-white/10 bg-zinc-900/40 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-cyan-300">
                {m.meetingId} · {m.projectId} · Chair: {m.chairId}
              </span>
              <span className="text-zinc-500 font-mono">{new Date(m.timestamp).toLocaleString()}</span>
            </div>
            <p className="mt-1.5 text-sm text-zinc-200">{m.transcriptExcerpt}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChatModuleView() {
  const qc = useQueryClient();
  const { selectedProjectId } = useAppStore();
  const [body, setBody] = useState('');

  const { data } = useQuery({
    queryKey: ['chat', selectedProjectId],
    queryFn: () => apiFetch(`/api/workspace/chat/${selectedProjectId}`),
  });

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    await apiFetch(`/api/workspace/chat/${selectedProjectId}`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
    setBody('');
    qc.invalidateQueries({ queryKey: ['chat', selectedProjectId] });
  }

  async function promoteToDecision(msgBody: string) {
    await apiFetch('/api/knowledge/promote', {
      method: 'POST',
      body: JSON.stringify({
        projectId: selectedProjectId,
        title: 'Promoted Team Decision',
        body: msgBody,
      }),
    });
    qc.invalidateQueries({ queryKey: ['timeline'] });
    alert('Promoted message to Decision Timeline (isolated LIVE record)!');
  }

  const messages = data?.messages || [];

  return (
    <div className="flex flex-col h-[70vh] rounded-2xl border border-white/10 bg-zinc-900/40 overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <MessageSquare className="h-4 w-4 text-indigo-400" /> Team Channel · {selectedProjectId}
        </div>
        <span className="text-[11px] text-zinc-400">Live chats stay isolated from test dataset</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((m: any) => (
          <div key={m.messageId} className="group rounded-xl border border-white/5 bg-zinc-950/70 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-300">
                {m.authorId} <span className="text-zinc-500 font-normal">({m.channel})</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => promoteToDecision(m.body)}
                  className="opacity-0 group-hover:opacity-100 inline-flex items-center gap-1 rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] text-indigo-300 transition"
                >
                  <Sparkles className="h-2.5 w-2.5" /> Promote to Decision
                </button>
                <span className="text-zinc-500 font-mono">{new Date(m.timestamp).toLocaleString()}</span>
              </div>
            </div>
            <p className="mt-1 text-zinc-200">{m.body}</p>
          </div>
        ))}
      </div>

      <form onSubmit={sendMessage} className="border-t border-white/10 p-3 flex gap-2 bg-zinc-950">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={`Message #${selectedProjectId}...`}
          className="flex-1 rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white focus:outline-none"
        />
        <button
          type="submit"
          className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}

export function WhiteboardModuleView() {
  const { selectedProjectId } = useAppStore();
  const [elements, setElements] = useState<any[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['whiteboard', selectedProjectId],
    queryFn: () => apiFetch(`/api/workspace/whiteboard/${selectedProjectId}`),
  });

  useEffect(() => {
    if (data?.whiteboard?.elements) {
      setElements(data.whiteboard.elements);
    } else {
      setElements([]);
    }
  }, [data, selectedProjectId]);

  async function saveBoard() {
    await apiFetch(`/api/workspace/whiteboard/${selectedProjectId}`, {
      method: 'PUT',
      body: JSON.stringify({ title: `${selectedProjectId} Whiteboard`, elements }),
    });
    setSavedAt(new Date().toLocaleTimeString());
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Team Whiteboard · {selectedProjectId}</h2>
          <p className="text-xs text-zinc-400">Collaborative visual workspace powered by Excalidraw.</p>
        </div>
        <button
          onClick={saveBoard}
          className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
        >
          {savedAt ? `Saved at ${savedAt}` : 'Save Whiteboard'}
        </button>
      </div>
      <div className="h-[68vh] w-full rounded-2xl border border-white/10 overflow-hidden bg-zinc-950">
        <Excalidraw
          theme="dark"
          initialData={{ elements }}
          onChange={(els) => setElements([...els])}
        />
      </div>
    </div>
  );
}
