import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createApiRouter } from './src/server/apiRouter.ts';
import { SqliteDatabaseRepository } from './src/server/database.ts';
import { LaserGameServer } from './src/server/gameServer.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);

  // Server-authoritative SQLite persistence layer (Accounts, Career, Ranked, Leaderboards)
  const db = new SqliteDatabaseRepository();

  app.use(express.json({ limit: '64kb' }));
  app.use('/api', createApiRouter(db));

  // WebSocket server mounted on the same HTTP server at /ws
  const wss = new WebSocketServer({ server, path: '/ws' });
  const gameServer = new LaserGameServer(wss, db);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Prism Arena server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    gameServer.dispose();
    db.close();
    server.close();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
