import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  GitBranch,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface GovernanceModalProps {
  open: boolean;
  onClose: () => void;
  user: {
    id: string;
    email: string;
    name: string;
    appRole: 'ADMIN' | 'MANAGER' | 'TEAM_LEAD' | 'STAFF' | 'EXTERNAL';
    organizationId?: string | null;
    organizationName?: string | null;
    team?: string | null;
    supervisedTeams?: string[];
    personId?: string | null;
  };
  onSessionChanged: () => void;
  onToast: (msg: string, tone: 'ok' | 'err') => void;
}

type GovTab = 'approvals' | 'teams' | 'invites' | 'succession' | 'firewall';

export function GovernanceModal({
  open,
  onClose,
  user,
  onSessionChanged,
  onToast,
}: GovernanceModalProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<GovTab>('approvals');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Pending approval selection overrides per user id
  const [approveRole, setApproveRole] = useState<Record<string, string>>({});
  const [approvePerson, setApprovePerson] = useState<Record<string, string>>({});
  const [reassignTarget, setReassignTarget] = useState<Record<string, string>>({});

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteTeam, setInviteTeam] = useState(user.team || 'Engineering');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'MANAGER' | 'TEAM_LEAD' | 'STAFF' | 'EXTERNAL'>('STAFF');
  const [invitePersonId, setInvitePersonId] = useState('');
  const [emailPreview, setEmailPreview] = useState<any | null>(null);
  const [lastResetLink, setLastResetLink] = useState<{ email: string; url: string } | null>(null);

  // Team & hierarchy creation state
  const [newTeamName, setNewTeamName] = useState('');
  const [newParentTeam, setNewParentTeam] = useState(user.appRole === 'ADMIN' ? '' : user.team || '');
  const [newTeamLeadId, setNewTeamLeadId] = useState('');

  // Succession state
  const [successorId, setSuccessorId] = useState('');
  const [outgoingStatus, setOutgoingStatus] = useState<
    'DOWNGRADE_MANAGER' | 'DOWNGRADE_STAFF' | 'OFFBOARDED'
  >('DOWNGRADE_MANAGER');
  const [quorumTargetId, setQuorumTargetId] = useState('');
  const [quorumReason, setQuorumReason] = useState('Outgoing Admin departure continuity handover');

  const { data: gov, isLoading } = useQuery({
    queryKey: ['governance-overview'],
    queryFn: () => apiFetch<any>('/api/governance/overview'),
    enabled: open,
  });

  const teams: any[] = gov?.teams || [];
  const authorizedTeams: string[] = gov?.authorizedTeams?.length
    ? gov.authorizedTeams
    : user.team
      ? [user.team]
      : [];

  // Flatten OrgTeam tree depth-first for clean visual hierarchy indentation
  const orderedTeamTree = useMemo(() => {
    const byParent = new Map<string, any[]>();
    const namesSet = new Set(teams.map((t) => t.name));
    for (const t of teams) {
      const pKey = t.parentTeamName && namesSet.has(t.parentTeamName) ? t.parentTeamName : '__ROOT__';
      const arr = byParent.get(pKey) ?? [];
      arr.push(t);
      byParent.set(pKey, arr);
    }
    const result: Array<{ team: any; depth: number }> = [];
    const visited = new Set<string>();
    function walk(parentKey: string, depth: number) {
      for (const node of byParent.get(parentKey) ?? []) {
        if (visited.has(node.name)) continue;
        visited.add(node.name);
        result.push({ team: node, depth });
        walk(node.name, depth + 1);
      }
    }
    walk('__ROOT__', 0);
    for (const t of teams) {
      if (!visited.has(t.name)) result.push({ team: t, depth: 0 });
    }
    return result;
  }, [teams]);

  if (!open) return null;

  const isAdmin = user.appRole === 'ADMIN';
  const assignableRoles: string[] = gov?.assignableRoles || ['STAFF'];
  const pendingUsers: any[] = gov?.pendingUsers || [];
  const users: any[] = gov?.users || [];
  const invites: any[] = gov?.invites || [];
  const employees: any[] = gov?.employees || [];
  const openWorkByOwner: Record<string, number> = gov?.openWorkByOwner || {};
  const successionCandidates: any[] = gov?.successionCandidates || [];
  const successionRequests: any[] = gov?.successionRequests || [];
  const auditLogs: any[] = gov?.auditLogs || [];
  const firewall = gov?.firewall;

  async function refreshAll() {
    await qc.invalidateQueries({ queryKey: ['governance-overview'] });
  }

  async function handleApprove(u: any) {
    setBusyId(u.id);
    try {
      await apiFetch(`/api/governance/users/${u.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          appRole: approveRole[u.id] || u.requestedRole || 'STAFF',
          personId: approvePerson[u.id] || null,
        }),
      });
      onToast(`Approved ${u.email} into ${u.team} cluster`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Approval failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(u: any) {
    setBusyId(u.id);
    try {
      await apiFetch(`/api/governance/users/${u.id}/reject`, { method: 'POST' });
      onToast(`Rejected pending request for ${u.email}`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Reject failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateUser(u: any, patch: Record<string, any>, label: string) {
    setBusyId(u.id);
    try {
      await apiFetch(`/api/governance/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onToast(`${label} (${u.email})`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Update failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleSupervisedTeam(targetUser: any, teamName: string) {
    const existing: string[] = targetUser.supervisedTeams || [];
    const next = existing.includes(teamName)
      ? existing.filter((t) => t !== teamName)
      : [...existing, teamName];
    await handleUpdateUser(
      targetUser,
      { supervisedTeams: next },
      `Updated supervised teams for ${targetUser.name}`
    );
  }

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('create-team');
    try {
      const parentValue = isAdmin
        ? newParentTeam || null
        : authorizedTeams.includes(newParentTeam)
          ? newParentTeam
          : authorizedTeams[0] || user.team || null;

      await apiFetch('/api/governance/teams', {
        method: 'POST',
        body: JSON.stringify({
          name: newTeamName,
          parentTeamName: parentValue,
          leadUserId: isAdmin ? newTeamLeadId || null : user.id,
        }),
      });
      onToast(
        `Created team "${newTeamName}"${parentValue ? ` under ${parentValue}` : ''}`,
        'ok'
      );
      setNewTeamName('');
      setNewTeamLeadId('');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not create team', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateTeam(teamId: string, patch: Record<string, any>) {
    setBusyId(teamId);
    try {
      await apiFetch(`/api/governance/teams/${teamId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onToast('Updated team hierarchy', 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not update hierarchy', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteTeam(teamId: string, name: string) {
    setBusyId(teamId);
    try {
      await apiFetch(`/api/governance/teams/${teamId}`, { method: 'DELETE' });
      onToast(`Removed team "${name}"`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Could not remove team', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('invite');
    try {
      const targetTeam = authorizedTeams.includes(inviteTeam)
        ? inviteTeam
        : authorizedTeams[0] || user.team || 'Engineering';
      const res = await apiFetch<any>('/api/governance/invites', {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail,
          team: targetTeam,
          appRole: inviteRole,
          personId: invitePersonId || null,
        }),
      });
      setEmailPreview(res.emailPreview);
      setInviteEmail('');
      setInvitePersonId('');
      onToast(`Invite ${res.invite.code} generated`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Invite failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeInvite(inv: any) {
    setBusyId(inv.id);
    try {
      await apiFetch(`/api/governance/invites/${inv.id}`, { method: 'DELETE' });
      onToast(`Revoked invite ${inv.code}`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Revoke failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdminTransfer() {
    if (!successorId) return;
    setBusyId('transfer');
    try {
      const res = await apiFetch<any>('/api/governance/succession/transfer', {
        method: 'POST',
        body: JSON.stringify({
          successorUserId: successorId,
          outgoingStatus,
        }),
      });
      onToast(`Admin handed over to ${res.promoted.email}. Signing out stale session.`, 'ok');
      await refreshAll();
      onSessionChanged();
    } catch (err: any) {
      onToast(err.message || 'Handover failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleStartQuorum() {
    if (!quorumTargetId) return;
    setBusyId('quorum');
    try {
      await apiFetch('/api/governance/succession/quorum', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: quorumTargetId, reason: quorumReason }),
      });
      onToast('2-Manager emergency succession request opened (awaiting 2nd Manager co-sign).', 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Failed to open quorum', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCosignQuorum(id: string) {
    setBusyId(id);
    try {
      const res = await apiFetch<any>(`/api/governance/succession/quorum/${id}/cosign`, {
        method: 'POST',
      });
      onToast(`Co-signed! ${res.promoted.email} promoted to ADMIN.`, 'ok');
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Co-sign failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleIssueResetLink(u: any) {
    setBusyId(u.id);
    try {
      const res = await apiFetch<{ resetPath: string; email: string }>(
        `/api/governance/users/${u.id}/reset-link`,
        { method: 'POST' }
      );
      const url = `${window.location.origin}${res.resetPath}`;
      setLastResetLink({ email: res.email, url });
      onToast(`Generated 15-minute password reset link for ${res.email}`, 'ok');
    } catch (err: any) {
      onToast(err.message || 'Failed to generate reset link', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleOrgPolicy(nextRequireApproval: boolean) {
    setBusyId('org-policy');
    try {
      await apiFetch('/api/governance/organization', {
        method: 'PATCH',
        body: JSON.stringify({ requireApproval: nextRequireApproval }),
      });
      onToast(
        nextRequireApproval
          ? 'Walk-in signups now require Admin approval.'
          : 'Walk-in Teammate signups now activate immediately.',
        'ok'
      );
      await refreshAll();
    } catch (err: any) {
      onToast(err.message || 'Failed to update organization policy', 'err');
    } finally {
      setBusyId(null);
    }
  }

  const teamOptionsForInvite = isAdmin
    ? teams.map((t) => t.name)
    : authorizedTeams;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-4xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)]">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[15px] font-semibold tracking-tight">
                Access Control, Team Hierarchy &amp; Firewall
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Organization:{' '}
                <strong className="text-[var(--text-primary)]">
                  {gov?.organizationName || user.organizationName || 'Workspace'}
                </strong>{' '}
                · Cluster:{' '}
                <strong className="text-[var(--text-primary)]">{gov?.clusterScope || user.team || 'Cluster'}</strong> · Role:{' '}
                <span className="font-mono">{user.appRole}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subcard)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Pills */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-6 py-2.5 text-[12px]">
          {[
            {
              id: 'approvals' as GovTab,
              label: `Cluster Approvals (${pendingUsers.length})`,
              icon: UserCheck,
            },
            { id: 'teams' as GovTab, label: `Teams & Hierarchy (${teams.length})`, icon: GitBranch },
            { id: 'invites' as GovTab, label: 'Email Invites', icon: Mail },
            ...(user.appRole === 'ADMIN' || user.appRole === 'MANAGER'
              ? [{ id: 'succession' as GovTab, label: 'Admin Succession', icon: KeyRound }]
              : []),
            { id: 'firewall' as GovTab, label: 'Firewall Auth', icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition ${
                  active
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {isLoading ? (
            <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
              Loading cluster governance state...
            </div>
          ) : tab === 'approvals' ? (
            <>
              {isAdmin && gov?.organization && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[12.5px] font-semibold">
                      Member Onboarding Policy ({gov.organization.name})
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {gov.organization.requireApproval
                        ? 'Approval Required: all walk-in signups stay pending until approved (Invite Codes skip queue).'
                        : 'Open Team Join: Teammates joining by organization name get instant access.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === 'org-policy'}
                    onClick={() => handleToggleOrgPolicy(!gov.organization.requireApproval)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1.5 text-[11.5px] font-medium hover:bg-[var(--bg-card-hover)] disabled:opacity-50"
                  >
                    {gov.organization.requireApproval ? 'Switch to Instant Join' : 'Require Admin Approval'}
                  </button>
                </div>
              )}

              {lastResetLink && (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 text-[11.5px] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-300">
                      15-minute Password Reset Link for {lastResetLink.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(lastResetLink.url);
                        onToast('Reset link copied to clipboard', 'ok');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 px-2 py-0.5 text-[11px] text-indigo-200 hover:bg-indigo-500/20"
                    >
                      <Copy className="h-3 w-3" /> Copy Link
                    </button>
                  </div>
                  <div className="font-mono text-[11px] break-all text-zinc-300">
                    {lastResetLink.url}
                  </div>
                </div>
              )}

              {/* Pending Approval Queue */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[13px] font-semibold flex items-center gap-1.5">
                    <UserPlus className="h-3.5 w-3.5" /> Pending Join Requests ({pendingUsers.length})
                  </h4>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Includes all teams &amp; nested sub-teams under you
                  </span>
                </div>

                {pendingUsers.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 text-[12px] text-[var(--text-muted)]">
                    No walk-in candidates currently waiting across your cluster.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {pendingUsers.map((u) => (
                      <div
                        key={u.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-[13px] font-semibold">
                            {u.name}{' '}
                            <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
                              ({u.email})
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Team: <strong>{u.team || 'General'}</strong> · Requested:{' '}
                            <span className="font-mono">{u.requestedRole}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={
                              approveRole[u.id] ??
                              (assignableRoles.includes(u.requestedRole) ? u.requestedRole : 'STAFF')
                            }
                            onChange={(e) => setApproveRole((p) => ({ ...p, [u.id]: e.target.value }))}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-[11.5px]"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>

                          <select
                            value={approvePerson[u.id] ?? ''}
                            onChange={(e) => setApprovePerson((p) => ({ ...p, [u.id]: e.target.value }))}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-[11.5px]"
                          >
                            <option value="">Bind Employee ID (optional)</option>
                            {employees
                              .filter((emp) => !emp.alreadyBound)
                              .map((emp) => (
                                <option key={emp.employeeId} value={emp.employeeId}>
                                  {emp.employeeId} · {emp.team} ({emp.role})
                                </option>
                              ))}
                          </select>

                          <button
                            disabled={busyId === u.id}
                            onClick={() => handleApprove(u)}
                            style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                            className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11.5px] font-semibold"
                          >
                            <Check className="h-3 w-3" /> Approve
                          </button>
                          <button
                            disabled={busyId === u.id}
                            onClick={() => handleReject(u)}
                            style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Active Cluster Roster + Teams Under User + Offboarding Handoff */}
              <div className="space-y-2.5">
                <h4 className="text-[13px] font-semibold flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" /> Cluster Roster ({users.length})
                </h4>
                <div className="space-y-2">
                  {users.map((u) => {
                    const openCount = u.personId ? openWorkByOwner[u.personId] ?? 0 : 0;
                    const canTouch = u.id !== user.id && (isAdmin || u.appRole !== 'ADMIN');
                    const supervised: string[] = u.supervisedTeams || [];
                    return (
                      <div
                        key={u.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3.5 space-y-2.5 text-[12px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="font-semibold flex items-center gap-2">
                              <span>{u.name}</span>
                              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px]">
                                {u.appRole}
                              </span>
                              {u.personId && (
                                <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                                  {u.personId} · {openCount} open items
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {u.email} · Home Team: <strong>{u.team || (u.appRole === 'ADMIN' ? 'All Organization Teams' : '—')}</strong> · Status: {u.accountStatus} · Session v{u.tokenVersion}
                            </div>
                          </div>

                          {canTouch && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {u.accountStatus === 'ACTIVE' && openCount > 0 && (
                                <select
                                  value={reassignTarget[u.id] ?? ''}
                                  onChange={(e) =>
                                    setReassignTarget((p) => ({ ...p, [u.id]: e.target.value }))
                                  }
                                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-[11px]"
                                >
                                  <option value="">Handoff Open work to...</option>
                                  {employees
                                    .filter((e) => e.employeeId !== u.personId)
                                    .map((e) => (
                                      <option key={e.employeeId} value={e.employeeId}>
                                        {e.employeeId} ({e.team})
                                      </option>
                                    ))}
                                </select>
                              )}

                              <button
                                disabled={busyId === u.id}
                                onClick={() => handleIssueResetLink(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] hover:border-[var(--border-strong)]"
                                title="Generate a 15-minute password reset link for this user"
                              >
                                <KeyRound className="h-3 w-3" /> Reset Link
                              </button>

                              <button
                                disabled={busyId === u.id}
                                onClick={() =>
                                  handleUpdateUser(u, { revokeSessions: true }, 'Force signed out')
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] hover:border-[var(--border-strong)]"
                              >
                                <RefreshCw className="h-3 w-3" /> Revoke Session
                              </button>

                              {u.accountStatus === 'ACTIVE' ? (
                                <button
                                  disabled={busyId === u.id}
                                  onClick={() =>
                                    handleUpdateUser(
                                      u,
                                      {
                                        accountStatus: 'OFFBOARDED',
                                        ...(reassignTarget[u.id]
                                          ? { reassignToPersonId: reassignTarget[u.id] }
                                          : {}),
                                      },
                                      'Offboarded'
                                    )
                                  }
                                  style={{ backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                                >
                                  <UserMinus className="h-3 w-3" /> Offboard
                                </button>
                              ) : (
                                <button
                                  disabled={busyId === u.id}
                                  onClick={() =>
                                    handleUpdateUser(u, { accountStatus: 'ACTIVE' }, 'Reactivated')
                                  }
                                  style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                                >
                                  Reactivate
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Admin: assign extra Teams & Sub-Teams under this user */}
                        {isAdmin && u.appRole !== 'ADMIN' && u.accountStatus === 'ACTIVE' && (
                          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
                            <span className="text-[10.5px] font-medium text-[var(--text-muted)] mr-1">
                              Teams under {u.name}:
                            </span>
                            {teams.map((t) => {
                              const active = t.name === u.team || supervised.includes(t.name);
                              const isHome = t.name === u.team;
                              return (
                                <button
                                  key={t.name}
                                  disabled={isHome || busyId === u.id}
                                  onClick={() => handleToggleSupervisedTeam(u, t.name)}
                                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium border transition ${
                                    active
                                      ? 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)]'
                                      : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                  } ${isHome ? 'opacity-75' : ''}`}
                                  title={
                                    isHome
                                      ? 'Primary team'
                                      : active
                                        ? 'Click to remove team from user'
                                        : 'Click to place team under user'
                                  }
                                >
                                  {active ? '✓ ' : '+ '}
                                  {t.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : tab === 'teams' ? (
            <div className="space-y-4">
              {/* Create Team / Sub-Team */}
              <form
                onSubmit={handleCreateTeam}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-3"
              >
                <div className="text-[13px] font-semibold">
                  {isAdmin
                    ? 'Add Team & Set Org Hierarchy'
                    : `Add Sub-Team Under Your Cluster (${authorizedTeams.join(', ')})`}
                </div>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Teams placed under a parent team or user automatically grant invite and approval permissions down that branch.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[12px]">
                  <input
                    required
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    placeholder="e.g. Platform QA, Mobile Squad"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5"
                  />

                  <select
                    value={newParentTeam}
                    onChange={(e) => setNewParentTeam(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                  >
                    {isAdmin && <option value="">Top-Level Team (No Parent)</option>}
                    {(isAdmin ? teams.map((t) => t.name) : authorizedTeams).map((tName) => (
                      <option key={tName} value={tName}>
                        Under: {tName}
                      </option>
                    ))}
                  </select>

                  {isAdmin ? (
                    <select
                      value={newTeamLeadId}
                      onChange={(e) => setNewTeamLeadId(e.target.value)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                    >
                      <option value="">Assign Team Manager / Lead (optional)</option>
                      {users
                        .filter((u) => u.accountStatus === 'ACTIVE')
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.appRole})
                          </option>
                        ))}
                    </select>
                  ) : (
                    <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                      Owner: You ({user.name})
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyId === 'create-team'}
                    style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-[12px] font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Team
                  </button>
                </div>
              </form>

              {/* Hierarchical Tree View */}
              <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-[12px]">
                {orderedTeamTree.map(({ team: t, depth }) => {
                  const inMyAuth = isAdmin || authorizedTeams.includes(t.name);
                  const assignedLead = users.find((u) => u.id === t.leadUserId);
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                      style={{ paddingLeft: `${16 + depth * 22}px` }}
                    >
                      <div className="flex items-center gap-2">
                        {depth > 0 && <span className="text-[var(--text-muted)]">↳</span>}
                        <span className="font-semibold">{t.name}</span>
                        {t.parentTeamName && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            under {t.parentTeamName}
                          </span>
                        )}
                        {assignedLead && (
                          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                            Lead: {assignedLead.name}
                          </span>
                        )}
                        {inMyAuth && !isAdmin && (
                          <span
                            style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          >
                            Can Invite &amp; Approve
                          </span>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="flex items-center gap-2">
                          <select
                            value={t.parentTeamName || ''}
                            onChange={(e) =>
                              handleUpdateTeam(t.id, { parentTeamName: e.target.value || null })
                            }
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1 text-[11px]"
                            title="Set parent team in hierarchy"
                          >
                            <option value="">Top-Level</option>
                            {teams
                              .filter((other) => other.name !== t.name)
                              .map((other) => (
                                <option key={other.name} value={other.name}>
                                  Parent: {other.name}
                                </option>
                              ))}
                          </select>

                          <select
                            value={t.leadUserId || ''}
                            onChange={(e) =>
                              handleUpdateTeam(t.id, { leadUserId: e.target.value || null })
                            }
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2 py-1 text-[11px]"
                            title="Assign team owner"
                          >
                            <option value="">No direct owner</option>
                            {users
                              .filter((u) => u.accountStatus === 'ACTIVE')
                              .map((u) => (
                                <option key={u.id} value={u.id}>
                                  Owner: {u.name}
                                </option>
                              ))}
                          </select>

                          <button
                            onClick={() => handleDeleteTeam(t.id, t.name)}
                            className="rounded border border-[var(--border-subtle)] p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            title="Remove team"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : tab === 'invites' ? (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateInvite}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-3"
              >
                <div className="text-[13px] font-semibold">
                  Send Clustered Candidate Invite ({isAdmin ? 'All Teams' : `Authorized: ${authorizedTeams.join(', ')}`})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="candidate@company.com"
                    className="md:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[12px]"
                  />
                  <select
                    value={
                      teamOptionsForInvite.includes(inviteTeam)
                        ? inviteTeam
                        : teamOptionsForInvite[0] || ''
                    }
                    onChange={(e) => setInviteTeam(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[12px]"
                  >
                    {teamOptionsForInvite.map((tName) => (
                      <option key={tName} value={tName}>
                        {tName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as any)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[12px]"
                  >
                    {assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={invitePersonId}
                    onChange={(e) => setInvitePersonId(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[12px]"
                  >
                    <option value="">Optional: bind PS02 Employee ID</option>
                    {employees
                      .filter((e) => !e.alreadyBound)
                      .map((e) => (
                        <option key={e.employeeId} value={e.employeeId}>
                          {e.employeeId} · {e.team} ({e.role})
                        </option>
                      ))}
                  </select>

                  <button
                    type="submit"
                    disabled={busyId === 'invite'}
                    style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-[12px] font-semibold"
                  >
                    <Mail className="h-3.5 w-3.5" /> Generate Email Invite
                  </button>
                </div>
              </form>

              {emailPreview && (
                <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subcard)] p-4 space-y-2 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Simulated Email Ready for {emailPreview.to}</span>
                    <div className="flex items-center gap-2">
                      <a
                        href={`mailto:${encodeURIComponent(emailPreview.to)}?subject=${encodeURIComponent(emailPreview.subject)}&body=${encodeURIComponent(emailPreview.body)}`}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-medium"
                      >
                        Open Mail App
                      </a>
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(
                            `${window.location.origin}${emailPreview.signupPath}`
                          );
                          onToast('Invite link copied to clipboard', 'ok');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-semibold"
                      >
                        <Copy className="h-3 w-3" /> Copy Link ({emailPreview.inviteCode})
                      </button>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 font-mono text-[11px] text-[var(--text-secondary)]">
                    {emailPreview.body}
                  </pre>
                </div>
              )}

              <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-[12px]">
                {invites.length === 0 ? (
                  <div className="p-4 text-[var(--text-muted)]">No invites issued yet in this scope.</div>
                ) : (
                  invites.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <span className="font-mono font-semibold mr-2">{inv.code}</span>
                        <span>{inv.email}</span>
                        <span className="text-[var(--text-muted)] ml-2">
                          · {inv.team} · {inv.appRole}
                          {inv.personId ? ` (${inv.personId})` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                          {inv.usedAt ? 'REDEEMED' : inv.revoked ? 'REVOKED' : 'ACTIVE'}
                        </span>
                        {!inv.usedAt && !inv.revoked && (
                          <button
                            onClick={() => handleRevokeInvite(inv)}
                            className="rounded border border-[var(--border-subtle)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : tab === 'succession' ? (
            <div className="space-y-5">
              {isAdmin && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-3">
                  <div className="text-[13px] font-semibold">
                    Leaving the Company? Atomic Admin Handover
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    Transfers workspace ownership to an active successor cleanly in one transaction, revokes old tokens, and optionally offboards your account without locking out teams.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <select
                      value={successorId}
                      onChange={(e) => setSuccessorId(e.target.value)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-[12px]"
                    >
                      <option value="">Select Successor (Manager / Lead)...</option>
                      {successionCandidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.email}) · {c.team} · {c.appRole}
                        </option>
                      ))}
                    </select>
                    <select
                      value={outgoingStatus}
                      onChange={(e) => setOutgoingStatus(e.target.value as any)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-[12px]"
                    >
                      <option value="DOWNGRADE_MANAGER">Step down to Team Manager</option>
                      <option value="DOWNGRADE_STAFF">Step down to Staff</option>
                      <option value="OFFBOARDED">Offboard my account (leaving)</option>
                    </select>
                  </div>
                  <button
                    disabled={!successorId || busyId === 'transfer'}
                    onClick={handleAdminTransfer}
                    style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
                    className="rounded-xl px-4 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                  >
                    Transfer Admin Role Now
                  </button>
                </div>
              )}

              {/* 2-Manager Emergency Quorum */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-4 space-y-3">
                <div className="text-[13px] font-semibold">
                  2-Manager Emergency Quorum (If Admin Left Unexpectedly)
                </div>
                {user.appRole === 'MANAGER' && (
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={quorumTargetId}
                      onChange={(e) => setQuorumTargetId(e.target.value)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[12px]"
                    >
                      <option value="">Nominate new Admin...</option>
                      {successionCandidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.team}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={quorumReason}
                      onChange={(e) => setQuorumReason(e.target.value)}
                      className="flex-1 min-w-[200px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[12px]"
                    />
                    <button
                      disabled={!quorumTargetId || busyId === 'quorum'}
                      onClick={handleStartQuorum}
                      className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1.5 text-[12px] font-semibold"
                    >
                      Request Quorum
                    </button>
                  </div>
                )}

                <div className="space-y-2 text-[12px]">
                  {successionRequests.length === 0 ? (
                    <div className="text-[var(--text-muted)]">No succession events logged.</div>
                  ) : (
                    successionRequests.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2"
                      >
                        <div>
                          <span className="font-semibold">{r.targetName}</span> ({r.targetEmail}) ·{' '}
                          <span className="font-mono text-[10.5px]">{r.status}</span>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            By {r.requestedBy} {r.coSignedBy ? `· Co-signed: ${r.coSignedBy}` : ''} — {r.reason}
                          </div>
                        </div>
                        {r.status === 'PENDING_COSIGN' && r.requestedById !== user.id && (
                          <button
                            onClick={() => handleCosignQuorum(r.id)}
                            style={{ backgroundColor: 'var(--pill-mint-bg)', color: 'var(--pill-mint-fg)' }}
                            className="rounded-lg px-3 py-1 text-[11px] font-semibold"
                          >
                            Co-Sign Promotion
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Firewall Telemetry */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  {
                    label: 'Auth Rate Shield',
                    value: `${firewall?.rateLimitPerMin ?? 300} req/min`,
                  },
                  {
                    label: 'Brute-Force Lock',
                    value: `${firewall?.maxConsecutiveFailures ?? 10} strikes`,
                  },
                  {
                    label: 'Active Email Locks',
                    value: String(firewall?.activeLockoutsCount ?? 0),
                  },
                  {
                    label: 'Live Token Revocation',
                    value: 'ENFORCED',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] p-3"
                  >
                    <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                      <Lock className="h-3 w-3" /> {stat.label}
                    </div>
                    <div className="text-[15px] font-semibold mt-1">{stat.value}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-[11.5px]">
                {auditLogs.length === 0 ? (
                  <div className="p-4 text-[var(--text-muted)]">No firewall security events recorded yet.</div>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold mr-2"
                          style={
                            log.severity === 'CRITICAL'
                              ? { backgroundColor: 'var(--pill-rose-bg)', color: 'var(--pill-rose-fg)' }
                              : log.severity === 'WARN'
                                ? { backgroundColor: 'var(--pill-amber-bg)', color: 'var(--pill-amber-fg)' }
                                : { backgroundColor: 'var(--pill-ice-bg)', color: 'var(--pill-ice-fg)' }
                          }
                        >
                          {log.eventType}
                        </span>
                        <span className="text-[var(--text-primary)]">{log.detail}</span>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[10px] text-[var(--text-muted)]">
                        <div>{log.actorEmail || 'system'}</div>
                        <div>{new Date(log.createdAt).toLocaleTimeString()}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
