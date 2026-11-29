import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AppRoleSchema } from '@nexus/shared';
import { prisma } from '../lib/prisma';
import { env, resolveRequestOrigin } from '../lib/env';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, signAuthToken } from '../middleware/auth';
import {
  authRateFirewall,
  clearFailedLoginAttempts,
  getClientIp,
  isEmailLocked,
  payloadFirewall,
  recordFailedLoginAttempt,
  recordSecurityEvent,
} from '../middleware/firewall';
import {
  buildGoogleSsoUrl,
  consumeEmailOtpCode,
  consumePasswordResetToken,
  createEmailOtpResetCode,
  exchangeGoogleSsoProfile,
  generateBackupRecoveryCode,
  hashSecretToken,
  isEmailDeliveryConfigured,
  isGoogleLoginConfigured,
  normalizeRecoveryCode,
  sendPasswordResetEmail,
  signGoogleSetupToken,
  signSsoExchangeCode,
  verifyGoogleSetupToken,
  verifyGoogleSsoState,
  verifySsoExchangeCode,
} from '../services/authRecovery';

export const authRouter = Router();

authRouter.use(payloadFirewall);

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  signupMode: z.enum(['create_org', 'join_org']).optional(),
  organizationName: z.string().trim().optional(),
  team: z.string().optional(),
  requestedRole: AppRoleSchema.optional(),
  inviteCode: z.string().optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function toOrgSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function safeUserSelect() {
  return {
    id: true,
    email: true,
    name: true,
    appRole: true,
    accountStatus: true,
    organizationId: true,
    organizationName: true,
    team: true,
    supervisedTeams: true,
    personId: true,
    tokenVersion: true,
    authProvider: true,
  } as const;
}

function buildJwtForUser(user: {
  id: string;
  email: string;
  name: string;
  appRole: string;
  organizationId: string | null;
  organizationName: string | null;
  team: string | null;
  supervisedTeams: string[];
  personId: string | null;
  tokenVersion: number;
}) {
  return signAuthToken({
    userId: user.id,
    email: user.email,
    name: user.name,
    appRole: user.appRole as any,
    organizationId: user.organizationId,
    organizationName: user.organizationName,
    team: user.team,
    supervisedTeams: user.supervisedTeams,
    personId: user.personId,
    tokenVersion: user.tokenVersion,
  });
}

function getApiCallbackOrigin(req: {
  headers: Parameters<typeof resolveRequestOrigin>[0];
  protocol?: string;
}): string {
  const origin = resolveRequestOrigin(
    req.headers,
    env.NODE_ENV === 'production' ? 'https' : req.protocol || 'http'
  );
  return origin || `http://localhost:${env.PORT}`;
}

function getFrontendOrigin(req: {
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
}): string {
  const qOrigin = typeof req.query?.frontendOrigin === 'string' ? req.query.frontendOrigin.trim() : '';
  if (qOrigin.startsWith('http://') || qOrigin.startsWith('https://')) {
    return qOrigin.replace(/\/+$/, '');
  }
  const hdrOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (hdrOrigin.startsWith('http://') || hdrOrigin.startsWith('https://')) {
    return hdrOrigin.replace(/\/+$/, '');
  }
  return resolveRequestOrigin(req.headers, env.NODE_ENV === 'production' ? 'https' : 'http') || env.FRONTEND_URL;
}

const BASELINE_TEAMS = [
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
];

async function getAllOrgClusterNames(): Promise<string[]> {
  const [orgTeams, empTeams] = await Promise.all([
    prisma.orgTeam.findMany({ orderBy: { name: 'asc' } }),
    prisma.rippleEmployee.findMany({ select: { team: true }, distinct: ['team'] }),
  ]);
  const merged = new Set<string>(BASELINE_TEAMS);
  for (const t of orgTeams) merged.add(t.name);
  for (const e of empTeams) if (e.team) merged.add(e.team);
  return Array.from(merged).sort();
}

authRouter.get('/providers', (_req, res) => {
  res.json({
    googleEnabled: isGoogleLoginConfigured(),
    emailDeliveryEnabled: isEmailDeliveryConfigured(),
    backupRecoveryEnabled: true,
  });
});

