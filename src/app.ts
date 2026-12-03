import { randomUUID } from 'node:crypto';

import express, { type Express } from 'express';
import pinoHttp from 'pino-http';

import { env } from './config/env';
import { registerSwagger } from './docs/swagger';
import type { PaymentGateway } from './integrations/payment-gateway';
import { createPaymentGateway } from './integrations/payment-gateway.factory';
import { customerRoutes } from './modules/customers/customer.routes';
import { createOrderRoutes } from './modules/orders/order.routes';
import { createPaymentRoutes } from './modules/payments/payment.routes';
import { productRoutes } from './modules/products/product.routes';
import { AppError } from './shared/errors/app-error';
import { errorHandler } from './shared/errors/error-handler';
import { logger } from './shared/logger';
import { prisma } from './shared/prisma';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface CreateAppOptions {
  paymentGateway?: PaymentGateway;
  paymentProvider?: string;
  enableSimulation?: boolean;
  apiKey?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const paymentGateway = options.paymentGateway ?? createPaymentGateway(env);
  const paymentProvider = options.paymentProvider ?? env.PAYMENT_PROVIDER;
  const enableSimulation = options.enableSimulation ?? env.ENABLE_SIMULATION;
  const apiKey = options.apiKey ?? env.API_KEY;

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

  app.get('/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;

      res.status(200).json({ status: 'ready', database: 'up' });
    } catch (error) {
      logger.error({ err: error }, 'Readiness check failed');
      res.status(503).json({ status: 'not_ready', database: 'down' });
    }
  });

  registerSwagger(app);

  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1/orders', createOrderRoutes(paymentGateway));
  app.use(
    '/api/v1',
    createPaymentRoutes(paymentGateway, paymentProvider, {
      enableSimulation,
      apiKey,
    }),
  );

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Rota não encontrada'));
  });

  app.use(errorHandler);

  return app;
}
