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
  signupMode: z.enum(['create_org', 'join_org']).optional(),
  organizationName: z.string().trim().optional(),
  team: z.string().optional(),
  requestedRole: AppRoleSchema.optional(),
  inviteCode: z.string().optional(),
});

function toOrgSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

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

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: 'Account already exists with this email. Sign in instead.' });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Path 1: Pre-approved Invite Code issued by any Org Admin, Manager, or Team Lead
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
            name,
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
          select: {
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
          },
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
        detail: `Activated via invite ${normalizedCode} by ${invite.createdByName} (${invite.organizationName || 'Workspace'} · ${invite.team} · ${invite.appRole})`,
      });

      const token = signAuthToken({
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

      res.status(201).json({ user, token, pendingApproval: false });
      return;
    }

    const userCount = await prisma.user.count();
    const cleanedOrgName = (organizationName || '').trim();
    const resolvedMode: 'create_org' | 'join_org' =
      signupMode ?? (cleanedOrgName || userCount === 0 ? 'create_org' : 'join_org');

    // Path 2: Create a new Organization (creator becomes ACTIVE ADMIN of their own organization)
    if (resolvedMode === 'create_org') {
      const orgLabel = cleanedOrgName || `${name.trim()}'s Organization`;
      const slug = toOrgSlug(orgLabel);
      if (!slug) {
        res.status(400).json({ error: 'Please enter a valid organization name.' });
        return;
      }

      const existingOrg = await prisma.organization.findUnique({ where: { slug } });
      if (existingOrg) {
        res.status(409).json({
          error: `Organization "${existingOrg.name}" already exists. Switch to "Join Organization" to request access or redeem an Invite Code.`,
        });
        return;
      }

      const user = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: { name: orgLabel, slug },
        });
        return tx.user.create({
          data: {
            email,
            passwordHash,
            name,
            organizationId: org.id,
            organizationName: org.name,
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
            organizationId: true,
            organizationName: true,
            team: true,
            supervisedTeams: true,
            personId: true,
            tokenVersion: true,
          },
        });
      });

      void recordSecurityEvent({
        organizationId: user.organizationId,
        eventType: 'ORG_CREATED',
        actorEmail: user.email,
        actorRole: 'ADMIN',
        team: user.team,
        ipAddress: ip,
        severity: 'INFO',
        detail: `Created organization "${user.organizationName}" with Admin ${user.email}`,
      });

      const token = signAuthToken({
        userId: user.id,
        email: user.email,
        name: user.name,
        appRole: 'ADMIN',
        organizationId: user.organizationId,
        organizationName: user.organizationName,
        team: user.team,
        supervisedTeams: user.supervisedTeams,
        personId: user.personId,
        tokenVersion: user.tokenVersion,
      });
      res.status(201).json({ user, token, pendingApproval: false });
      return;
    }

    // Path 3: Join an Existing Organization without an Invite Code (queued for THAT organization's Admins/Leads)
    if (!cleanedOrgName) {
      res.status(400).json({
        error: 'Enter the Organization Name to join, redeem an Invite Code, or switch to "Create Organization".',
      });
      return;
    }

    const targetSlug = toOrgSlug(cleanedOrgName);
    const org = await prisma.organization.findFirst({
      where: {
        OR: [
          { slug: targetSlug },
          { name: { equals: cleanedOrgName, mode: 'insensitive' } },
        ],
      },
    });

    if (!org) {
      res.status(404).json({
        error: `No organization found matching "${cleanedOrgName}". Check the spelling, or switch to "Create Organization" to start a new workspace.`,
      });
      return;
    }

    const safeReqRole = requestedRole ?? 'STAFF';
    const targetTeam = team || 'Product';
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
        organizationId: org.id,
        organizationName: org.name,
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
        organizationId: true,
        organizationName: true,
        team: true,
        personId: true,
      },
    });

    void recordSecurityEvent({
      organizationId: org.id,
      eventType: 'SIGNUP_PENDING',
      actorEmail: user.email,
      actorRole: user.requestedRole,
      team: targetTeam,
      ipAddress: ip,
      severity: 'INFO',
      detail: `Walk-in signup queued for "${org.name}" (${targetTeam} cluster, requested: ${safeReqRole})`,
    });

    res.status(201).json({
      pendingApproval: true,
      user,
      message: `Account queued for approval in "${org.name}" (${targetTeam} cluster). Once an Admin or Team Lead approves it, sign in below.`,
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
        error: `Too many wrong password attempts for this email. Try again in ${lock.retryAfterSec}s.`,
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      const count = recordFailedLoginAttempt(email, ip, user?.organizationId);
      res.status(401).json({
        error:
          count >= 10
            ? 'Invalid email or password. Sign-ins paused for 30s after repeated failures.'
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
        detail: `Pending user checked sign-in (${orgLabel} · ${user.team} cluster)`,
      });
      res.status(403).json({
        error: `Your account is still awaiting Admin/Lead approval in "${orgLabel}" (${user.team || 'Product'} cluster).`,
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

    const token = signAuthToken({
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
      },
      token,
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
      select: {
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
      },
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  })
);
