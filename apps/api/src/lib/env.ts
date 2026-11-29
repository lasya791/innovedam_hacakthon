import dotenv from 'dotenv';
dotenv.config();

const rawCors = process.env.CORS_ORIGIN || 'http://localhost:5173';
const corsOrigins = rawCors
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter((value): value is string => Boolean(value && value.trim()))
  .map((host) => (host.startsWith('http://') || host.startsWith('https://') ? host : `https://${host.trim()}`));

function normalizeServiceBaseUrl(rawValue?: string): string {
  const raw = (rawValue || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '');
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  if (raw.includes('.onrender.com') || raw.includes('.vercel.app')) {
    return `https://${raw.replace(/:443$/, '')}`;
  }
  return `http://${raw}`;
}

export function getAiServiceUrl(): string {
  return normalizeServiceBaseUrl(process.env.AI_SERVICE_URL);
}

export function buildAiServiceUrl(endpointPath: string): URL {
  const base = getAiServiceUrl().replace(/\/+$/, '') + '/';
  return new URL(endpointPath.replace(/^\/+/, ''), base);
}

export function resolveRequestOrigin(headers: {
  host?: string | string[];
  'x-forwarded-host'?: string | string[];
  'x-forwarded-proto'?: string | string[];
}, fallbackProtocol = 'https'): string | null {
  const rawHost = headers['x-forwarded-host'] || headers.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (!host) return null;
  const rawProto = headers['x-forwarded-proto'];
  const proto = (Array.isArray(rawProto) ? rawProto[0] : rawProto || fallbackProtocol).split(',')[0].trim();
  return `${proto}://${host.split(',')[0].trim()}`;
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 4000),
  HOST: process.env.HOST || '0.0.0.0',
  JWT_SECRET: process.env.JWT_SECRET || 'dev-nexus-secret-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  get AI_SERVICE_URL(): string {
    return getAiServiceUrl();
  },
  CORS_ORIGIN: rawCors,
  CORS_ORIGINS: Array.from(new Set([...(corsOrigins.length > 0 ? corsOrigins : ['http://localhost:5173']), ...vercelOrigins])),
  FRONTEND_URL: (process.env.FRONTEND_URL || corsOrigins[0] || vercelOrigins[0] || 'http://localhost:5173').replace(/\/+$/, ''),
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_REDIRECT_URI:
    process.env.GOOGLE_REDIRECT_URI ||
    (vercelOrigins[0] ? `${vercelOrigins[0]}/api/calendar/google/callback` : 'http://localhost:4000/api/calendar/google/callback'),
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  EMAIL_FROM: process.env.EMAIL_FROM || 'OneStop <noreply@onestop.local>',
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_SECURE: process.env.SMTP_SECURE === 'true',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
};
