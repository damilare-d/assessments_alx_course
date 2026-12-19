import { Types } from 'mongoose';
import { EventDoc, IEvent } from '../models/Event';
import { Reminder } from '../models/Reminder';
import { Ticket } from '../models/Ticket';
import { IUser } from '../models/User';
import { formatDuration } from '../utils/duration';
import { logger } from '../utils/logger';
import { notify } from './notification.service';

type Id = Types.ObjectId | string;
type EventLike = Pick<IEvent, 'startDate' | 'reminderOffsets'> & { _id: Types.ObjectId };

const MINUTE = 60 * 1000;

export const remindAtFor = (startDate: Date, offsetMinutes: number) =>
  new Date(startDate.getTime() - offsetMinutes * MINUTE);

/**
 * Give a ticket holder the event's default (creator-set) reminders.
 * Idempotent: buying a second ticket does not duplicate reminders.
 * Reminders whose time has already passed are skipped.
 */
export async function scheduleCreatorReminders(event: EventLike, userId: Id): Promise<void> {
  const now = Date.now();
  const ops = event.reminderOffsets
    .map((offset) => ({ offset, remindAt: remindAtFor(event.startDate, offset) }))
    .filter(({ remindAt }) => remindAt.getTime() > now)
    .map(({ offset, remindAt }) => ({
      updateOne: {
        filter: { user: userId, event: event._id, source: 'creator' as const, offsetMinutes: offset },
        update: { $setOnInsert: { remindAt, status: 'pending' as const } },
        upsert: true,
      },
    }));
  if (ops.length) await Reminder.bulkWrite(ops);
}

/**
 * Called when an event's date or default reminders change.
 * - drops pending creator reminders for offsets that were removed,
 * - adds reminders for new offsets to every ticket holder,
 * - moves every pending relative reminder (creator or eventee) to follow the new date.
 */
export async function rescheduleEventReminders(event: EventLike): Promise<void> {
  await Reminder.deleteMany({
    event: event._id,
    source: 'creator',
    status: 'pending',
    offsetMinutes: { $nin: event.reminderOffsets },
  });

  const holders = await Ticket.distinct('eventee', { event: event._id, status: { $ne: 'cancelled' } });
  for (const holder of holders) await scheduleCreatorReminders(event, holder);

  await Reminder.updateMany({ event: event._id, status: 'pending', offsetMinutes: { $ne: null } }, [
    { $set: { remindAt: { $subtract: [event.startDate, { $multiply: ['$offsetMinutes', MINUTE] }] } } },
  ]);

  // A moved reminder whose time is now in the past would fire immediately and be confusing.
  await Reminder.updateMany(
    { event: event._id, status: 'pending', offsetMinutes: { $ne: null }, remindAt: { $lte: new Date() } },
    { $set: { status: 'cancelled' } },
  );
}

export async function cancelEventReminders(eventId: Id): Promise<void> {
  await Reminder.updateMany({ event: eventId, status: 'pending' }, { $set: { status: 'cancelled' } });
}

/**
 * Sends every reminder that is due. Run by the cron job (see jobs/reminderJob.ts).
 * Each reminder is claimed atomically, so two app instances never send the same one twice.
 */
export async function processDueReminders(now = new Date()): Promise<number> {
  const due = await Reminder.find({ status: 'pending', remindAt: { $lte: now } })
    .sort({ remindAt: 1 })
    .limit(200)
    .populate<{ user: IUser & { _id: Types.ObjectId } }>('user', 'name email')
    .populate<{ event: EventDoc }>('event');

  let sent = 0;
  for (const reminder of due) {
    const claimed = await Reminder.updateOne(
      { _id: reminder._id, status: 'pending' },
      { $set: { status: 'sent', sentAt: now } },
    );
    if (claimed.modifiedCount === 0) continue;

    const { user, event } = reminder;
    if (!user || !event || event.status === 'cancelled') continue;

    const when = event.startDate.toLocaleString('en-NG', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Lagos' });
    const lead = reminder.offsetMinutes ? `starts in ${formatDuration(reminder.offsetMinutes)}` : 'is coming up';
    try {
      await notify({
        user,
        event: event._id,
        type: 'reminder',
        title: `Reminder: ${event.title} ${lead}`,
        message:
          `Hi ${user.name}, "${event.title}" ${lead}.\n` +
          `When: ${when} (WAT)\nWhere: ${event.venue}${event.city ? `, ${event.city}` : ''}\n` +
          (reminder.note ? `Your note: ${reminder.note}\n` : '') +
          'Have your ticket QR code ready at the entrance.',
      });
      sent += 1;
    } catch (err) {
      logger.error('Failed to send reminder', String(reminder._id), (err as Error).message);
    }
  }
  return sent;
}
