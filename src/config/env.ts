import 'dotenv/config';
import { z } from 'zod';

const booleanFromString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .default(false);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://aurora:aurora@localhost:5432/aurora?schema=public'),
  PAYMENT_PROVIDER: z.enum(['juntos-efaz', 'fake']).default('juntos-efaz'),
  JUNTOS_EFAZ_BASE_URL: z
    .string()
    .url()
    .default('https://www.juntosefaz.com.br/gateway/api/v1'),
  JUNTOS_EFAZ_TOKEN: z.string().default(''),
  JUNTOS_EFAZ_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  ENABLE_SIMULATION: booleanFromString,
  API_KEY: z.string().default(''),
  WEBHOOK_SECRET: z.string().default(''),
  CORS_ORIGIN: z.string().default('*'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(raw);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');

    // Never include raw values here: they may contain secrets.
    throw new Error(`Invalid environment configuration - ${issues}`);
  }

  return result.data;
}

export const env = parseEnv();
