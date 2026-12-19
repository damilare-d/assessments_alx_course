import { HydratedDocument, Schema, Types, model } from 'mongoose';

export const EVENT_CATEGORIES = [
  'concert',
  'theater',
  'sports',
  'culture',
  'conference',
  'festival',
  'comedy',
  'other',
] as const;

export const EVENT_STATUSES = ['published', 'cancelled'] as const;

export interface IEvent {
  title: string;
  description: string;
  category: (typeof EVENT_CATEGORIES)[number];
  venue: string;
  city?: string;
  startDate: Date;
  endDate?: Date;
  /** Ticket price in Naira. 0 means a free event (no Paystack checkout). */
  price: number;
  currency: string;
  capacity: number;
  ticketsSold: number;
  /** Seats held by checkouts in progress. Available = capacity - ticketsSold - ticketsReserved. */
  ticketsReserved: number;
  /** Default reminders, in minutes before startDate, set by the creator for every ticket holder. */
  reminderOffsets: number[];
  imageUrl?: string;
  status: (typeof EVENT_STATUSES)[number];
  creator: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type EventDoc = HydratedDocument<IEvent>;

const eventSchema = new Schema<IEvent>(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    category: { type: String, enum: EVENT_CATEGORIES, default: 'other' },
    venue: { type: String, required: true, trim: true },
    city: { type: String, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    capacity: { type: Number, required: true, min: 1 },
    ticketsSold: { type: Number, default: 0, min: 0 },
    ticketsReserved: { type: Number, default: 0, min: 0 },
    reminderOffsets: { type: [Number], default: [1440] },
    imageUrl: { type: String, trim: true },
    status: { type: String, enum: EVENT_STATUSES, default: 'published' },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true, versionKey: false },
);

eventSchema.index({ status: 1, startDate: 1 });
eventSchema.index({ title: 'text', description: 'text', venue: 'text', city: 'text' });

export const Event = model<IEvent>('Event', eventSchema);
