import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AppRoleSchema } from '@nexus/shared';
import { prisma } from '../lib/prisma';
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

export const authRouter = Router();

authRouter.use(payloadFirewall);

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  team: z.string().optional(),
  requestedRole: AppRoleSchema.optional(),
  inviteCode: z.string().optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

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

authRouter.get(
  '/teams',
  asyncHandler(async (_req, res) => {
    const [orgTeams, empTeams] = await Promise.all([
      prisma.orgTeam.findMany({ orderBy: { name: 'asc' } }),
      prisma.rippleEmployee.findMany({ select: { team: true }, distinct: ['team'] }),
    ]);
    const merged = new Set<string>(BASELINE_TEAMS);
    for (const t of orgTeams) merged.add(t.name);
    for (const e of empTeams) if (e.team) merged.add(e.team);
    res.json({ teams: Array.from(merged).sort(), orgTeams });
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
    const { password, name, team, requestedRole, inviteCode } = parsed.data;
    const email = parsed.data.email.trim().toLowerCase();
    const ip = getClientIp(req);

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: 'Account already exists with this email' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Path 1: Pre-approved Invite Code issued by Admin, Team Manager, or Team Lead
    if (inviteCode && inviteCode.trim()) {
      const normalizedCode = inviteCode.trim().toUpperCase();
      const invite = await prisma.workspaceInvite.findUnique({ where: { code: normalizedCode } });
      if (!invite || invite.revoked || invite.usedAt || invite.expiresAt < new Date()) {
        void recordSecurityEvent({
          eventType: 'FIREWALL_BLOCKED',
          actorEmail: email,
          ipAddress: ip,
          severity: 'WARN',
          detail: `Invalid/expired invite code attempted: ${normalizedCode}`,
        });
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
            name,
            team: invite.team,
            appRole: invite.appRole,
            requestedRole: invite.appRole,
            accountStatus: 'ACTIVE',
            personId: invite.personId,
            invitedById: invite.createdById,
            approvedById: invite.createdById,
          },
          select: {
            id: true,
            email: true,
            name: true,
            appRole: true,
            accountStatus: true,
            team: true,
            personId: true,
            tokenVersion: true,
          },
        });

        await tx.workspaceInvite.update({
          where: { id: invite.id },
          data: { usedById: created.id, usedAt: new Date() },
        });

        return created;
      });

      void recordSecurityEvent({
        eventType: 'INVITE_REDEEMED',
        actorEmail: user.email,
        actorRole: user.appRole,
        team: user.team,
        ipAddress: ip,
        severity: 'INFO',
        detail: `Activated via invite ${normalizedCode} by ${invite.createdByName} (${invite.team} · ${invite.appRole})`,
      });

      const token = signAuthToken({
        userId: user.id,
        email: user.email,
        name: user.name,
        appRole: user.appRole as any,
        team: user.team,
        personId: user.personId,
        tokenVersion: user.tokenVersion,
      });

      res.status(201).json({ user, token, pendingApproval: false });
      return;
    }

    // Path 2: First workspace creator automatically becomes ACTIVE ADMIN;
    // Subsequent uninvited signups enter PENDING Approval Queue clustered by Team.
    const userCount = await prisma.user.count();
    if (userCount === 0) {
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          name,
          team: team || 'Product',
          appRole: 'ADMIN',
          requestedRole: 'ADMIN',
          accountStatus: 'ACTIVE',
        },
        select: {
          id: true,
          email: true,
          name: true,
          appRole: true,
          accountStatus: true,
          team: true,
          personId: true,
          tokenVersion: true,
        },
      });

      const token = signAuthToken({
        userId: user.id,
        email: user.email,
        name: user.name,
        appRole: 'ADMIN',
        team: user.team,
        personId: user.personId,
        tokenVersion: user.tokenVersion,
      });
      res.status(201).json({ user, token, pendingApproval: false });
      return;
    }

    const safeReqRole = requestedRole === 'ADMIN' ? 'MANAGER' : requestedRole ?? 'STAFF';
    const targetTeam = team || 'Product';
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
        team: targetTeam,
        appRole: safeReqRole === 'EXTERNAL' ? 'EXTERNAL' : 'STAFF',
        requestedRole: safeReqRole,
        accountStatus: 'PENDING',
      },
      select: {
        id: true,
        email: true,
        name: true,
        appRole: true,
        requestedRole: true,
        accountStatus: true,
        team: true,
        personId: true,
      },
    });

    void recordSecurityEvent({
      eventType: 'SIGNUP_PENDING',
      actorEmail: user.email,
      actorRole: user.requestedRole,
      team: targetTeam,
      ipAddress: ip,
      severity: 'INFO',
      detail: `Walk-in signup queued for ${targetTeam} cluster approval (requested: ${safeReqRole})`,
    });

    res.status(201).json({
      pendingApproval: true,
      user,
      message: `Account queued in the ${targetTeam} cluster approval queue. Await Team Lead, Manager, or Admin approval (or use an Invite Code).`,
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
        error: `Firewall temporarily locked sign-ins for this email. Retry in ${lock.retryAfterSec}s.`,
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      const count = recordFailedLoginAttempt(email, ip);
      res.status(401).json({
        error:
          count >= 5
            ? 'Invalid email or password. Firewall temporary lockout engaged (90s).'
            : 'Invalid email or password',
      });
      return;
    }

    if (user.accountStatus === 'PENDING') {
      void recordSecurityEvent({
        eventType: 'LOGIN_BLOCKED_PENDING',
        actorEmail: user.email,
        team: user.team,
        ipAddress: ip,
        severity: 'WARN',
        detail: `Unapproved user attempted sign-in (${user.team} cluster)`,
      });
      res.status(403).json({
        error: `Your account is pending approval in the ${user.team || 'workspace'} cluster. Ask your Team Lead, Manager, or Admin to approve you.`,
        accountStatus: 'PENDING',
      });
      return;
    }

    if (user.accountStatus !== 'ACTIVE') {
      void recordSecurityEvent({
        eventType: 'FIREWALL_BLOCKED',
        actorEmail: user.email,
        actorRole: user.appRole,
        ipAddress: ip,
        severity: 'WARN',
        detail: `Blocked login from ${user.accountStatus} account`,
      });
      res.status(403).json({
        error: `Account access is ${user.accountStatus.toLowerCase()}.`,
        accountStatus: user.accountStatus,
      });
      return;
    }

    clearFailedLoginAttempts(email);

    void recordSecurityEvent({
      eventType: 'LOGIN_SUCCESS',
      actorEmail: user.email,
      actorRole: user.appRole,
      team: user.team,
      ipAddress: ip,
      severity: 'INFO',
      detail: 'Authenticated session issued',
    });

    const token = signAuthToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      appRole: user.appRole as any,
      team: user.team,
      personId: user.personId,
      tokenVersion: user.tokenVersion,
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        appRole: user.appRole,
        accountStatus: user.accountStatus,
        team: user.team,
        supervisedTeams: user.supervisedTeams,
        personId: user.personId,
      },
      token,
    });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        appRole: true,
        accountStatus: true,
        team: true,
        supervisedTeams: true,
        personId: true,
      },
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  })
);
