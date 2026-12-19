import { Request, Response } from 'express';
import { currentUser } from '../middleware/auth';
import { Event } from '../models/Event';
import { Reminder } from '../models/Reminder';
import { remindAtFor } from '../services/reminder.service';
import { badRequest, forbidden, notFound } from '../utils/AppError';
import { formatDuration } from '../utils/duration';
import { createReminderSchema, objectId, updateReminderSchema } from '../utils/validators';

function checkTime(remindAt: Date, eventStart: Date) {
  if (remindAt.getTime() <= Date.now()) throw badRequest('That reminder time has already passed');
  if (remindAt.getTime() > eventStart.getTime()) throw badRequest('A reminder must be before the event starts');
}

const present = (r: { offsetMinutes: number | null }) => ({
  ...r,
  offsetLabel: r.offsetMinutes ? `${formatDuration(r.offsetMinutes)} before` : null,
});

/**
 * Any signed-in user can set their own reminder for an upcoming event,
 * either relative to its start (offset: "3h", "2 days") or at an exact time (remindAt).
 */
export async function createReminder(req: Request, res: Response) {
  const input = createReminderSchema.parse(req.body);
  const event = await Event.findById(input.eventId);
  if (!event || event.status !== 'published') throw notFound('Event not found');

  const remindAt = input.offset !== undefined ? remindAtFor(event.startDate, input.offset) : input.remindAt!;
  checkTime(remindAt, event.startDate);

  const reminder = await Reminder.create({
    user: currentUser(req).id,
    event: event._id,
    remindAt,
    offsetMinutes: input.offset ?? null,
    source: 'eventee',
    note: input.note,
  });
  res.status(201).json({ success: true, data: present(reminder.toObject()) });
}

/** My reminders (pending by default; ?status=all for history). */
export async function myReminders(req: Request, res: Response) {
  const status = req.query.status === 'all' ? undefined : String(req.query.status ?? 'pending');
  const reminders = await Reminder.find({ user: currentUser(req).id, ...(status && { status }) })
    .populate('event', 'title startDate venue')
    .sort({ remindAt: 1 })
    .lean();
  res.json({ success: true, data: reminders.map(present) });
}

async function findOwnReminder(req: Request) {
  const reminder = await Reminder.findById(objectId.parse(req.params.id));
  if (!reminder) throw notFound('Reminder not found');
  if (String(reminder.user) !== currentUser(req).id) throw forbidden('This is not your reminder');
  return reminder;
}

/** Change any of my pending reminders, including ones the creator set by default. */
export async function updateReminder(req: Request, res: Response) {
  const reminder = await findOwnReminder(req);
  if (reminder.status !== 'pending') throw badRequest('Only pending reminders can be changed');
  const input = updateReminderSchema.parse(req.body);

  const event = await Event.findById(reminder.event);
  if (!event) throw notFound('Event not found');

  if (input.offset !== undefined) {
    reminder.offsetMinutes = input.offset;
    reminder.remindAt = remindAtFor(event.startDate, input.offset);
  } else if (input.remindAt) {
    reminder.offsetMinutes = null;
    reminder.remindAt = input.remindAt;
  }
  if (input.note !== undefined) reminder.note = input.note;
  checkTime(reminder.remindAt, event.startDate);

  reminder.source = 'eventee'; // once edited, it is the user's own reminder
  await reminder.save();
  res.json({ success: true, data: present(reminder.toObject()) });
}

/** Turn off a reminder (works for the creator's default reminders too). */
export async function deleteReminder(req: Request, res: Response) {
  const reminder = await findOwnReminder(req);
  if (reminder.status === 'pending') {
    reminder.status = 'cancelled';
    await reminder.save();
  }
  res.json({ success: true, message: 'Reminder cancelled' });
}
