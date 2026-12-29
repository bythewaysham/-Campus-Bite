import { createServer } from 'node:http';
import { app } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import {
  setupOwnerAccountFromEnvironment,
  ResetOwnerError,
} from './owner_password_reset.js';
import { attachRealtime } from './realtime.js';
import { logger } from './logger.js';

try {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
  try {
    const setupResult = await setupOwnerAccountFromEnvironment({
      db: prisma,
      env: process.env,
    });
    if (setupResult !== 'not_configured') {
      logger.info({ result: setupResult }, 'Configured owner account setup');
    }
  } catch (error) {
    logger.error(
      {
        error:
          error instanceof ResetOwnerError
            ? error.message
            : 'Backend/database error',
      },
      'Configured owner account setup failed',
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
