import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    securityAuditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

import {
  clearFailedLoginAttempts,
  getFirewallSnapshot,
  isEmailLocked,
  payloadFirewall,
  recordFailedLoginAttempt,
} from '../src/middleware/firewall';

describe('Firewall lockout and payload inspection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T10:00:00Z'));
    clearFailedLoginAttempts('alice@acme.test');
  });

  afterEach(() => {
    clearFailedLoginAttempts('alice@acme.test');
    vi.useRealTimers();
  });

  it('locks only after max consecutive failures and resets count cleanly after cooldown expires', () => {
    const { maxConsecutiveFailures, lockoutSeconds } = getFirewallSnapshot();
    const email = 'alice@acme.test';

    for (let i = 1; i < maxConsecutiveFailures; i += 1) {
      expect(recordFailedLoginAttempt(email, '1.2.3.4')).toBe(i);
      expect(isEmailLocked(email).locked).toBe(false);
    }

    expect(recordFailedLoginAttempt(email, '1.2.3.4')).toBe(maxConsecutiveFailures);
    expect(isEmailLocked(email).locked).toBe(true);

    // Advance past lockout duration; next wrong attempt must start back at count 1 instead of instant re-lock
    vi.advanceTimersByTime((lockoutSeconds + 1) * 1000);
    expect(isEmailLocked(email).locked).toBe(false);
    expect(recordFailedLoginAttempt(email, '1.2.3.4')).toBe(1);
    expect(isEmailLocked(email).locked).toBe(false);
  });

  it('does not block complex characters inside password fields', () => {
    const next = vi.fn();
    const statusJson = vi.fn();
    const res = { status: vi.fn(() => ({ json: statusJson })) } as any;

    payloadFirewall(
      {
        method: 'POST',
        originalUrl: '/api/auth/login',
        body: { email: 'alice@acme.test', password: 'abc;<script>123' },
        query: {},
      } as any,
      res,
      next
    );

    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('blocks unsafe script probes in non-password fields', () => {
    const next = vi.fn();
    const json = vi.fn();
    const res = { status: vi.fn(() => ({ json })) } as any;

    payloadFirewall(
      {
        method: 'POST',
        originalUrl: '/api/auth/signup',
        headers: {},
        body: { name: '<script>alert(1)</script>', email: 'bob@acme.test', password: 'secret' },
        query: {},
      } as any,
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });
});