authRouter.get(
  '/teams',
  asyncHandler(async (_req, res) => {
    const [orgTeams, teams] = await Promise.all([
      prisma.orgTeam.findMany({ orderBy: { name: 'asc' } }),
      getAllOrgClusterNames(),
    ]);
    res.json({ teams, orgTeams });
  })
);

authRouter.get(
  '/invite-preview/:code',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const invite = await prisma.workspaceInvite.findUnique({ where: { code } });
    if (!invite || invite.revoked || invite.usedAt || invite.expiresAt < new Date()) {
      res.status(404).json({ error: 'Invite code is invalid, already used, or expired.' });
      return;
    }
    res.json({
      code: invite.code,
      email: invite.email,
      team: invite.team,
      organizationId: invite.organizationId,
      organizationName: invite.organizationName,
      appRole: invite.appRole,
      personId: invite.personId,
      createdByName: invite.createdByName,
      expiresAt: invite.expiresAt,
    });
  })
);

authRouter.post(
  '/signup',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = SignupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const {
      password,
      name,
      signupMode,
      organizationName,
      team,
      requestedRole,
      inviteCode,
    } = parsed.data;
    const email = parsed.data.email.trim().toLowerCase();
    const ip = getClientIp(req);

    // Block duplicate credentials (same email already exists)
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({
        error: 'An account already exists with this email. Sign in or click "Forgot password" to reset it.',
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const recovery = generateBackupRecoveryCode();

    // Path 1: Pre-approved Invite Code (grants instant active entry into the invited org/team/role)
    if (inviteCode && inviteCode.trim()) {
      const normalizedCode = inviteCode.trim().toUpperCase();
      const invite = await prisma.workspaceInvite.findUnique({ where: { code: normalizedCode } });
      if (!invite || invite.revoked || invite.usedAt || invite.expiresAt < new Date()) {
        res.status(400).json({ error: 'Invite code is invalid, already used, or expired.' });
        return;
      }
      if (invite.email && invite.email.toLowerCase() !== email) {
        res.status(403).json({ error: 'This invite code was issued for a different email address.' });
        return;
      }

      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            passwordHash,
            recoveryCodeHash: recovery.hash,
            authProvider: 'LOCAL',
            name: name.trim(),
            organizationId: invite.organizationId,
            organizationName: invite.organizationName,
            team: invite.team,
            appRole: invite.appRole,
            requestedRole: invite.appRole,
            accountStatus: 'ACTIVE',
            personId: invite.personId,
            invitedById: invite.createdById,
            approvedById: invite.createdById,
          },
          select: safeUserSelect(),
        });

        await tx.workspaceInvite.update({
          where: { id: invite.id },
          data: { usedById: created.id, usedAt: new Date() },
        });

        return created;
      });

      void recordSecurityEvent({
        organizationId: user.organizationId,
        eventType: 'INVITE_REDEEMED',
        actorEmail: user.email,
        actorRole: user.appRole,
        team: user.team,
        ipAddress: ip,
        severity: 'INFO',
        detail: `Activated via invite ${normalizedCode} (${invite.organizationName || 'Workspace'} · ${invite.team} · ${invite.appRole})`,
      });

      const token = buildJwtForUser(user);
      res.status(201).json({
        user,
        token,
        recoveryCode: recovery.displayCode,
        pendingApproval: false,
      });
      return;
    }

    const userCount = await prisma.user.count();
    const cleanedOrgName = (organizationName || '').trim();
    const resolvedMode: 'create_org' | 'join_org' =
      signupMode ?? (cleanedOrgName || userCount === 0 ? 'create_org' : 'join_org');

    // Path 2: Create your organization -> Creator becomes ACTIVE ADMIN with full access across all default clusters
    if (resolvedMode === 'create_org') {
      const orgLabel = cleanedOrgName || `${name.trim()}'s Organization`;
      const slug = toOrgSlug(orgLabel);
      if (!slug) {
        res.status(400).json({ error: 'Please enter a valid Organization Name.' });
        return;
      }

      const existingOrg = await prisma.organization.findUnique({ where: { slug } });
      if (existingOrg) {
        res.status(409).json({
          error: `Organization "${existingOrg.name}" already exists. Choose "Join an organization" to request access, or pick a different Organization Name.`,
        });
        return;
      }

      const allClusters = await getAllOrgClusterNames();
      await prisma.orgTeam.createMany({
        data: allClusters.map((clusterName) => ({ name: clusterName })),
        skipDuplicates: true,
      });
      const user = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: orgLabel, slug, requireApproval: true },
        });
        return tx.user.create({
          data: {
            email,
            passwordHash,
            recoveryCodeHash: recovery.hash,
            authProvider: 'LOCAL',
            name: name.trim(),
            organizationId: org.id,
            organizationName: org.name,
            team: null,
            supervisedTeams: allClusters,
            appRole: 'ADMIN',
            requestedRole: 'ADMIN',
            accountStatus: 'ACTIVE',
          },
          select: safeUserSelect(),
        });
      });

      void recordSecurityEvent({
        organizationId: user.organizationId,
        eventType: 'ORG_CREATED',
        actorEmail: user.email,
        actorRole: 'ADMIN',
        team: null,
        ipAddress: ip,
        severity: 'INFO',
        detail: `Created organization "${user.organizationName}" with Admin ${user.email} overseeing ${allClusters.length} clusters`,
      });

      const token = buildJwtForUser(user);
      res.status(201).json({
        user,
        token,
        recoveryCode: recovery.displayCode,
        pendingApproval: false,
      });
      return;
    }

    // Path 3: Join an existing organization -> queued as PENDING for Admin approval under Cluster Approvals
    if (!cleanedOrgName) {
      res.status(400).json({
        error: 'Enter the Organization Name to join, redeem an Invite Code, or switch to "Create your organization".',
      });
      return;
    }

    const targetSlug = toOrgSlug(cleanedOrgName);
    const org = await prisma.organization.findFirst({
      where: {
        OR: [{ slug: targetSlug }, { name: { equals: cleanedOrgName, mode: 'insensitive' } }],
      },
    });

    if (!org) {
      res.status(404).json({
        error: `No organization found matching "${cleanedOrgName}". Check the spelling, or switch to "Create your organization".`,
      });
      return;
    }

    const safeReqRole = requestedRole ?? 'STAFF';
    const targetTeam = team || 'Product';

    // Only keep unapproved joiners active if org explicitly turned off approval AND asked for standard access
    const activateImmediately = !org.requireApproval && (safeReqRole === 'STAFF' || safeReqRole === 'EXTERNAL');

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        recoveryCodeHash: recovery.hash,
        authProvider: 'LOCAL',
        name: name.trim(),
        organizationId: org.id,
        organizationName: org.name,
        team: targetTeam,
        appRole: safeReqRole === 'EXTERNAL' ? 'EXTERNAL' : 'STAFF',
        requestedRole: safeReqRole,
        accountStatus: activateImmediately ? 'ACTIVE' : 'PENDING',
      },
      select: safeUserSelect(),
    });

    if (activateImmediately) {
      void recordSecurityEvent({
        organizationId: org.id,
        eventType: 'MEMBER_JOINED',
        actorEmail: user.email,
        actorRole: user.appRole,
        team: targetTeam,
        ipAddress: ip,
        severity: 'INFO',
        detail: `${user.email} joined "${org.name}" (${targetTeam} cluster)`,
      });

      const token = buildJwtForUser(user);
      res.status(201).json({
        user,
        token,
        recoveryCode: recovery.displayCode,
        pendingApproval: false,
      });
      return;
    }

    void recordSecurityEvent({
      organizationId: org.id,
      eventType: 'SIGNUP_PENDING',
      actorEmail: user.email,
      actorRole: safeReqRole,
      team: targetTeam,
      ipAddress: ip,
      severity: 'INFO',
      detail: `Join request queued for "${org.name}" (${targetTeam} cluster · requested role: ${safeReqRole})`,
    });

    res.status(201).json({
      pendingApproval: true,
      user,
      recoveryCode: recovery.displayCode,
      message: `Join request sent to "${org.name}" (${targetTeam} · ${safeReqRole}). You can sign in once the Admin of "${org.name}" approves it under Access Control, Team Hierarchy & Firewall → Cluster Approvals.`,
    });
  })
);

