import express, { type Express } from 'express';
import { initializeDatabase } from './db.ts';
import { apiRouter } from './routes.ts';

export function createApiApp(options?: { mountRootFallback?: boolean }): Express {
  initializeDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', apiRouter);

  if (options?.mountRootFallback) {
    // Handle Vercel rewrites if /api prefix is stripped before reaching the handler
    app.use('/', apiRouter);
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
