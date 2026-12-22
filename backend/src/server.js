import { createServer } from 'node:http';
import { app } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { attachRealtime } from './realtime.js';
import { logger } from './logger.js';

try {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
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
