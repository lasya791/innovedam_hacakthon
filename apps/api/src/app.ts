import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Server as SocketServer } from 'socket.io';
import { env } from './lib/env';
import { prisma } from './lib/prisma';
import { authRouter } from './routes/auth';
import { knowledgeRouter } from './routes/knowledge';
import { adminRouter } from './routes/admin';
import { createWorkspaceRouter } from './routes/workspace';
import { rippleRouter } from './routes/ripple';
import { governanceRouter } from './routes/governance';
import { teamspaceRouter } from './routes/teamspace';
import { calendarRouter } from './routes/calendar';

function resolveWebDistDir(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../web/dist'),
    path.resolve(__dirname, '../../../web/dist'),
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createApp(io?: SocketServer) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', service: 'nexus-api', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'degraded', service: 'nexus-api', database: 'unreachable' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/knowledge', knowledgeRouter);
  app.use('/api', adminRouter);
  app.use('/api/workspace', createWorkspaceRouter(io));
  app.use('/api/ripple', rippleRouter);
  app.use('/api/governance', governanceRouter);
  app.use('/api/teamspace', teamspaceRouter);
  app.use('/api/calendar', calendarRouter);

  // In production / unified container, serve compiled React SPA from apps/web/dist
  const webDistDir = resolveWebDistDir();
  if (webDistDir) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.status(status).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}
