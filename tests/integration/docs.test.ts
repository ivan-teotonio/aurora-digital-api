import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';

describe('openapi', () => {
  it('serves a valid spec with the core paths', async () => {
    const response = await request(createApp()).get('/openapi.json');

    expect(response.status).toBe(200);
    expect(response.body.openapi).toMatch(/^3\./);
    expect(response.body.paths['/api/v1/payments']).toBeDefined();
    await expect(SwaggerParser.validate(response.body)).resolves.toBeDefined();
  });

  it('documents every MVP endpoint', async () => {
    const response = await request(createApp()).get('/openapi.json');
    const paths = response.body.paths as Record<string, object>;

    for (const path of [
      '/health',
      '/ready',
      '/api/v1/payments',
      '/api/v1/payments/{id}',
      '/api/v1/payments/{id}/sync',
      '/api/v1/payments/{id}/simulate',
      '/api/v1/payments/{id}/cancel',
      '/api/v1/webhooks/juntos-sefaz',
    ]) {
      expect(paths[path], `missing path ${path}`).toBeDefined();
    }
  });

  it('serves Swagger UI', async () => {
    const response = await request(createApp()).get('/docs/');

    expect(response.status).toBe(200);
    expect(response.text).toContain('swagger');
  });
});
