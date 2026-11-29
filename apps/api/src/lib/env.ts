import dotenv from 'dotenv';
dotenv.config();

const rawCors = process.env.CORS_ORIGIN || 'http://localhost:5173';
const corsOrigins = rawCors
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const rawAiUrl = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').trim().replace(/\/+$/, '');
const aiServiceUrl =
  rawAiUrl.startsWith('http://') || rawAiUrl.startsWith('https://')
    ? rawAiUrl
    : `http://${rawAiUrl}`;

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 4000),
  HOST: process.env.HOST || '0.0.0.0',
  JWT_SECRET: process.env.JWT_SECRET || 'dev-nexus-secret-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  AI_SERVICE_URL: aiServiceUrl,
  CORS_ORIGIN: rawCors,
  CORS_ORIGINS: corsOrigins.length > 0 ? corsOrigins : ['http://localhost:5173'],
  FRONTEND_URL: (process.env.FRONTEND_URL || corsOrigins[0] || 'http://localhost:5173').replace(/\/+$/, ''),
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_REDIRECT_URI:
    process.env.GOOGLE_REDIRECT_URI || 'http://localhost:4000/api/calendar/google/callback',
};
