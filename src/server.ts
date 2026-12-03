import { createApp } from './app';
import { env } from './config/env';
import { logger } from './shared/logger';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, environment: env.NODE_ENV },
    'HTTP server started',
  );
});

server.on('error', (error) => {
  logger.error({ err: error }, 'HTTP server failed to start');
  process.exitCode = 1;
});
