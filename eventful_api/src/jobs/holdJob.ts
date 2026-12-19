import cron, { ScheduledTask } from 'node-cron';
import { releaseExpiredHolds } from '../services/payment.service';
import { logger } from '../utils/logger';

/** Every minute, gives back seats held by checkouts that were not paid in time. */
export function startHoldReleaseJob(): ScheduledTask {
  let running = false;
  return cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const released = await releaseExpiredHolds();
      if (released) logger.info(`Hold job: released ${released} expired checkout hold(s)`);
    } catch (err) {
      logger.error('Hold job failed:', (err as Error).message);
    } finally {
      running = false;
    }
  });
}