authRouter.post(
  '/login',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const { password } = parsed.data;
    const ip = getClientIp(req);

    const lock = isEmailLocked(email);
    if (lock.locked) {
      res.status(429).json({
        error: `Too many wrong password attempts. Try again in ${lock.retryAfterSec}s, or click "Forgot password" to get a verification code.`,
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      recordFailedLoginAttempt(email, ip, null);
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    if (!user.passwordHash) {
      res.status(400).json({
        error:
          'This account uses Google Sign-In. Click "Continue with Google" or use "Forgot password" to set a password.',
      });
      return;
    }

    if (!(await bcrypt.compare(password, user.passwordHash))) {
      const count = recordFailedLoginAttempt(email, ip, user.organizationId);
      res.status(401).json({
        error:
          count >= 10
            ? 'Invalid email or password. Sign-ins paused for 30s — click "Forgot password" to recover access.'
            : 'Invalid email or password',
      });
      return;
    }

    clearFailedLoginAttempts(email);

    if (user.accountStatus === 'PENDING') {
      const orgLabel = user.organizationName || 'your organization';
      void recordSecurityEvent({
        organizationId: user.organizationId,
        eventType: 'LOGIN_BLOCKED_PENDING',
        actorEmail: user.email,
        team: user.team,
        ipAddress: ip,
        severity: 'INFO',
        detail: `Pending join request checked sign-in (${orgLabel} · ${user.team} cluster)`,
      });
      res.status(403).json({
        error: `Your request to join "${orgLabel}" (${user.team || 'Team'} cluster) is waiting for Admin approval inside Access Control, Team Hierarchy & Firewall → Cluster Approvals.`,
        accountStatus: 'PENDING',
      });
      return;
    }

    if (user.accountStatus !== 'ACTIVE') {
      void recordSecurityEvent({
        organizationId: user.organizationId,
        eventType: 'FIREWALL_BLOCKED',
        actorEmail: user.email,
        actorRole: user.appRole,
        ipAddress: ip,
        severity: 'WARN',
        detail: `Blocked login from ${user.accountStatus} account`,
      });
      res.status(403).json({
        error: `Account access is ${user.accountStatus.toLowerCase()}. Contact your organization Admin.`,
        accountStatus: user.accountStatus,
      });
      return;
    }

    void recordSecurityEvent({
      organizationId: user.organizationId,
      eventType: 'LOGIN_SUCCESS',
      actorEmail: user.email,
      actorRole: user.appRole,
      team: user.team,
      ipAddress: ip,
      severity: 'INFO',
      detail: 'Authenticated session issued',
    });

    const token = buildJwtForUser(user);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        appRole: user.appRole,
        accountStatus: user.accountStatus,
        organizationId: user.organizationId,
        organizationName: user.organizationName,
        team: user.team,
        supervisedTeams: user.supervisedTeams,
        personId: user.personId,
        authProvider: user.authProvider,
      },
      token,
    });
  })
);

