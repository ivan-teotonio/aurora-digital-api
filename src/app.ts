import { randomUUID } from 'node:crypto';

import express, { type Express } from 'express';
import pinoHttp from 'pino-http';

import { logger } from './shared/logger';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => {
        const header = req.headers['x-request-id'];
        const candidate = Array.isArray(header) ? header[0] : header;

        return candidate && REQUEST_ID_PATTERN.test(candidate)
          ? candidate
          : randomUUID();
      },
    }),
  );

  app.use((req, res, next) => {
    const requestId = String(req.id);

    res.locals.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      uptime: process.uptime(),
    });
  });

  return app;
}
