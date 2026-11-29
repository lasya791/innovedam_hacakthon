import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockUpdateMany, mockCreate, mockFindUnique } = vi.hoisted(() => ({
  mockUpdateMany: vi.fn().mockResolvedValue({ count: 0 }),
  mockCreate: vi.fn().mockResolvedValue({ id: 'tok_1' }),
  mockFindUnique: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    passwordResetToken: {
      updateMany: mockUpdateMany,
      create: mockCreate,
      findUnique: mockFindUnique,
    },
  },
}));

import {
  buildGoogleSsoUrl,
  consumeEmailOtpCode,
  createEmailOtpResetCode,
  generateBackupRecoveryCode,
  hashSecretToken,
  normalizeRecoveryCode,
  signGoogleSetupToken,
  signSsoExchangeCode,
  verifyGoogleSetupToken,
  verifyGoogleSsoState,
  verifySsoExchangeCode,
} from '../src/services/authRecovery';

describe('Auth recovery and Google SSO tokens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates verifiable and normalizable backup recovery codes', () => {
    const { displayCode, hash } = generateBackupRecoveryCode();
    expect(displayCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const normalized = normalizeRecoveryCode(displayCode.toLowerCase());
    expect(hashSecretToken(normalized)).toBe(hash);
  });

  it('creates 6-digit email OTP codes and validates scoped hashes cleanly', async () => {
    const { otpCode } = await createEmailOtpResetCode('user_abc', 15);
    expect(otpCode).toMatch(/^\d{6}$/);
    expect(mockUpdateMany).toHaveBeenCalledOnce();
    expect(mockCreate).toHaveBeenCalledOnce();

    const storedHash = mockCreate.mock.calls[0][0].data.tokenHash;
    mockFindUnique.mockResolvedValueOnce({
      id: 'tok_1',
      userId: 'user_abc',
      tokenHash: storedHash,
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const consumed = await consumeEmailOtpCode('user_abc', ` ${otpCode} `);
    expect(consumed?.id).toBe('tok_1');
  });

  it('signs and verifies single-use SSO exchange and Google workspace setup tokens', () => {
    const ssoCode = signSsoExchangeCode('user_123');
    expect(verifySsoExchangeCode(ssoCode)).toEqual({ userId: 'user_123' });

    const setupToken = signGoogleSetupToken({
      sub: 'sub_abc',
      email: 'alex@acme.dev',
      name: 'Alex Rivera',
    });
    expect(verifyGoogleSetupToken(setupToken)).toEqual({
      sub: 'sub_abc',
      email: 'alex@acme.dev',
      name: 'Alex Rivera',
    });
  });

  it('embeds signed OAuth state in Google SSO URL', () => {
    const url = buildGoogleSsoUrl({
      redirectUri: 'https://onestop.example/api/auth/google/callback',
      frontendOrigin: 'https://onestop.example',
      signupMode: 'create_org',
      organizationName: 'Acme Corp',
      team: 'Engineering',
    });
    const parsed = new URL(url);
    const state = parsed.searchParams.get('state');
    expect(state).toBeTruthy();
    const decoded = verifyGoogleSsoState(state!);
    expect(decoded.organizationName).toBe('Acme Corp');
    expect(decoded.redirectUri).toBe('https://onestop.example/api/auth/google/callback');
  });
});
