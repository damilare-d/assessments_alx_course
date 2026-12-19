import cron, { ScheduledTask } from 'node-cron';
import { processDueReminders } from '../services/reminder.service';
import { logger } from '../utils/logger';

/** Runs the reminder sender on a schedule (every minute by default, see REMINDER_CRON). */
export function startReminderJob(schedule: string): ScheduledTask {
  let running = false;
  return cron.schedule(schedule, async () => {
    if (running) return; // never overlap runs
    running = true;
    try {
      const sent = await processDueReminders();
      if (sent) logger.info(`Reminder job: sent ${sent} reminder(s)`);
    } catch (err) {
      logger.error('Reminder job failed:', (err as Error).message);
    } finally {
      running = false;
    }
  });
}
