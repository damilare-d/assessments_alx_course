import { HydratedDocument, Schema, Types, model } from 'mongoose';

export const REMINDER_STATUSES = ['pending', 'sent', 'cancelled'] as const;

/**
 * A single scheduled reminder for one user about one event.
 *
 * - source "creator": created from the event's default reminderOffsets when a ticket is bought.
 * - source "eventee": created by the user themself (relative offset or an exact time).
 * offsetMinutes is set for relative reminders so they follow the event if its date changes;
 * it is null for reminders at an exact time.
 */
export interface IReminder {
  user: Types.ObjectId;
  event: Types.ObjectId;
  remindAt: Date;
  offsetMinutes: number | null;
  source: 'creator' | 'eventee';
  note?: string;
  status: (typeof REMINDER_STATUSES)[number];
  sentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ReminderDoc = HydratedDocument<IReminder>;

const reminderSchema = new Schema<IReminder>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    remindAt: { type: Date, required: true },
    offsetMinutes: { type: Number, default: null },
    source: { type: String, enum: ['creator', 'eventee'], required: true },
    note: { type: String, trim: true, maxlength: 300 },
    status: { type: String, enum: REMINDER_STATUSES, default: 'pending' },
    sentAt: Date,
  },
  { timestamps: true, versionKey: false },
);

// The reminder job scans pending reminders that are due.
reminderSchema.index({ status: 1, remindAt: 1 });
reminderSchema.index({ event: 1, status: 1 });

export const Reminder = model<IReminder>('Reminder', reminderSchema);
