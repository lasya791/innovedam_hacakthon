import http from 'http';
import { Server as SocketServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from './lib/env';
import { createApp } from './app';
import type { AuthPayload } from './middleware/auth';

const httpServer = http.createServer();
const io = new SocketServer(httpServer, {
  cors: {
    origin: env.CORS_ORIGINS,
    credentials: true,
  },
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) {
    next(new Error('Unauthorized'));
    return;
  }
  try {
    const user = jwt.verify(token, env.JWT_SECRET) as AuthPayload;
    socket.data.user = user;
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  const user = socket.data.user as AuthPayload | undefined;
  if (user?.userId) {
    socket.join(`user:${user.userId}`);
  }
  socket.on('project:join', (projectId: string) => {
    if (typeof projectId === 'string' && projectId.length > 0) {
      socket.join(`project:${projectId}`);
    }
  });
});

const app = createApp(io);
httpServer.on('request', app);

httpServer.listen(env.PORT, env.HOST, () => {
  console.log(`OneStop API & WebSocket server listening on http://${env.HOST}:${env.PORT}`);
});
