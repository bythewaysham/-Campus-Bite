import { createServer } from 'node:http';
import { app } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import {
  resetOwnerPasswordFromEnvironment,
  ResetOwnerError,
} from './owner_password_reset.js';
import { attachRealtime } from './realtime.js';
import { logger } from './logger.js';

try {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
  try {
    const resetResult = await resetOwnerPasswordFromEnvironment({
      db: prisma,
      env: process.env,
    });
    if (resetResult !== 'not_configured') {
      logger.info({ result: resetResult }, 'Configured owner password reset');
    }
  } catch (error) {
    logger.error(
      {
        error:
          error instanceof ResetOwnerError
            ? error.message
            : 'Backend/database error',
      },
      'Configured owner password reset failed',
    );
  }
  const server = createServer(app);
  attachRealtime(server);
  server.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ port: config.PORT }, 'CampusBite API listening');
  });
} catch (error) {
  logger.error({ err: error }, 'Could not connect to PostgreSQL');
  process.exitCode = 1;
  await prisma.$disconnect();
}
