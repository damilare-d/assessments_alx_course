import { app } from './app';
import { closeCache, initCache } from './config/cache';
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import { startHoldReleaseJob } from './jobs/holdJob';
import { startReminderJob } from './jobs/reminderJob';
import { logger } from './utils/logger';

async function start() {
  await connectDB(env.mongoUri);
  logger.info('Connected to MongoDB');
  await initCache(env.redisUrl);

  const jobs = [startReminderJob(env.reminderCron), startHoldReleaseJob()];
  const server = app.listen(env.port, () => {
    logger.info(`Eventful API running on port ${env.port}. Docs: ${env.appUrl}/api/docs`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    jobs.forEach((job) => job.stop());
    server.close();
    await Promise.allSettled([disconnectDB(), closeCache()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});
