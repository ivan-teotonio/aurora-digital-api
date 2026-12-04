import { createApp } from './app';
import { env } from './config/env';
import { logger } from './shared/logger';
import { prisma } from './shared/prisma';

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

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.info({ signal }, 'Shutting down HTTP server');

  const forceExitTimer = setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);

  forceExitTimer.unref();

  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'Error while closing HTTP server');
      clearTimeout(forceExitTimer);
      process.exit(1);
    }

    prisma
      .$disconnect()
      .then(() => {
        logger.info('HTTP server stopped');
        clearTimeout(forceExitTimer);
        process.exit(0);
      })
      .catch((disconnectError: unknown) => {
        logger.error(
          { err: disconnectError },
          'Error while disconnecting Prisma',
        );
        clearTimeout(forceExitTimer);
        process.exit(1);
      });
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