// --- CREDENTIAL RECOVERY (6-Digit Email Code + Reset Token + Backup Recovery Code) ---

authRouter.post(
  '/forgot-password',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const ip = getClientIp(req);
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      res.json({
        ok: true,
        delivery: isEmailDeliveryConfigured() ? 'email' : 'none',
        message: 'If an account matches that email, a 6-digit verification code has been prepared.',
      });
      return;
    }

    const { otpCode } = await createEmailOtpResetCode(user.id, 15);
    let sent = false;
    let sendError: string | null = null;
    try {
      sent = await sendPasswordResetEmail({
        to: user.email,
        userName: user.name,
        otpCode,
      });
    } catch (err: any) {
      sendError = err?.message || 'Email delivery failed';
    }

    void recordSecurityEvent({
      organizationId: user.organizationId,
      eventType: 'PASSWORD_RESET_REQUESTED',
      actorEmail: user.email,
      actorRole: user.appRole,
      ipAddress: ip,
      severity: 'INFO',
      detail: sent
        ? 'Sent 6-digit password recovery code to email'
        : `Generated 6-digit recovery code (${sendError || 'email provider not configured'})`,
    });

    if (sent) {
      res.json({
        ok: true,
        delivery: 'email',
        message: `Sent a 6-digit verification code to ${user.email} (valid for 15 minutes).`,
      });
      return;
    }

    if (env.NODE_ENV !== 'production') {
      res.json({
        ok: true,
        delivery: 'dev_preview',
        devOtpCode: otpCode,
        message: `Local dev mode (no SMTP/Resend key set): your 6-digit verification code is below.`,
      });
      return;
    }

    res.json({
      ok: true,
      delivery: 'manual',
      message:
        'Email delivery is not configured on this server yet (set RESEND_API_KEY or SMTP_*). You can still recover immediately using your Backup Recovery Code, "Continue with Google", or a reset link from your Org Admin.',
    });
  })
);

