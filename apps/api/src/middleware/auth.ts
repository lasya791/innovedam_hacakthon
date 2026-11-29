import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppRole, Visibility, ViewerRole, appRoleToViewerRole, getAllowedVisibilities } from '@nexus/shared';
import { env } from '../lib/env';
import { prisma } from '../lib/prisma';
import { getClientIp, recordSecurityEvent } from './firewall';

export interface AuthPayload {
  userId: string;
  email: string;
  name: string;
  appRole: AppRole;
  organizationId?: string | null;
  organizationName?: string | null;
  team?: string | null;
  supervisedTeams?: string[];
  personId?: string | null;
  tokenVersion?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function signAuthToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  let decoded: AuthPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as AuthPayload;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        name: true,
        appRole: true,
        organizationId: true,
        organizationName: true,
        team: true,
        supervisedTeams: true,
        personId: true,
        accountStatus: true,
        tokenVersion: true,
      },
    });

    if (!dbUser) {
      res.status(401).json({ error: 'Session no longer valid' });
      return;
    }

    if (dbUser.accountStatus !== 'ACTIVE') {
      void recordSecurityEvent({
        organizationId: dbUser.organizationId,
        eventType: 'FIREWALL_BLOCKED',
        actorEmail: dbUser.email,
        actorRole: dbUser.appRole,
        ipAddress: getClientIp(req),
        severity: 'WARN',
        detail: `Blocked request from non-active account (${dbUser.accountStatus})`,
      });
      res.status(403).json({
        error: `Account access is ${dbUser.accountStatus.toLowerCase()}. Contact your Team Lead, Manager, or Admin.`,
        accountStatus: dbUser.accountStatus,
      });
      return;
    }

    if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== dbUser.tokenVersion) {
      void recordSecurityEvent({
        organizationId: dbUser.organizationId,
        eventType: 'TOKEN_REVOKED',
        actorEmail: dbUser.email,
        actorRole: dbUser.appRole,
        ipAddress: getClientIp(req),
        severity: 'WARN',
        detail: 'Rejected revoked session token (tokenVersion mismatch)',
      });
      res.status(401).json({ error: 'Session expired because your permissions changed. Please sign in again.' });
      return;
    }

    // Sync req.user with live database role/team/personId/organization so updates apply immediately
    req.user = {
      userId: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      appRole: dbUser.appRole as AppRole,
      organizationId: dbUser.organizationId,
      organizationName: dbUser.organizationName,
      team: dbUser.team,
      supervisedTeams: dbUser.supervisedTeams ?? [],
      personId: dbUser.personId,
      tokenVersion: dbUser.tokenVersion,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: AppRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.appRole)) {
      res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
      return;
    }
    next();
  };
}

export function getAllowedVisibilitiesForAppRole(appRole: AppRole): Visibility[] {
  const viewerRole: ViewerRole = appRoleToViewerRole(appRole);
  return getAllowedVisibilities(viewerRole);
}
