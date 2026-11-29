import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { prisma } from '../lib/prisma';
import { env } from '../lib/env';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v2/userinfo';

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function hashSecretToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function generateBackupRecoveryCode(): { displayCode: string; hash: string } {
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  const displayCode = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  return {
    displayCode,
    hash: hashSecretToken(raw),
  };
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    env.RESEND_API_KEY.trim() ||
      (env.SMTP_HOST.trim() && env.SMTP_USER.trim() && env.SMTP_PASS.trim())
  );
}

export async function createPasswordResetToken(
  userId: string,
  ttlMinutes = 15
): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSecretToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: { userId, tokenHash, expiresAt },
  });

  return { rawToken, expiresAt };
}

export async function createEmailOtpResetCode(
  userId: string,
  ttlMinutes = 15
): Promise<{
  otpCode: string;
  expiresAt: Date;
}> {
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const tokenHash = hashSecretToken(`otp:${userId}:${otpCode}`);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  // Expire any previous unused tokens for this user cleanly
  await prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });

  await prisma.passwordResetToken.create({
    data: { userId, tokenHash, expiresAt },
  });

  return { otpCode, expiresAt };
}

export async function consumePasswordResetToken(rawToken: string) {
  const tokenHash = hashSecretToken(rawToken.trim());
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return null;
  }
  return record;
}

export async function consumeEmailOtpCode(userId: string, code: string) {
  const normalized = code.replace(/\s+/g, '').trim();
  const tokenHash = hashSecretToken(`otp:${userId}:${normalized}`);
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return null;
  }
  return record;
}

export async function sendPasswordResetEmail(params: {
  to: string;
  userName: string;
  otpCode: string;
  resetUrl?: string;
}): Promise<boolean> {
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.5; color: #111827;">
      <p>Hi ${params.userName || 'there'},</p>
      <p>Your OneStop password recovery verification code is:</p>
      <p style="font-size: 26px; font-weight: 700; letter-spacing: 6px; font-family: monospace; margin: 16px 0;">
        ${params.otpCode}
      </p>
      <p>This code expires in 15 minutes.</p>
      ${params.resetUrl ? `<p>Or open directly: <a href="${params.resetUrl}">${params.resetUrl}</a></p>` : ''}
      <p style="color: #6b7280; font-size: 12px;">If you did not request this, you can safely ignore this email.</p>
    </div>
  `;

  if (env.RESEND_API_KEY.trim()) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [params.to],
        subject: `OneStop Recovery Code: ${params.otpCode}`,
        html,
      }),
    });
    if (res.ok) return true;
  }

  if (env.SMTP_HOST.trim() && env.SMTP_USER.trim() && env.SMTP_PASS.trim()) {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE || env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
    await transporter.sendMail({
      from: env.EMAIL_FROM || env.SMTP_USER,
      to: params.to,
      subject: `OneStop Recovery Code: ${params.otpCode}`,
      text: `Your OneStop verification code is ${params.otpCode} (valid for 15 minutes).`,
      html,
    });
    return true;
  }

  return false;
}

export function isGoogleLoginConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID.trim() && env.GOOGLE_CLIENT_SECRET.trim());
}

export interface GoogleSsoState {
  purpose: 'google_sso';
  redirectUri: string;
  frontendOrigin: string;
  signupMode?: 'create_org' | 'join_org';
  organizationName?: string;
  team?: string;
  inviteCode?: string;
}

export function buildGoogleSsoUrl(statePayload: Omit<GoogleSsoState, 'purpose'>): string {
  const state = jwt.sign({ purpose: 'google_sso', ...statePayload }, env.JWT_SECRET, {
    expiresIn: '15m',
  });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: statePayload.redirectUri,
    response_type: 'code',
    access_type: 'online',
    prompt: 'select_account',
    scope: 'openid email profile',
    state,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export function verifyGoogleSsoState(state: string): GoogleSsoState {
  const decoded = jwt.verify(state, env.JWT_SECRET) as GoogleSsoState;
  if (decoded.purpose !== 'google_sso' || !decoded.redirectUri || !decoded.frontendOrigin) {
    throw new Error('Invalid Google SSO state');
  }
  return decoded;
}

export async function exchangeGoogleSsoProfile(code: string, redirectUri: string): Promise<{
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}> {
  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status})`);
  }
  const tokens: any = await tokenRes.json();

  const userRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!userRes.ok) {
    throw new Error('Failed to fetch Google user profile');
  }
  const profile: any = await userRes.json();
  if (!profile?.email) {
    throw new Error('Google profile did not return an email address');
  }

  return {
    sub: String(profile.id || profile.sub || ''),
    email: String(profile.email).trim().toLowerCase(),
    emailVerified: Boolean(profile.verified_email ?? profile.email_verified ?? true),
    name: String(profile.name || profile.email.split('@')[0] || 'Google User'),
  };
}

export function signSsoExchangeCode(userId: string): string {
  return jwt.sign({ purpose: 'sso_exchange', userId }, env.JWT_SECRET, { expiresIn: '2m' });
}

export function verifySsoExchangeCode(code: string): { userId: string } {
  const decoded = jwt.verify(code, env.JWT_SECRET) as { purpose?: string; userId?: string };
  if (decoded.purpose !== 'sso_exchange' || !decoded.userId) {
    throw new Error('Invalid or expired sign-in token');
  }
  return { userId: decoded.userId };
}

export function signGoogleSetupToken(params: {
  sub: string;
  email: string;
  name: string;
}): string {
  return jwt.sign({ purpose: 'google_setup', ...params }, env.JWT_SECRET, { expiresIn: '20m' });
}

export function verifyGoogleSetupToken(token: string): {
  sub: string;
  email: string;
  name: string;
} {
  const decoded = jwt.verify(token, env.JWT_SECRET) as {
    purpose?: string;
    sub?: string;
    email?: string;
    name?: string;
  };
  if (decoded.purpose !== 'google_setup' || !decoded.email || !decoded.sub) {
    throw new Error('Google setup session expired. Click "Continue with Google" again.');
  }
  return {
    sub: decoded.sub,
    email: decoded.email,
    name: decoded.name || decoded.email.split('@')[0],
  };
}
