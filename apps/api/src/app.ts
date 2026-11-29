import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Server as SocketServer } from 'socket.io';
import { env } from './lib/env';
import { authRouter } from './routes/auth';
import { knowledgeRouter } from './routes/knowledge';
import { adminRouter } from './routes/admin';
import { createWorkspaceRouter } from './routes/workspace';
import { rippleRouter } from './routes/ripple';
import { governanceRouter } from './routes/governance';
import { teamspaceRouter } from './routes/teamspace';
import { calendarRouter } from './routes/calendar';

export function createApp(io?: SocketServer) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'nexus-api' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/knowledge', knowledgeRouter);
  app.use('/api', adminRouter);
  app.use('/api/workspace', createWorkspaceRouter(io));
  app.use('/api/ripple', rippleRouter);
  app.use('/api/governance', governanceRouter);
  app.use('/api/teamspace', teamspaceRouter);
  app.use('/api/calendar', calendarRouter);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.status(status).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}
