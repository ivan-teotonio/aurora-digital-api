import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createApp } from '../../src/app';
import { AppError } from '../../src/shared/errors/app-error';
import { errorHandler } from '../../src/shared/errors/error-handler';
import { asyncHandler } from '../../src/shared/http/async-handler';
import { validate } from '../../src/shared/http/validate';

function createValidationApp() {
  const app = express();
  app.use(express.json());

  app.post(
    '/products',
    validate({
      body: z.object({
        priceInCents: z.number().int().positive(),
      }),
    }),
    (req, res) => {
      res.status(201).json(req.body);
    },
  );

  app.get(
    '/search',
    validate({
      query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
    }),
    (req, res) => {
      res.json(req.query);
    },
  );

  app.get(
    '/async-error',
    asyncHandler(async () => {
      throw new AppError(409, 'ASYNC_CONFLICT', 'Conflito assíncrono');
    }),
  );

  app.get('/boom', () => {
    throw new Error('database exploded');
  });

  app.use(errorHandler);

  return app;
}

describe('error handling', () => {
  it('returns the error envelope for unknown routes', async () => {
    const response = await request(createApp()).get('/api/v1/nao-existe');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(typeof response.body.error.requestId).toBe('string');
  });

  it('returns INVALID_JSON for a malformed JSON body', async () => {
    const response = await request(createApp())
      .post('/api/v1/payments')
      .set('Content-Type', 'application/json')
      .send('{');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
    expect(typeof response.body.error.requestId).toBe('string');
  });

  it('returns VALIDATION_ERROR with field details', async () => {
    const response = await request(createValidationApp())
      .post('/products')
      .send({ priceInCents: 0 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toContainEqual(
      expect.objectContaining({ field: 'priceInCents' }),
    );
  });

  it('replaces req.query with parsed values', async () => {
    const response = await request(createValidationApp()).get(
      '/search?page=2',
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ page: 2 });
  });

  it('maps async AppErrors', async () => {
    const response = await request(createValidationApp()).get('/async-error');

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('ASYNC_CONFLICT');
  });

  it('hides unexpected error messages', async () => {
    const response = await request(createValidationApp()).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('database exploded');
    expect(typeof response.body.error.requestId).toBe('string');
  });
});