authRouter.post(
  '/reset-password',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        email: z.string().email().optional(),
        code: z.string().min(4).optional(),
        token: z.string().min(10).optional(),
        newPassword: z.string().min(6),
      })
      .refine((d) => Boolean(d.token || (d.email && d.code)), {
        message: 'Provide your email + 6-digit verification code (or reset token).',
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    let tokenRecord: { id: string; userId: string } | null = null;
    if (parsed.data.token) {
      tokenRecord = await consumePasswordResetToken(parsed.data.token);
    } else if (parsed.data.email && parsed.data.code) {
      const targetUser = await prisma.user.findUnique({
        where: { email: parsed.data.email.trim().toLowerCase() },
        select: { id: true },
      });
      if (targetUser) {
        tokenRecord = await consumeEmailOtpCode(targetUser.id, parsed.data.code);
      }
    }

    if (!tokenRecord) {
      res.status(400).json({ error: 'Verification code or reset link is invalid or expired.' });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
    const updatedUser = await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });
      return tx.user.update({
        where: { id: tokenRecord.userId },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
        select: safeUserSelect(),
      });
    });

    clearFailedLoginAttempts(updatedUser.email);
    void recordSecurityEvent({
      organizationId: updatedUser.organizationId,
      eventType: 'PASSWORD_RESET_COMPLETED',
      actorEmail: updatedUser.email,
      actorRole: updatedUser.appRole,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: 'Password reset via verification code/link',
    });

    if (updatedUser.accountStatus !== 'ACTIVE') {
      res.json({
        ok: true,
        pendingApproval: true,
        message: 'Password updated! Wait for Admin approval before signing in.',
      });
      return;
    }

    const jwtToken = buildJwtForUser(updatedUser);
    res.json({ ok: true, user: updatedUser, token: jwtToken });
  })
);

authRouter.post(
  '/recover-with-code',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        recoveryCode: z.string().min(8),
        newPassword: z.string().min(6),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    const submittedHash = hashSecretToken(normalizeRecoveryCode(parsed.data.recoveryCode));

    if (!user || !user.recoveryCodeHash || user.recoveryCodeHash !== submittedHash) {
      recordFailedLoginAttempt(email, getClientIp(req), user?.organizationId);
      res.status(401).json({ error: 'Invalid email or backup recovery code.' });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
    const nextRecovery = generateBackupRecoveryCode();

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        recoveryCodeHash: nextRecovery.hash,
        tokenVersion: { increment: 1 },
      },
      select: safeUserSelect(),
    });

    clearFailedLoginAttempts(updated.email);
    void recordSecurityEvent({
      organizationId: updated.organizationId,
      eventType: 'PASSWORD_RECOVERED_BY_CODE',
      actorEmail: updated.email,
      actorRole: updated.appRole,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: 'Password recovered and backup recovery code rotated',
    });

    if (updated.accountStatus !== 'ACTIVE') {
      res.json({
        ok: true,
        pendingApproval: true,
        newRecoveryCode: nextRecovery.displayCode,
        message: 'Password updated! Your account is still awaiting Admin approval.',
      });
      return;
    }

    const token = buildJwtForUser(updated);
    res.json({
      ok: true,
      user: updated,
      token,
      newRecoveryCode: nextRecovery.displayCode,
    });
  })
);

authRouter.post(
  '/recovery-code/regenerate',
  requireAuth,
  asyncHandler(async (req, res) => {
    const nextRecovery = generateBackupRecoveryCode();
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: { recoveryCodeHash: nextRecovery.hash },
    });
    void recordSecurityEvent({
      organizationId: req.user!.organizationId ?? null,
      eventType: 'RECOVERY_CODE_ROTATED',
      actorEmail: req.user!.email,
      actorRole: req.user!.appRole,
      ipAddress: getClientIp(req),
      severity: 'INFO',
      detail: 'Generated new backup recovery code',
    });
    res.json({ recoveryCode: nextRecovery.displayCode });
  })
);

