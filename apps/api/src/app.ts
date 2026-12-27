import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { authRouter } from './routes/auth.routes.js';
import { booksRouter } from './routes/books.routes.js';
import { itemsRouter } from './routes/items.routes.js';
import { mediaRouter } from './routes/media.routes.js';
import { pagesRouter } from './routes/pages.routes.js';
import { sharesRouter } from './routes/shares.routes.js';

/** Builds the Express application with security headers, CORS, JSON parsing, routers, and unified error handling. */
export function createApp() {
  const env = getEnv();
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins.length === 1 ? env.corsOrigins[0] : env.corsOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'scrapbook-api', timestamp: new Date().toISOString() });
  });

  app.use(authRouter);
  app.use(booksRouter);
  app.use(pagesRouter);
  app.use(itemsRouter);
  app.use(mediaRouter);
  app.use(sharesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
