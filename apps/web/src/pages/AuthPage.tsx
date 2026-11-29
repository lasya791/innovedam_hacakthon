import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Layers, ArrowLeft, ShieldCheck, Clock, Building2, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

export function AuthPage() {
  const [params] = useSearchParams();
  const urlInvite = params.get('invite') || '';
  const urlEmail = params.get('email') || '';
  const initialMode = params.get('mode') === 'signup' || urlInvite ? 'signup' : 'login';

  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [signupFlow, setSignupFlow] = useState<'create_org' | 'join_org'>(
    urlInvite ? 'join_org' : 'create_org'
  );
  const [organizationName, setOrganizationName] = useState('');
  const [email, setEmail] = useState(urlEmail);
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [team, setTeam] = useState('Product');
  const [availableTeams, setAvailableTeams] = useState<string[]>([
    'Product',
    'Engineering',
    'Design',
    'Marketing',
    'Sales',
    'Finance',
    'Legal',
    'Security',
    'Support',
    'Operations',
  ]);
  const [requestedRole, setRequestedRole] = useState<
    'STAFF' | 'TEAM_LEAD' | 'MANAGER' | 'ADMIN' | 'EXTERNAL'
  >('STAFF');
  const [inviteCode, setInviteCode] = useState(urlInvite);
  const [inviteInfo, setInviteInfo] = useState<any>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const token = useAppStore((s) => s.token);
  const setAuth = useAppStore((s) => s.setAuth);
  const navigate = useNavigate();

  useEffect(() => {
    if (token) {
      navigate('/app', { replace: true });
    }
  }, [token, navigate]);

  useEffect(() => {
    apiFetch<{ teams: string[] }>('/api/auth/teams')
      .then((res) => {
        if (Array.isArray(res.teams) && res.teams.length > 0) {
          setAvailableTeams(res.teams);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const code = inviteCode.trim().toUpperCase();
    if (mode !== 'signup' || signupFlow !== 'join_org' || code.length < 6) {
      setInviteInfo(null);
      return;
    }
    let cancelled = false;
    apiFetch(`/api/auth/invite-preview/${encodeURIComponent(code)}`)
      .then((info) => {
        if (cancelled) return;
        setInviteInfo(info);
        if (info.team) setTeam(info.team);
        if (info.email) setEmail(info.email);
        if (info.organizationName) setOrganizationName(info.organizationName);
      })
      .catch(() => {
        if (!cancelled) setInviteInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteCode, mode, signupFlow]);

  function switchAuthMode(nextMode: 'login' | 'signup') {
    setMode(nextMode);
    setError(null);
    setPendingNotice(null);
  }

  function switchSignupFlow(nextFlow: 'create_org' | 'join_org') {
    setSignupFlow(nextFlow);
    setError(null);
    setPendingNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPendingNotice(null);
    setLoading(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body =
        mode === 'signup'
          ? {
              email,
              password,
              name,
              signupMode: signupFlow,
              organizationName: organizationName.trim() || undefined,
              team,
              requestedRole,
              ...(signupFlow === 'join_org' && inviteCode.trim()
                ? { inviteCode: inviteCode.trim().toUpperCase() }
                : {}),
            }
          : { email, password };

      const data = await apiFetch<{
        token?: string;
        user: any;
        pendingApproval?: boolean;
        message?: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (data.pendingApproval || !data.token) {
        setPendingNotice(
          data.message ||
            `Account queued for approval in "${organizationName || 'your organization'}" (${team} cluster).`
        );
        setMode('login');
        return;
      }

      setAuth(data.token, data.user);
      navigate('/app');
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col justify-center items-center px-4 py-10 relative">
      <div className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 h-72 w-96 rounded-full bg-indigo-600/20 blur-[120px]" />

      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-950/90 p-8 shadow-2xl relative z-10">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white mb-6">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to home
        </Link>

        <div className="flex items-center gap-2.5 mb-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400">
            <Layers className="h-4 w-4 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-white">
            {mode === 'signup'
              ? signupFlow === 'create_org'
                ? 'Create your organization'
                : 'Join an organization'
              : 'Sign in to OneStop'}
          </h1>
        </div>
        <p className="text-xs text-zinc-400 mb-5 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>
            {mode === 'signup'
              ? signupFlow === 'create_org'
                ? 'Start a new organization workspace immediately as Admin and invite or promote additional Admins.'
                : 'Enter an Invite Code for instant access, or request to join an existing organization.'
              : 'Access your organization workspace.'}
          </span>
        </p>

        {mode === 'signup' && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-zinc-900/80 p-1 mb-5 text-xs">
            <button
              type="button"
              onClick={() => switchSignupFlow('create_org')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
                signupFlow === 'create_org'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              New Organization
            </button>
            <button
              type="button"
              onClick={() => switchSignupFlow('join_org')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
                signupFlow === 'join_org'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Join Organization
            </button>
          </div>
        )}

        {pendingNotice && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 flex items-start gap-2">
            <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{pendingNotice}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <>
              {signupFlow === 'join_org' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">
                    Invite Code <span className="text-zinc-500">(optional — instant access)</span>
                  </label>
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="e.g. ENG-7F2A1C"
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-sm text-white uppercase focus:border-indigo-500 focus:outline-none"
                  />
                  {inviteInfo && (
                    <p className="mt-1.5 text-[11px] text-emerald-400">
                      Valid invite from {inviteInfo.createdByName}
                      {inviteInfo.organizationName ? ` · ${inviteInfo.organizationName}` : ''}:{' '}
                      {inviteInfo.team} cluster · {inviteInfo.appRole}
                      {inviteInfo.personId ? ` (${inviteInfo.personId})` : ''}
                    </p>
                  )}
                </div>
              )}

              {!inviteInfo && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">
                    Organization Name
                  </label>
                  <input
                    type="text"
                    required
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder={
                      signupFlow === 'create_org'
                        ? 'e.g. Acme Engineering'
                        : 'Existing organization name'
                    }
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {!inviteInfo && signupFlow === 'create_org' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">
                    Primary Team Cluster
                  </label>
                  <select
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  >
                    {availableTeams.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!inviteInfo && signupFlow === 'join_org' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1">Team Cluster</label>
                    <select
                      value={team}
                      onChange={(e) => setTeam(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                    >
                      {availableTeams.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-400 mb-1">Requested Role</label>
                    <select
                      value={requestedRole}
                      onChange={(e) => setRequestedRole(e.target.value as any)}
                      className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="STAFF">Teammate (Staff)</option>
                      <option value="TEAM_LEAD">Team Lead</option>
                      <option value="MANAGER">Team Manager</option>
                      <option value="ADMIN">Admin</option>
                      <option value="EXTERNAL">External Partner</option>
                    </select>
                  </div>
                </div>
              )}
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1">Work Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 py-2.5 text-sm font-semibold text-white hover:opacity-95 transition disabled:opacity-50"
          >
            {loading
              ? 'Verifying...'
              : mode === 'signup'
              ? signupFlow === 'create_org'
                ? 'Create Organization & Sign In'
                : inviteInfo
                ? 'Redeem Invite & Sign In'
                : 'Request to Join'
              : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 text-center text-xs text-zinc-400">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button type="button" onClick={() => switchAuthMode('login')} className="text-indigo-400 hover:underline">
                Sign in
              </button>
            </>
          ) : (
            <>
              New here?{' '}
              <button type="button" onClick={() => switchAuthMode('signup')} className="text-indigo-400 hover:underline">
                Create or join an organization
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
