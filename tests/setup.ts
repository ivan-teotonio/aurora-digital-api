process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public';
process.env.PAYMENT_PROVIDER = 'fake';
process.env.ENABLE_SIMULATION = 'true';
process.env.API_KEY = '';
process.env.WEBHOOK_SECRET = '';
process.env.LOG_LEVEL = 'silent';
process.env.RATE_LIMIT_MAX = '10000';
process.env.RATE_LIMIT_WINDOW_MS = '60000';
