import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  FileText,
  FolderKanban,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ProjectsDocsViewProps {
  effectiveClearance: 'Internal' | 'Confidential';
  user: {
    id: string;
    name: string;
    appRole: 'ADMIN' | 'MANAGER' | 'TEAM_LEAD' | 'STAFF' | 'EXTERNAL';
    team?: string | null;
  };
  onOpenWhiteboard: (boardKey: string, title: string, team: string) => void;
  onToast: (text: string, tone: 'ok' | 'err') => void;
}

export function ProjectsDocsView({
  effectiveClearance,
  user,
  onOpenWhiteboard,
  onToast,
}: ProjectsDocsViewProps) {
  const qc = useQueryClient();
  const canCreateProject =
    user.appRole === 'ADMIN' || user.appRole === 'MANAGER' || user.appRole === 'TEAM_LEAD';
  const isPrivileged = user.appRole === 'ADMIN' || user.appRole === 'MANAGER';

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showMemberModal, setShowMemberModal] = useState(false);

  // Create Project Form
  const [projName, setProjName] = useState('');
  const [projTeam, setProjTeam] = useState(user.team || 'Engineering');
  const [projDesc, setProjDesc] = useState('');
  const [projVisibility, setProjVisibility] = useState<'Internal' | 'Confidential'>('Internal');
  const [projStart, setProjStart] = useState('');
  const [projTarget, setProjTarget] = useState('');
  const [projDocTitle, setProjDocTitle] = useState('Kickoff & Architecture Plan');
  const [projDocContent, setProjDocContent] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<
    Array<{ employeeId?: string | null; userId?: string | null; name: string; team: string; roleInProject: 'Lead' | 'Contributor' | 'Reviewer' }>
  >([]);

  // New Milestone / Doc Form
  const [msTitle, setMsTitle] = useState('');
  const [msDue, setMsDue] = useState('');
  const [msStatus, setMsStatus] = useState<'Planned' | 'In Progress' | 'Completed' | 'At Risk'>('Planned');
  const [msVis, setMsVis] = useState<'Internal' | 'Confidential'>('Internal');
  const [msDoc, setMsDoc] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['teamspace-projects', effectiveClearance],
    queryFn: () =>
      apiFetch<any>(`/api/teamspace/projects?clearance=${effectiveClearance}`),
  });

  const projects: any[] = data?.projects || [];
  const teams: string[] = data?.roster?.teams || ['Engineering', 'Product', 'Design', 'Marketing'];
  const employees: any[] = data?.roster?.employees || [];
  const activeUsers: any[] = data?.roster?.users || [];

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0] || null,
    [projects, selectedProjectId]
  );

  const memberChoices = useMemo(() => {
    const list: Array<{ key: string; name: string; team: string; employeeId?: string | null; userId?: string | null; label: string }> = [];
    for (const u of activeUsers) {
      list.push({
        key: `user:${u.id}`,
        name: u.name,
        team: u.team || 'General',
        userId: u.id,
        employeeId: u.personId || null,
        label: `${u.name} · ${u.team || 'Workspace'} (${u.appRole})`,
      });
    }
    for (const e of employees) {
      if (!activeUsers.some((u) => u.personId === e.employeeId)) {
        list.push({
          key: `emp:${e.employeeId}`,
          name: `${e.employeeId} (${e.role})`,
          team: e.team,
          employeeId: e.employeeId,
          userId: null,
          label: `${e.employeeId} · ${e.team} (${e.role})`,
        });
      }
    }
    return list;
  }, [activeUsers, employees]);

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ['teamspace-projects'] });
  }

  function toggleMemberChoice(choice: (typeof memberChoices)[number]) {
    setSelectedMembers((prev) => {
      const exists = prev.some((m) => m.name === choice.name);
      if (exists) return prev.filter((m) => m.name !== choice.name);
      return [
        ...prev,
        {
          employeeId: choice.employeeId,
          userId: choice.userId,
          name: choice.name,
          team: choice.team,
          roleInProject: 'Contributor',
        },
      ];
    });
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ project: any }>('/api/teamspace/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: projName,
          team: projTeam,
          description: projDesc,
          visibility: isPrivileged ? projVisibility : 'Internal',
          startDate: projStart || null,
          targetDate: projTarget || null,
          members: selectedMembers,
          initialDocTitle: projDocTitle.trim() || undefined,
          initialDocContent: projDocContent.trim() || undefined,
        }),
      });
      setShowCreateModal(false);
      setProjName('');
      setProjDesc('');
      setProjDocContent('');
      setSelectedMembers([]);
      setSelectedProjectId(res.project.id);
      onToast(`Created project "${res.project.name}"`, 'ok');
      await refresh();
    } catch (err: any) {
      onToast(err.message || 'Could not create project', 'err');
    }
  }

  async function handleSaveProjectMembers() {
    if (!activeProject) return;
    try {
      await apiFetch(`/api/teamspace/projects/${activeProject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ members: selectedMembers }),
      });
      setShowMemberModal(false);
      onToast(`Updated team members on ${activeProject.name}`, 'ok');
      await refresh();
    } catch (err: any) {
      onToast(err.message || 'Could not update members', 'err');
    }
  }

  async function handleAddMilestone(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProject || !msTitle.trim()) return;
    try {
      await apiFetch(`/api/teamspace/projects/${activeProject.id}/milestones`, {
        method: 'POST',
        body: JSON.stringify({
          title: msTitle,
          dueDate: msDue || null,
          status: msStatus,
          visibility: isPrivileged ? msVis : 'Internal',
          docContent: msDoc,
        }),
      });
      setMsTitle('');
      setMsDue('');
      setMsDoc('');
      onToast('Added timeline milestone & documentation', 'ok');
      await refresh();
    } catch (err: any) {
      onToast(err.message || 'Could not add timeline milestone', 'err');
    }
  }

  async function handleMilestoneStatus(mId: string, nextStatus: string) {
    try {
      await apiFetch(`/api/teamspace/milestones/${mId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await refresh();
    } catch (err: any) {
      onToast(err.message || 'Could not update milestone', 'err');
    }
  }

  async function handleDeleteProject(pId: string) {
    try {
      await apiFetch(`/api/teamspace/projects/${pId}`, { method: 'DELETE' });
      setSelectedProjectId(null);
      onToast('Project deleted', 'ok');
      await refresh();
    } catch (err: any) {
      onToast(err.message || 'Could not delete project', 'err');
    }
  }

  return (
    <div className="flex flex-1 min-h-0">
      {/* Left Master Project List */}
      <div className="w-[340px] shrink-0 p-5 pr-2.5 flex flex-col min-h-0">
        <div
          style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
          className="flex flex-1 flex-col min-h-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <span className="text-[14px] font-semibold tracking-tight">Team Projects</span>
            {canCreateProject && (
              <button
                onClick={() => {
                  setSelectedMembers([]);
                  setShowCreateModal(true);
                }}
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" /> New Project
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {isLoading ? (
              <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                Loading projects...
              </div>
            ) : projects.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <FolderKanban className="h-6 w-6 mx-auto text-[var(--text-muted)]" />
                <p className="text-[13px] font-medium">No team projects yet</p>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Create a project to assign team members and track timeline docs.
                </p>
              </div>
            ) : (
              projects.map((p) => {
                const selected = p.id === activeProject?.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedProjectId(p.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      selected ? 'bg-[var(--bg-card-selected)]' : 'hover:bg-[var(--bg-card-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        {p.code} · {p.team}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                      >
                        {p.status}
                      </span>
                    </div>
                    <div className="text-[13.5px] font-semibold truncate">{p.name}</div>
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                      <span>{p.members?.length || 0} members</span>
                      <span>·</span>
                      <span>{p.milestones?.length || 0} docs &amp; milestones</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Right Detail Canvas: Members + Timeline Docs */}
      <div className="flex-1 overflow-y-auto p-5 pl-2.5">
        <div className="mx-auto max-w-4xl space-y-4">
          {!activeProject ? (
            <div className="flex h-[65vh] flex-col items-center justify-center text-center">
              <FolderKanban className="h-7 w-7 text-[var(--text-muted)] mb-2" />
              <p className="text-[14px] font-medium text-[var(--text-secondary)]">
                Select or create a team project to manage members &amp; timeline docs
              </p>
            </div>
          ) : (
            <>
              {/* Project Overview Card */}
              <section
                style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 font-mono text-[11.5px] text-[var(--text-muted)]">
                      <span>{activeProject.code}</span>
                      <span>·</span>
                      <span>{activeProject.team}</span>
                      {activeProject.targetDate && (
                        <>
                          <span>·</span>
                          <span>Target: {activeProject.targetDate}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-[20px] font-semibold tracking-[-0.02em] mt-0.5">
                      {activeProject.name}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
                      style={
                        activeProject.visibility === 'Confidential'
                          ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                          : { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                      }
                    >
                      {activeProject.visibility === 'Confidential' ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <ShieldCheck className="h-3 w-3" />
                      )}
                      {activeProject.visibility}
                    </span>

                    <button
                      onClick={() =>
                        onOpenWhiteboard(
                          `project:${activeProject.code}`,
                          `${activeProject.name} Canvas`,
                          activeProject.team
                        )
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subcard)] px-3 text-[12px] font-medium hover:bg-[var(--bg-card-hover)]"
                    >
                      Open Whiteboard
                    </button>

                    {isPrivileged && (
                      <button
                        onClick={() => handleDeleteProject(activeProject.id)}
                        title="Delete Project"
                        className="inline-flex h-8 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {activeProject.description && (
                  <p className="text-[13px] leading-[1.6] text-[var(--text-secondary)]">
                    {activeProject.description}
                  </p>
                )}

                {/* Team Roster Assigned to Project */}
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Working on this Project ({activeProject.members?.length || 0})
                    </span>
                    {canCreateProject && (
                      <button
                        onClick={() => {
                          setSelectedMembers(activeProject.members || []);
                          setShowMemberModal(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1 text-[11px] font-medium hover:border-[var(--border-strong)]"
                      >
                        <UserPlus className="h-3 w-3" /> Edit Members
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(activeProject.members || []).length === 0 ? (
                      <span className="text-[12px] text-[var(--text-muted)]">No members assigned yet.</span>
                    ) : (
                      activeProject.members.map((m: any) => (
                        <div
                          key={m.id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5 text-[11.5px]"
                        >
                          <span className="font-semibold">{m.name}</span>{' '}
                          <span className="text-[var(--text-muted)]">
                            · {m.team} · {m.roleInProject}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>

              {/* Timeline & Project Documentation Tile */}
              <section
                style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    <h3 className="text-[15px] font-semibold">Project Timeline &amp; Documentation</h3>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {(activeProject.milestones || []).length} entries
                  </span>
                </div>

                {/* Add Milestone & Doc Form */}
                <form
                  onSubmit={handleAddMilestone}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-3 text-[12px]"
                >
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                    <input
                      required
                      value={msTitle}
                      onChange={(e) => setMsTitle(e.target.value)}
                      placeholder="Milestone or doc title (e.g. Phase 1 API Spec)..."
                      className="md:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5"
                    />
                    <input
                      type="date"
                      value={msDue}
                      onChange={(e) => setMsDue(e.target.value)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                    />
                    <select
                      value={msStatus}
                      onChange={(e) => setMsStatus(e.target.value as any)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                    >
                      <option value="Planned">Planned</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                      <option value="At Risk">At Risk</option>
                    </select>
                  </div>

                  <textarea
                    rows={3}
                    value={msDoc}
                    onChange={(e) => setMsDoc(e.target.value)}
                    placeholder="Write project specifications, deliverables breakdown, architecture notes, or timeline updates..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isPrivileged ? (
                      <select
                        value={msVis}
                        onChange={(e) => setMsVis(e.target.value as any)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11.5px]"
                      >
                        <option value="Internal">Visibility: Internal</option>
                        <option value="Confidential">Visibility: Confidential (R4)</option>
                      </select>
                    ) : (
                      <span className="text-[11px] text-[var(--text-muted)]">Visibility: Internal</span>
                    )}

                    <button
                      type="submit"
                      style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                      className="inline-flex items-center gap-1 rounded-xl px-4 py-1.5 text-[12px] font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Timeline Doc
                    </button>
                  </div>
                </form>

                {/* Vertical Timeline Entries */}
                <div className="space-y-3">
                  {(activeProject.milestones || []).length === 0 ? (
                    <div className="py-6 text-center text-[12.5px] text-[var(--text-muted)]">
                      No timeline docs yet. Add the first milestone above.
                    </div>
                  ) : (
                    activeProject.milestones.map((m: any) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              {m.dueDate || 'Unscheduled'}
                            </span>
                            <span className="text-[13.5px] font-semibold">{m.title}</span>
                            {m.visibility === 'Confidential' && (
                              <span
                                style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              >
                                Confidential
                              </span>
                            )}
                          </div>

                          <select
                            value={m.status}
                            onChange={(e) => handleMilestoneStatus(m.id, e.target.value)}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-medium"
                          >
                            <option value="Planned">Planned</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Completed">Completed</option>
                            <option value="At Risk">At Risk</option>
                          </select>
                        </div>

                        {m.docContent && (
                          <p className="whitespace-pre-wrap text-[12.5px] leading-[1.6] text-[var(--text-secondary)]">
                            {m.docContent}
                          </p>
                        )}
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Authored by {m.authorName}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Modal: Create Project */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 space-y-4 shadow-2xl max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-semibold">Create Team Project</h3>
              <button type="button" onClick={() => setShowCreateModal(false)}>
                <X className="h-4 w-4 text-[var(--text-muted)]" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Project Name</label>
                <input
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="e.g. Checkout Latency Revamp"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Owning Team</label>
                <select
                  value={projTeam}
                  onChange={(e) => setProjTeam(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                >
                  {teams.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Start Date</label>
                <input
                  type="date"
                  value={projStart}
                  onChange={(e) => setProjStart(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Target Date</label>
                <input
                  type="date"
                  value={projTarget}
                  onChange={(e) => setProjTarget(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                />
              </div>
            </div>

            <div className="text-[12px]">
              <label className="block text-[var(--text-muted)] mb-1">Summary</label>
              <textarea
                rows={2}
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
                placeholder="Goals, scope & cross-team dependencies..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-2"
              />
            </div>

            <div className="text-[12px] space-y-1.5">
              <label className="block text-[var(--text-muted)]">Assign Team Members</label>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-2.5 flex flex-wrap gap-1.5">
                {memberChoices.map((c) => {
                  const picked = selectedMembers.some((m) => m.name === c.name);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => toggleMemberChoice(c)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        picked
                          ? 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {picked ? '✓ ' : '+ '}
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block text-[var(--text-muted)] mb-1">Kickoff Doc Title</label>
                <input
                  value={projDocTitle}
                  onChange={(e) => setProjDocTitle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                />
              </div>
              {isPrivileged && (
                <div>
                  <label className="block text-[var(--text-muted)] mb-1">Visibility</label>
                  <select
                    value={projVisibility}
                    onChange={(e) => setProjVisibility(e.target.value as any)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
                  >
                    <option value="Internal">Internal</option>
                    <option value="Confidential">Confidential (R4)</option>
                  </select>
                </div>
              )}
            </div>

            <textarea
              rows={2}
              value={projDocContent}
              onChange={(e) => setProjDocContent(e.target.value)}
              placeholder="Optional initial project documentation note..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-2 text-[12px]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-[12px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="rounded-xl px-4 py-1.5 text-[12px] font-semibold"
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Project Members */}
      {showMemberModal && activeProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold">Assign Team Members · {activeProject.name}</h3>
              <button onClick={() => setShowMemberModal(false)}>
                <X className="h-4 w-4 text-[var(--text-muted)]" />
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3 flex flex-wrap gap-1.5">
              {memberChoices.map((c) => {
                const picked = selectedMembers.some((m) => m.name === c.name);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => toggleMemberChoice(c)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      picked
                        ? 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {picked ? '✓ ' : '+ '}
                    {c.label}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowMemberModal(false)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-[12px]"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveProjectMembers}
                style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                className="rounded-xl px-4 py-1.5 text-[12px] font-semibold"
              >
                Save Team Members
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
