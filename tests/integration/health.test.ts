import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/app';

describe('GET /health', () => {
  it('returns ok and uptime', async () => {
    const response = await request(createApp()).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(typeof response.body.uptime).toBe('number');
  });

  it('reuses a valid x-request-id header', async () => {
    const response = await request(createApp())
      .get('/health')
      .set('x-request-id', 'req-123');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBe('req-123');
  });

  it('generates a request id when the header is missing', async () => {
    const response = await request(createApp()).get('/health');

    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});

describe('GET /ready', () => {
  it('reports the database as up', async () => {
    const response = await request(createApp()).get('/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready', database: 'up' });
  });
});
