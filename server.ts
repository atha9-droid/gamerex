import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { ENV } from './server/config/env.ts';
import { apiRouter } from './server/routes/api.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isAllowedApiOrigin(
  origin: string | undefined,
  req: { headers: Record<string, string | string[] | undefined> }
): boolean {
  if (!origin) return true;

  // Always allow same-origin requests on any published domain or reverse proxy
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const requestHost = String(req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  try {
    const parsedOrigin = new URL(origin);
    const originHost = parsedOrigin.host.toLowerCase();
    if ((forwardedHost && originHost === forwardedHost) || (requestHost && originHost === requestHost)) {
      return true;
    }
    if (
      parsedOrigin.hostname === 'localhost' ||
      parsedOrigin.hostname === '127.0.0.1' ||
      parsedOrigin.hostname.endsWith('.run.app') ||
      parsedOrigin.hostname.endsWith('.netlify.app') ||
      parsedOrigin.hostname.endsWith('.onrender.com') ||
      parsedOrigin.hostname.endsWith('.web.app') ||
      parsedOrigin.hostname.endsWith('.firebaseapp.com')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return ENV.ALLOWED_ORIGINS.includes(origin) || origin === ENV.APP_URL;
}

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(express.json({ limit: '512kb' }));

  // Scoped origin-checked CORS strictly for /api routes (never blocks static JS/CSS bundles)
  app.use(
    '/api',
    cors((req, callback) => {
      const origin = req.headers.origin;
      const allowed = isAllowedApiOrigin(origin, req);
      callback(null, {
        origin: allowed,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
      });
    })
  );

  // Mount REST API routes
  app.use('/api', apiRouter);

  // API 404 fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { index: 'index.html' }));

    // Missing versioned static assets should return 404 rather than HTML
    app.use('/assets', (_req, res) => {
      res.status(404).end();
    });

    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Production build not found. Run npm run build first.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  // Global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[ZanFest Server Error]', err);
    res.status(500).json({ error: message });
  });

  const port = ENV.PORT || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ZanFest full-stack server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
