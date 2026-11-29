import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Layers,
  ArrowLeft,
  ShieldCheck,
  Clock,
  Building2,
  UserPlus,
  KeyRound,
  Copy,
  Check,
  Mail,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppStore } from '../store/useAppStore';

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.05 3.02l3.31 2.57c1.93-1.78 3.04-4.4 3.04-7.5 0-.72-.06-1.41-.19-2.08H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.31-2.57c-.91.61-2.08.98-3.44.98-2.64 0-4.88-1.78-5.68-4.18H2.9v2.63A10 10 0 0 0 12 22z"
      />
      <path
        fill="#FBBC05"
        d="M6.32 13.76A6 6 0 0 1 6 12c0-.61.11-1.2.32-1.76V7.61H2.9A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.39l3.25-2.63z"
      />
      <path
        fill="#4285F4"
        d="M12 6.06c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.02 14.74 2 12 2A10 10 0 0 0 2.9 7.61l3.42 2.63C7.12 7.84 9.36 6.06 12 6.06z"
      />
    </svg>
  );
}

export function AuthPage() {
  const [params, setSearchParams] = useSearchParams();
  const urlInvite = params.get('invite') || '';
  const urlEmail = params.get('email') || '';
  const urlResetToken = params.get('token') || '';
  const urlSsoCode = params.get('sso_code') || '';
  const urlGoogleSetup = params.get('google_setup') || '';
  const urlSsoError = params.get('sso_error') || '';

  const initialMode: AuthMode =
    params.get('mode') === 'reset' && urlResetToken
      ? 'reset'
      : params.get('mode') === 'forgot'
      ? 'forgot'
      : params.get('mode') === 'signup' || urlInvite
      ? 'signup'
      : 'login';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [signupFlow, setSignupFlow] = useState<'create_org' | 'join_org'>(
    urlInvite ? 'join_org' : 'create_org'
  );
  const [recoveryMethod, setRecoveryMethod] = useState<'email' | 'code'>('email');
  const [otpSent, setOtpSent] = useState(false);

  const [organizationName, setOrganizationName] = useState('');
  const [email, setEmail] = useState(urlEmail);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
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

  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleSetupToken, setGoogleSetupToken] = useState(urlGoogleSetup);

  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(urlSsoError || null);
  const [loading, setLoading] = useState(false);

  const token = useAppStore((s) => s.token);
  const setAuth = useAppStore((s) => s.setAuth);
  const navigate = useNavigate();

  useEffect(() => {
    if (token && !issuedRecoveryCode) {
      navigate('/app', { replace: true });
    }
  }, [token, issuedRecoveryCode, navigate]);

  useEffect(() => {
    apiFetch<{ teams: string[] }>('/api/auth/teams')
      .then((res) => {
        if (Array.isArray(res.teams) && res.teams.length > 0) {
          setAvailableTeams(res.teams);
        }
      })
      .catch(() => {});

    apiFetch<{ googleEnabled: boolean }>('/api/auth/providers')
      .then((res) => setGoogleEnabled(Boolean(res.googleEnabled)))
      .catch(() => {});
  }, []);

  // Exchange Google SSO one-time code returned from callback redirect
  useEffect(() => {
    if (!urlSsoCode) return;
    let cancelled = false;
    setLoading(true);
    apiFetch<{ token: string; user: any }>('/api/auth/google/exchange', {
      method: 'POST',
      body: JSON.stringify({ code: urlSsoCode }),
    })
      .then((res) => {
        if (cancelled) return;
        setAuth(res.token, res.user);
        navigate('/app', { replace: true });
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err.message || 'Google sign-in failed');
          setSearchParams({});
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [urlSsoCode, setAuth, navigate, setSearchParams]);

  useEffect(() => {
    if (urlGoogleSetup) {
      setGoogleSetupToken(urlGoogleSetup);
    }
  }, [urlGoogleSetup]);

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
        if (info.appRole) setRequestedRole(info.appRole);
      })
      .catch(() => {
        if (!cancelled) setInviteInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteCode, mode, signupFlow]);

  function clearBanners() {
    setError(null);
    setPendingNotice(null);
    setSuccessNotice(null);
    setDevOtpCode(null);
  }

  function switchAuthMode(nextMode: AuthMode) {
    setMode(nextMode);
    setOtpSent(false);
    clearBanners();
  }

  function switchSignupFlow(nextFlow: 'create_org' | 'join_org') {
    setSignupFlow(nextFlow);
    clearBanners();
  }

  async function handleGoogleLogin() {
    clearBanners();
    if (!googleEnabled) {
      setError(
        'Google Sign-In needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured on the server.'
      );
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        frontendOrigin: window.location.origin,
      });
      if (mode === 'signup') {
        qs.set('signupMode', signupFlow);
        if (organizationName.trim()) qs.set('organizationName', organizationName.trim());
        if (signupFlow === 'join_org') {
          if (team) qs.set('team', team);
          if (inviteCode.trim()) qs.set('inviteCode', inviteCode.trim().toUpperCase());
        }
      }
      const res = await apiFetch<{ url: string }>(`/api/auth/google/url?${qs.toString()}`);
      window.location.href = res.url;
    } catch (err: any) {
      setError(err.message || 'Google Sign-In is unavailable.');
      setLoading(false);
    }
  }

  async function handleGoogleSetupComplete(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setLoading(true);
    try {
      const res = await apiFetch<{
        token?: string;
        user: any;
        recoveryCode?: string;
        pendingApproval?: boolean;
        message?: string;
      }>('/api/auth/google/complete', {
        method: 'POST',
        body: JSON.stringify({
          setupToken: googleSetupToken,
          signupMode: signupFlow,
          organizationName: organizationName.trim() || undefined,
          ...(signupFlow === 'join_org'
            ? {
                team,
                requestedRole,
                ...(inviteCode.trim() ? { inviteCode: inviteCode.trim().toUpperCase() } : {}),
              }
            : {}),
        }),
      });
      setGoogleSetupToken('');
      if (res.pendingApproval || !res.token) {
        setPendingNotice(
          res.message ||
            'Join request sent! Wait for your organization Admin to approve it inside Access Control, Team Hierarchy & Firewall -> Cluster Approvals.'
        );
        setMode('login');
        return;
      }
      setAuth(res.token, res.user);
      if (res.recoveryCode) {
        setIssuedRecoveryCode(res.recoveryCode);
      } else {
        navigate('/app');
      }
    } catch (err: any) {
      setError(err.message || 'Could not finish Google workspace setup.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    clearBanners();
    setLoading(true);
    try {
      if (mode === 'forgot') {
        if (recoveryMethod === 'email') {
          if (!otpSent) {
            const res = await apiFetch<{
              message: string;
              devOtpCode?: string;
            }>('/api/auth/forgot-password', {
              method: 'POST',
              body: JSON.stringify({ email }),
            });
            setSuccessNotice(res.message);
            if (res.devOtpCode) {
              setDevOtpCode(res.devOtpCode);
              setEmailOtpInput(res.devOtpCode);
            }
            setOtpSent(true);
          } else {
            const res = await apiFetch<{
              token?: string;
              user?: any;
              pendingApproval?: boolean;
              message?: string;
            }>('/api/auth/reset-password', {
              method: 'POST',
              body: JSON.stringify({
                email,
                code: emailOtpInput,
                newPassword,
              }),
            });
            if (res.pendingApproval || !res.token) {
              setSuccessNotice(res.message || 'Password updated. Sign in once approved by your Admin.');
              setMode('login');
              return;
            }
            setAuth(res.token, res.user);
            navigate('/app', { replace: true });
          }
        } else {
          const res = await apiFetch<{
            token?: string;
            user?: any;
            newRecoveryCode?: string;
            pendingApproval?: boolean;
            message?: string;
          }>('/api/auth/recover-with-code', {
            method: 'POST',
            body: JSON.stringify({
              email,
              recoveryCode: recoveryCodeInput,
              newPassword,
            }),
          });
          if (res.pendingApproval || !res.token) {
            setPendingNotice(res.message || 'Password updated! Wait for Admin approval before signing in.');
            setMode('login');
            return;
          }
          setAuth(res.token, res.user);
          if (res.newRecoveryCode) {
            setIssuedRecoveryCode(res.newRecoveryCode);
          } else {
            navigate('/app');
          }
        }
        return;
      }

      if (mode === 'reset') {
        const res = await apiFetch<{
          token?: string;
          user?: any;
          pendingApproval?: boolean;
          message?: string;
        }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            token: urlResetToken,
            newPassword,
          }),
        });
        if (res.pendingApproval || !res.token) {
          setSuccessNotice(res.message || 'Password updated. Sign in once approved by your Admin.');
          setMode('login');
          return;
        }
        setAuth(res.token, res.user);
        navigate('/app', { replace: true });
        return;
      }

      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body =
        mode === 'signup'
          ? signupFlow === 'create_org'
            ? {
                signupMode: 'create_org',
                organizationName: organizationName.trim(),
                name,
                email,
                password,
              }
            : {
                signupMode: 'join_org',
                organizationName: organizationName.trim() || undefined,
                name,
                team,
                requestedRole,
                email,
                password,
                ...(inviteCode.trim() ? { inviteCode: inviteCode.trim().toUpperCase() } : {}),
              }
          : { email, password };

      const data = await apiFetch<{
        token?: string;
        user: any;
        recoveryCode?: string;
        pendingApproval?: boolean;
        message?: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      if (data.pendingApproval || !data.token) {
        setPendingNotice(
          data.message ||
            `Join request sent to "${organizationName || 'your organization'}" (${team} cluster). You can sign in once approved by your Admin.`
        );
        setMode('login');
        return;
      }

      setAuth(data.token, data.user);
      if (data.recoveryCode) {
        setIssuedRecoveryCode(data.recoveryCode);
      } else {
        navigate('/app');
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  // One-time Backup Recovery Code screen shown right after signup or backup-code reset
  if (issuedRecoveryCode) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col justify-center items-center px-4 py-10 relative">
        <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-zinc-950/95 p-8 shadow-2xl space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">Save your Backup Recovery Code</h1>
              <p className="text-xs text-zinc-400">Keep this handy if you ever need instant account recovery.</p>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-zinc-900 p-4 flex items-center justify-between gap-3">
            <span className="font-mono text-base font-bold tracking-wider text-emerald-300">
              {issuedRecoveryCode}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(issuedRecoveryCode);
                setCopiedCode(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/app', { replace: true })}
            className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 py-2.5 text-sm font-semibold text-white hover:opacity-95 transition"
          >
            Continue to OneStop Workspace
          </button>
        </div>
      </div>
    );
  }

  // First-time Google OAuth organization setup step
  if (googleSetupToken) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col justify-center items-center px-4 py-10 relative">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-950/90 p-8 shadow-2xl space-y-5">
          <div className="flex items-center gap-2.5">
            <GoogleMark />
            <h1 className="text-lg font-semibold text-white">Finish Google Workspace Setup</h1>
          </div>
          <p className="text-xs text-zinc-400">
            Create your organization (Admin across all clusters) or request to join an existing one.
          </p>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-zinc-900/80 p-1 text-xs">
            <button
              type="button"
              onClick={() => switchSignupFlow('create_org')}
              className={`rounded-lg py-2 font-medium ${
                signupFlow === 'create_org'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400'
              }`}
            >
              Create your organization
            </button>
            <button
              type="button"
              onClick={() => switchSignupFlow('join_org')}
              className={`rounded-lg py-2 font-medium ${
                signupFlow === 'join_org'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400'
              }`}
            >
              Join an organization
            </button>
          </div>

          <form onSubmit={handleGoogleSetupComplete} className="space-y-4">
            {signupFlow === 'join_org' && (
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Invite Code <span className="text-zinc-500">(optional — pre-approved)</span>
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="e.g. ENG-7F2A1C"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-sm text-white uppercase focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {(signupFlow === 'create_org' || !inviteCode.trim()) && (
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="e.g. Acme Engineering"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {signupFlow === 'create_org' ? (
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-indigo-200">
                  <span>Assigned Role</span>
                  <span className="font-mono font-semibold text-white">ADMIN · All Teams</span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Default teams included in your organization:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTeams.map((t) => (
                    <span
                      key={t}
                      className="rounded border border-white/10 bg-zinc-900/90 px-2 py-0.5 text-[10.5px] text-zinc-200"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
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
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Role</label>
                  <select
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value as any)}
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="STAFF">Staff</option>
                    <option value="TEAM_LEAD">Team Lead</option>
                    <option value="MANAGER">Manager</option>
                    <option value="ADMIN">Admin</option>
                    <option value="EXTERNAL">External</option>
                  </select>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {loading
                ? 'Setting up...'
                : signupFlow === 'create_org'
                ? 'Create Organization & Sign In'
                : inviteCode.trim()
                ? 'Redeem Invite & Sign In'
                : 'Submit Join Request'}
            </button>
          </form>
        </div>
      </div>
    );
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
              : mode === 'forgot'
              ? 'Forgot Password'
              : mode === 'reset'
              ? 'Set a new password'
              : 'Sign in to OneStop'}
          </h1>
        </div>
        <p className="text-xs text-zinc-400 mb-5 flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>
            {mode === 'signup'
              ? signupFlow === 'create_org'
                ? 'Get full Admin access across all default team clusters right away.'
                : 'Use an Invite Code for instant entry, or send a join request for your Admin to approve.'
              : mode === 'forgot'
              ? 'Send a 6-digit verification code to your email, or use a Backup Recovery Code.'
              : mode === 'reset'
              ? 'Choose a new password to immediately access your workspace.'
              : 'Sign in directly with email & password or Continue with Google.'}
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
              Create your org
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
              Join an org
            </button>
          </div>
        )}

        {mode === 'forgot' && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-zinc-900/80 p-1 mb-5 text-xs">
            <button
              type="button"
              onClick={() => {
                setRecoveryMethod('email');
                clearBanners();
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
                recoveryMethod === 'email'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Email 6-Digit Code
            </button>
            <button
              type="button"
              onClick={() => {
                setRecoveryMethod('code');
                clearBanners();
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-medium transition ${
                recoveryMethod === 'code'
                  ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Backup Code
            </button>
          </div>
        )}

        {pendingNotice && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 flex items-start gap-2">
            <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{pendingNotice}</span>
          </div>
        )}

        {successNotice && (
          <div className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200 space-y-1.5">
            <div>{successNotice}</div>
            {devOtpCode && (
              <div className="font-mono text-sm font-bold text-emerald-300 tracking-widest">
                Dev Verification Code: {devOtpCode}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && signupFlow === 'create_org' && (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="e.g. Acme Engineering"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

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

              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-indigo-200">
                  <span>Assigned Role</span>
                  <span className="font-mono font-semibold text-white">ADMIN · All Organization Teams</span>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Default teams included inside your organization (chooseable when teammates join):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTeams.map((t) => (
                    <span
                      key={t}
                      className="rounded border border-white/10 bg-zinc-900/90 px-2 py-0.5 text-[10.5px] text-zinc-200"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {mode === 'signup' && signupFlow === 'join_org' && (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Invite Code <span className="text-zinc-500">(optional — pre-approved)</span>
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
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  required={!inviteInfo}
                  readOnly={Boolean(inviteInfo?.organizationName)}
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Existing organization name"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white read-only:opacity-70 focus:border-indigo-500 focus:outline-none"
                />
              </div>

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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Team Cluster</label>
                  <select
                    disabled={Boolean(inviteInfo)}
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-70 focus:border-indigo-500 focus:outline-none"
                  >
                    {availableTeams.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1">Role</label>
                  <select
                    disabled={Boolean(inviteInfo)}
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value as any)}
                    className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-70 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="STAFF">Staff</option>
                    <option value="TEAM_LEAD">Team Lead</option>
                    <option value="MANAGER">Manager</option>
                    <option value="ADMIN">Admin</option>
                    <option value="EXTERNAL">External</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-zinc-400">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchAuthMode('forgot')}
                    className="text-[11px] text-indigo-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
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
          )}

          {mode === 'forgot' && recoveryMethod === 'email' && otpSent && (
            <>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-zinc-400">
                    6-Digit Email Code
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      clearBanners();
                    }}
                    className="text-[11px] text-indigo-400 hover:underline"
                  >
                    Resend code
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={emailOtpInput}
                  onChange={(e) => setEmailOtpInput(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-sm text-white tracking-widest focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {mode === 'forgot' && recoveryMethod === 'code' && (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">
                  Backup Recovery Code
                </label>
                <input
                  type="text"
                  required
                  value={recoveryCodeInput}
                  onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                  placeholder="XXXX-XXXX-XXXX"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 font-mono text-sm text-white uppercase focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {mode === 'reset' && (
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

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
                : 'Submit Join Request'
              : mode === 'forgot'
              ? recoveryMethod === 'email'
                ? otpSent
                  ? 'Verify Code & Reset Password'
                  : 'Send 6-Digit Code to Email'
                : 'Reset Password & Sign In'
              : mode === 'reset'
              ? 'Save Password & Sign In'
              : 'Sign In'}
          </button>
        </form>

        {(mode === 'login' || mode === 'signup') && (
          <>
            <div className="my-4 flex items-center gap-3 text-[11px] text-zinc-500">
              <div className="h-px flex-1 bg-white/10" />
              <span>OR</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-2.5 rounded-lg border border-white/15 bg-zinc-900 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 transition disabled:opacity-50"
            >
              <GoogleMark />
              <span>Continue with Google</span>
            </button>
          </>
        )}

        <div className="mt-6 text-center text-xs text-zinc-400 space-y-1.5">
          {mode === 'signup' ? (
            <div>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchAuthMode('login')}
                className="text-indigo-400 hover:underline"
              >
                Sign in
              </button>
            </div>
          ) : mode === 'forgot' || mode === 'reset' ? (
            <div>
              Remembered your password?{' '}
              <button
                type="button"
                onClick={() => switchAuthMode('login')}
                className="text-indigo-400 hover:underline"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <div>
              New here?{' '}
              <button
                type="button"
                onClick={() => switchAuthMode('signup')}
                className="text-indigo-400 hover:underline"
              >
                Create or join an organization
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
