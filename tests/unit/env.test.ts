import { describe, expect, it } from 'vitest';

import { parseEnv } from '../../src/config/env';

describe('parseEnv', () => {
  it('applies development defaults', () => {
    const env = parseEnv({});

    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      PAYMENT_PROVIDER: 'juntos-efaz',
      ENABLE_SIMULATION: false,
      API_KEY: '',
      CORS_ORIGIN: '*',
      LOG_LEVEL: 'info',
      RATE_LIMIT_WINDOW_MS: 60000,
      RATE_LIMIT_MAX: 120,
    });
    expect(env.JUNTOS_EFAZ_TOKEN).toBe('');
  });

  it('parses numbers and booleans from strings', () => {
    const env = parseEnv({
      PORT: '4000',
      ENABLE_SIMULATION: 'true',
      RATE_LIMIT_MAX: '30',
      JUNTOS_EFAZ_TIMEOUT_MS: '5000',
    });

    expect(env.PORT).toBe(4000);
    expect(env.ENABLE_SIMULATION).toBe(true);
    expect(env.RATE_LIMIT_MAX).toBe(30);
    expect(env.JUNTOS_EFAZ_TIMEOUT_MS).toBe(5000);
  });

  it('rejects invalid values', () => {
    expect(() => parseEnv({ PORT: 'not-a-number' })).toThrow(/PORT/);
    expect(() => parseEnv({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => parseEnv({ ENABLE_SIMULATION: 'yes' })).toThrow(
      /ENABLE_SIMULATION/,
    );
    expect(() => parseEnv({ PAYMENT_PROVIDER: 'other' })).toThrow(
      /PAYMENT_PROVIDER/,
    );
  });

  it('does not leak secret values in the error message', () => {
    const secret = 'super-secret-token';

    expect(() =>
      parseEnv({ PORT: 'not-a-number', JUNTOS_EFAZ_TOKEN: secret }),
    ).toThrowError(
      expect.objectContaining({
        message: expect.not.stringContaining(secret),
      }),
    );
  });
});
