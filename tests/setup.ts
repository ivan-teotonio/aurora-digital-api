process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://aurora:aurora@localhost:5432/aurora_test?schema=public';
process.env.PAYMENT_PROVIDER = 'fake';
process.env.ENABLE_SIMULATION = 'true';
process.env.API_KEY = '';
process.env.LOG_LEVEL = 'silent';
