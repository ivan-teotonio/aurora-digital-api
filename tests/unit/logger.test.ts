import { Writable } from 'node:stream';

import pino from 'pino';
import { describe, expect, it } from 'vitest';

import { redactPaths } from '../../src/shared/logger';

function createCapturingLogger() {
  let output = '';

  const stream = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });

  const logger = pino(
    {
      level: 'info',
      redact: {
        paths: redactPaths,
        censor: '[redacted]',
      },
    },
    stream,
  );

  return {
    logger,
    read: () => JSON.parse(output.trim()) as Record<string, unknown>,
  };
}

describe('logger redaction', () => {
  it('redacts sensitive request headers', () => {
    const { logger, read } = createCapturingLogger();

    logger.info(
      {
        req: {
          headers: {
            authorization: 'Bearer super-secret-token',
            'x-api-key': 'super-secret-key',
            'x-webhook-secret': 'super-secret-webhook',
          },
        },
      },
      'incoming request',
    );

    const entry = read() as {
      req: { headers: Record<string, string> };
    };

    expect(entry.req.headers.authorization).toBe('[redacted]');
    expect(entry.req.headers['x-api-key']).toBe('[redacted]');
    expect(entry.req.headers['x-webhook-secret']).toBe('[redacted]');
  });

  it('does not redact unrelated headers', () => {
    const { logger, read } = createCapturingLogger();

    logger.info(
      {
        req: {
          headers: {
            'content-type': 'application/json',
            'x-request-id': 'req-123',
          },
        },
      },
      'incoming request',
    );

    const entry = read() as {
      req: { headers: Record<string, string> };
    };

    expect(entry.req.headers['content-type']).toBe('application/json');
    expect(entry.req.headers['x-request-id']).toBe('req-123');
  });
});
