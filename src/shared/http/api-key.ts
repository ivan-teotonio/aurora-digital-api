import { timingSafeEqual } from 'node:crypto';

import type { RequestHandler } from 'express';

import { AppError } from '../errors/app-error';

function secureEquals(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);

  return (
    providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer)
  );
}

/**
 * Protects administrative routes with the optional `x-api-key` header.
 *
 * When the configured key is empty the API stays open for evaluation. The
 * comparison is timing-safe to avoid leaking the key through response timing.
 */
export function apiKeyGuard(apiKey: string): RequestHandler {
  return (req, _res, next) => {
    if (!apiKey) {
      next();
      return;
    }

    const provided = req.header('x-api-key');

    if (provided === undefined || !secureEquals(provided, apiKey)) {
      next(new AppError(401, 'UNAUTHORIZED', 'API key inválida ou ausente'));
      return;
    }

    next();
  };
}
