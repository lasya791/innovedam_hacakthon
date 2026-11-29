import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';

const ipRequests = new Map<string, number[]>();
const failedLoginsByEmail = new Map<
  string,
  { count: number; lockedUntil: number; lastAttemptAt: number }
>();

const WINDOW_MS = 60_000;
const FAILURE_DECAY_MS = 10 * 60_000;
const MAX_AUTH_REQ_PER_MIN = 300;
const MAX_CONSECUTIVE_FAILURES = 10;
const LOCKOUT_MS = 30_000;

const UNSAFE_PROBE_RE = /(\0|<\s*script\b|javascript:|union\s+select\b|;\s*drop\s+table\b)/i;
const SENSITIVE_SKIP_KEYS = new Set(['password', 'confirmPassword', 'currentPassword', 'newPassword']);

export function getClientIp(req: Request): string {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export async function recordSecurityEvent(params: {
  organizationId?: string | null;
  eventType: string;
  actorEmail?: string | null;
  actorRole?: string | null;
  team?: string | null;
  ipAddress?: string | null;
  severity?: 'INFO' | 'WARN' | 'CRITICAL';
  detail: string;
}) {
  try {
    await prisma.securityAuditLog.create({
      data: {
        organizationId: params.organizationId ?? null,
        eventType: params.eventType,
        actorEmail: params.actorEmail ?? null,
        actorRole: params.actorRole ?? null,
        team: params.team ?? null,
        ipAddress: params.ipAddress ?? null,
        severity: params.severity ?? 'INFO',
        detail: params.detail,
      },
    });
  } catch {
    // Non-blocking audit log so primary flows never fail on telemetry write
  }
}

function hasUnsafeProbe(value: unknown, depth = 0, keyName?: string): boolean {
  if (depth > 5 || value == null) return false;
  if (keyName && SENSITIVE_SKIP_KEYS.has(keyName)) return false;
  if (typeof value === 'string') return UNSAFE_PROBE_RE.test(value);
  if (Array.isArray(value)) return value.some((item) => hasUnsafeProbe(item, depth + 1));
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([k, v]) =>
      hasUnsafeProbe(v, depth + 1, k)
    );
  }
  return false;
}

/**
 * Inspects auth and governance payloads for null-byte / script / SQL injection probes
 * without touching PS02 .xlsx uploads or ripple business data.
 */
export function payloadFirewall(req: Request, res: Response, next: NextFunction): void {
  if (hasUnsafeProbe(req.body) || hasUnsafeProbe(req.query)) {
    const ip = getClientIp(req);
    void recordSecurityEvent({
      eventType: 'FIREWALL_BLOCKED',
      actorEmail: req.user?.email ?? (typeof req.body?.email === 'string' ? req.body.email : null),
      ipAddress: ip,
      severity: 'CRITICAL',
      detail: `Blocked unsafe payload pattern on ${req.method} ${req.originalUrl}`,
    });
    res.status(400).json({ error: 'Firewall blocked unsafe characters in request payload.' });
    return;
  }
  next();
}

/**
 * Sliding-window IP rate shield on authentication routes.
 */
export function authRateFirewall(req: Request, res: Response, next: NextFunction): void {
  const ip = getClientIp(req);
  const now = Date.now();
  const timestamps = (ipRequests.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (timestamps.length >= MAX_AUTH_REQ_PER_MIN) {
    void recordSecurityEvent({
      eventType: 'RATE_LIMITED',
      ipAddress: ip,
      severity: 'WARN',
      detail: `Auth rate limit exceeded (${timestamps.length}/min) on ${req.originalUrl}`,
    });
    res.status(429).json({ error: 'Too many authentication attempts. Please wait a moment.' });
    return;
  }
  timestamps.push(now);
  ipRequests.set(ip, timestamps);
  next();
}

export function isEmailLocked(email: string): { locked: boolean; retryAfterSec: number } {
  const key = email.trim().toLowerCase();
  const entry = failedLoginsByEmail.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    failedLoginsByEmail.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedLoginAttempt(
  email: string,
  ip: string,
  organizationId?: string | null
): number {
  const key = email.trim().toLowerCase();
  const now = Date.now();
  const prev = failedLoginsByEmail.get(key);
  const lockoutExpired = prev ? prev.lockedUntil > 0 && prev.lockedUntil <= now : false;
  const stale = prev ? now - prev.lastAttemptAt > FAILURE_DECAY_MS : true;
  const nextCount = !prev || lockoutExpired || stale ? 1 : prev.count + 1;
  const lockedUntil = nextCount >= MAX_CONSECUTIVE_FAILURES ? now + LOCKOUT_MS : 0;
  failedLoginsByEmail.set(key, { count: nextCount, lockedUntil, lastAttemptAt: now });

  void recordSecurityEvent({
    organizationId: organizationId ?? null,
    eventType: lockedUntil ? 'BRUTE_FORCE_LOCKOUT' : 'LOGIN_FAILED',
    actorEmail: key,
    ipAddress: ip,
    severity: lockedUntil ? 'CRITICAL' : 'WARN',
    detail: lockedUntil
      ? `Account temporarily cooled down (${LOCKOUT_MS / 1000}s) after ${nextCount} consecutive failed attempts`
      : `Failed login attempt ${nextCount}/${MAX_CONSECUTIVE_FAILURES}`,
  });
  return nextCount;
}

export function clearFailedLoginAttempts(email: string): void {
  failedLoginsByEmail.delete(email.trim().toLowerCase());
}

export function getFirewallSnapshot() {
  const now = Date.now();
  const activeLockouts = Array.from(failedLoginsByEmail.entries())
    .filter(([, v]) => v.lockedUntil > now)
    .map(([email, v]) => ({ email, retryAfterSec: Math.ceil((v.lockedUntil - now) / 1000) }));
  return {
    rateLimitPerMin: MAX_AUTH_REQ_PER_MIN,
    maxConsecutiveFailures: MAX_CONSECUTIVE_FAILURES,
    lockoutSeconds: LOCKOUT_MS / 1000,
    activeLockoutsCount: activeLockouts.length,
    activeLockouts,
  };
}