// --- GOOGLE OAUTH2 SIGN-IN / SIGN-UP ---

authRouter.get(
  '/google/url',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    if (!isGoogleLoginConfigured()) {
      res.status(400).json({
        error:
          'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your server environment variables.',
      });
      return;
    }

    const apiOrigin = getApiCallbackOrigin(req);
    const frontendOrigin = getFrontendOrigin(req);
    const redirectUri = process.env.GOOGLE_AUTH_REDIRECT_URI || `${apiOrigin}/api/auth/google/callback`;

    const signupMode =
      req.query.signupMode === 'create_org' || req.query.signupMode === 'join_org'
        ? req.query.signupMode
        : undefined;
    const organizationName =
      typeof req.query.organizationName === 'string' ? req.query.organizationName.trim() : undefined;
    const team = typeof req.query.team === 'string' ? req.query.team.trim() : undefined;
    const inviteCode =
      typeof req.query.inviteCode === 'string' ? req.query.inviteCode.trim().toUpperCase() : undefined;

    const url = buildGoogleSsoUrl({
      redirectUri,
      frontendOrigin,
      signupMode,
      organizationName,
      team,
      inviteCode,
    });
    res.json({ url, redirectUri });
  })
);

authRouter.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const rawCode = String(req.query.code || '');
    const rawState = String(req.query.state || '');
    let fallbackOrigin = env.FRONTEND_URL;

    if (!rawCode || !rawState) {
      res.redirect(`${fallbackOrigin}/auth?sso_error=${encodeURIComponent('Google sign-in was cancelled.')}`);
      return;
    }

    try {
      const state = verifyGoogleSsoState(rawState);
      fallbackOrigin = state.frontendOrigin;

      const profile = await exchangeGoogleSsoProfile(rawCode, state.redirectUri);
      if (!profile.emailVerified) {
        res.redirect(
          `${fallbackOrigin}/auth?sso_error=${encodeURIComponent('Please verify your Google email address first.')}`
        );
        return;
      }

      let user = await prisma.user.findFirst({
        where: {
          OR: [...(profile.sub ? [{ googleSub: profile.sub }] : []), { email: profile.email }],
        },
        select: safeUserSelect(),
      });

      if (user) {
        if (profile.sub) {
          await prisma.user.update({
            where: { id: user.id },
            data: { googleSub: profile.sub },
          });
        }
        if (user.accountStatus !== 'ACTIVE') {
          res.redirect(
            `${fallbackOrigin}/auth?sso_error=${encodeURIComponent(
              `Your account status is ${user.accountStatus.toLowerCase()}. Wait for Admin approval or contact your organization Admin.`
            )}`
          );
          return;
        }
        const ssoCode = signSsoExchangeCode(user.id);
        res.redirect(`${fallbackOrigin}/auth?sso_code=${encodeURIComponent(ssoCode)}`);
        return;
      }

      // Brand-new Google user with Invite Code
      if (state.inviteCode) {
        const invite = await prisma.workspaceInvite.findUnique({ where: { code: state.inviteCode } });
        if (
          invite &&
          !invite.revoked &&
          !invite.usedAt &&
          invite.expiresAt >= new Date() &&
          (!invite.email || invite.email.toLowerCase() === profile.email)
        ) {
          const recovery = generateBackupRecoveryCode();
          user = await prisma.$transaction(async (tx) => {
            const created = await tx.user.create({
              data: {
                email: profile.email,
                googleSub: profile.sub || null,
                authProvider: 'GOOGLE',
                recoveryCodeHash: recovery.hash,
                name: profile.name,
                organizationId: invite.organizationId,
                organizationName: invite.organizationName,
                team: invite.team,
                appRole: invite.appRole,
                requestedRole: invite.appRole,
                accountStatus: 'ACTIVE',
                personId: invite.personId,
                invitedById: invite.createdById,
                approvedById: invite.createdById,
              },
              select: safeUserSelect(),
            });
            await tx.workspaceInvite.update({
              where: { id: invite.id },
              data: { usedById: created.id, usedAt: new Date() },
            });
            return created;
          });

          const ssoCode = signSsoExchangeCode(user.id);
          res.redirect(`${fallbackOrigin}/auth?sso_code=${encodeURIComponent(ssoCode)}`);
          return;
        }
      }

      // Brand-new Google user creating an org inline
      if (state.organizationName && state.signupMode === 'create_org') {
        const slug = toOrgSlug(state.organizationName);
        if (slug) {
          const existingOrg = await prisma.organization.findUnique({ where: { slug } });
          if (!existingOrg) {
            const allClusters = await getAllOrgClusterNames();
            await prisma.orgTeam.createMany({
              data: allClusters.map((clusterName) => ({ name: clusterName })),
              skipDuplicates: true,
            });
            const recovery = generateBackupRecoveryCode();
            user = await prisma.$transaction(async (tx) => {
              const org = await tx.organization.create({
                data: { name: state.organizationName!, slug, requireApproval: true },
              });
              return tx.user.create({
                data: {
                  email: profile.email,
                  googleSub: profile.sub || null,
                  authProvider: 'GOOGLE',
                  recoveryCodeHash: recovery.hash,
                  name: profile.name,
                  organizationId: org.id,
                  organizationName: org.name,
                  team: null,
                  supervisedTeams: allClusters,
                  appRole: 'ADMIN',
                  requestedRole: 'ADMIN',
                  accountStatus: 'ACTIVE',
                },
                select: safeUserSelect(),
              });
            });
            const ssoCode = signSsoExchangeCode(user.id);
            res.redirect(`${fallbackOrigin}/auth?sso_code=${encodeURIComponent(ssoCode)}`);
            return;
          }
        }
      }

      // Otherwise send user to 1-step Create or Join Organization screen
      const setupToken = signGoogleSetupToken({
        sub: profile.sub || profile.email,
        email: profile.email,
        name: profile.name,
      });
      res.redirect(`${fallbackOrigin}/auth?google_setup=${encodeURIComponent(setupToken)}`);
    } catch (err: any) {
      res.redirect(
        `${fallbackOrigin}/auth?sso_error=${encodeURIComponent(err?.message || 'Google sign-in failed')}`
      );
    }
  })
);

authRouter.post(
  '/google/exchange',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = z.object({ code: z.string().min(10) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sign-in code' });
      return;
    }
    const { userId } = verifySsoExchangeCode(parsed.data.code);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: safeUserSelect(),
    });
    if (!user || user.accountStatus !== 'ACTIVE') {
      res.status(403).json({ error: 'Account unavailable or awaiting approval.' });
      return;
    }
    const token = buildJwtForUser(user);
    res.json({ user, token });
  })
);

authRouter.post(
  '/google/complete',
  authRateFirewall,
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        setupToken: z.string().min(10),
        signupMode: z.enum(['create_org', 'join_org']).default('create_org'),
        organizationName: z.string().trim().optional(),
        team: z.string().default('Product'),
        requestedRole: AppRoleSchema.optional(),
        inviteCode: z.string().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const googleProfile = verifyGoogleSetupToken(parsed.data.setupToken);
    const existing = await prisma.user.findUnique({ where: { email: googleProfile.email } });
    if (existing) {
      if (existing.accountStatus !== 'ACTIVE') {
        res.status(403).json({ error: `Account access is ${existing.accountStatus.toLowerCase()}.` });
        return;
      }
      const token = buildJwtForUser(existing);
      res.json({ user: existing, token });
      return;
    }

    const recovery = generateBackupRecoveryCode();
    const { signupMode, organizationName, team, requestedRole, inviteCode } = parsed.data;

    if (inviteCode && inviteCode.trim()) {
      const code = inviteCode.trim().toUpperCase();
      const invite = await prisma.workspaceInvite.findUnique({ where: { code } });
      if (!invite || invite.revoked || invite.usedAt || invite.expiresAt < new Date()) {
        res.status(400).json({ error: 'Invite code is invalid, already used, or expired.' });
        return;
      }
      if (invite.email && invite.email.toLowerCase() !== googleProfile.email) {
        res.status(403).json({ error: 'This invite code was issued for another email address.' });
        return;
      }
      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: googleProfile.email,
            googleSub: googleProfile.sub,
            authProvider: 'GOOGLE',
            recoveryCodeHash: recovery.hash,
            name: googleProfile.name,
            organizationId: invite.organizationId,
            organizationName: invite.organizationName,
            team: invite.team,
            appRole: invite.appRole,
            requestedRole: invite.appRole,
            accountStatus: 'ACTIVE',
            personId: invite.personId,
            invitedById: invite.createdById,
            approvedById: invite.createdById,
          },
          select: safeUserSelect(),
        });
        await tx.workspaceInvite.update({
          where: { id: invite.id },
          data: { usedById: created.id, usedAt: new Date() },
        });
        return created;
      });
      res.status(201).json({
        user,
        token: buildJwtForUser(user),
        recoveryCode: recovery.displayCode,
      });
      return;
    }

    const cleanedOrg = (organizationName || '').trim();
    if (!cleanedOrg) {
      res.status(400).json({ error: 'Please enter your organization name.' });
      return;
    }
    const slug = toOrgSlug(cleanedOrg);
    if (!slug) {
      res.status(400).json({ error: 'Please enter a valid organization name.' });
      return;
    }

    if (signupMode === 'create_org') {
      const existingOrg = await prisma.organization.findUnique({ where: { slug } });
      if (existingOrg) {
        res.status(409).json({
          error: `Organization "${existingOrg.name}" already exists. Choose "Join an organization" or picked another name.`,
        });
        return;
      }
      const allClusters = await getAllOrgClusterNames();
      await prisma.orgTeam.createMany({
        data: allClusters.map((clusterName) => ({ name: clusterName })),
        skipDuplicates: true,
      });
      const user = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: cleanedOrg, slug, requireApproval: true },
        });
        return tx.user.create({
          data: {
            email: googleProfile.email,
            googleSub: googleProfile.sub,
            authProvider: 'GOOGLE',
            recoveryCodeHash: recovery.hash,
            name: googleProfile.name,
            organizationId: org.id,
            organizationName: org.name,
            team: null,
            supervisedTeams: allClusters,
            appRole: 'ADMIN',
            requestedRole: 'ADMIN',
            accountStatus: 'ACTIVE',
          },
          select: safeUserSelect(),
        });
      });
      res.status(201).json({
        user,
        token: buildJwtForUser(user),
        recoveryCode: recovery.displayCode,
      });
      return;
    }

    const org = await prisma.organization.findFirst({
      where: { OR: [{ slug }, { name: { equals: cleanedOrg, mode: 'insensitive' } }] },
    });
    if (!org) {
      res.status(404).json({
        error: `No organization found matching "${cleanedOrg}". Switch to "Create your organization" to create it.`,
      });
      return;
    }

    const safeReqRole = requestedRole ?? 'STAFF';
    const activateImmediately = !org.requireApproval && (safeReqRole === 'STAFF' || safeReqRole === 'EXTERNAL');

    const user = await prisma.user.create({
      data: {
        email: googleProfile.email,
        googleSub: googleProfile.sub,
        authProvider: 'GOOGLE',
        recoveryCodeHash: recovery.hash,
        name: googleProfile.name,
        organizationId: org.id,
        organizationName: org.name,
        team: team || 'Product',
        appRole: safeReqRole === 'EXTERNAL' ? 'EXTERNAL' : 'STAFF',
        requestedRole: safeReqRole,
        accountStatus: activateImmediately ? 'ACTIVE' : 'PENDING',
      },
      select: safeUserSelect(),
    });

    if (user.accountStatus === 'PENDING') {
      res.status(201).json({
        pendingApproval: true,
        user,
        recoveryCode: recovery.displayCode,
        message: `Join request sent to "${org.name}" (${team} cluster). Wait for Admin approval under Cluster Approvals.`,
      });
      return;
    }

    res.status(201).json({
      user,
      token: buildJwtForUser(user),
      recoveryCode: recovery.displayCode,
    });
  })
);

authRouter.get(
  '/users',
  requireAuth,
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: {
        accountStatus: 'ACTIVE',
        organizationId: req.user!.organizationId ?? null,
      },
      select: {
        id: true,
        email: true,
        name: true,
        appRole: true,
        team: true,
        personId: true,
      },
      orderBy: { name: 'asc' },
    });
    res.json({ users });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: safeUserSelect(),
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  })
);
