import { HydratedDocument, Schema, Types, model } from 'mongoose';

export const TICKET_STATUSES = ['valid', 'used', 'cancelled'] as const;

/** One ticket = one admission. A purchase of N tickets creates N documents, each with its own QR code. */
export interface ITicket {
  event: Types.ObjectId;
  eventee: Types.ObjectId;
  /** Denormalised from the event so creator analytics need no join. */
  creator: Types.ObjectId;
  payment: Types.ObjectId;
  /** Secret, unguessable code encoded in the QR. */
  code: string;
  status: (typeof TICKET_STATUSES)[number];
  checkedInAt?: Date;
  checkedInBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type TicketDoc = HydratedDocument<ITicket>;

const ticketSchema = new Schema<ITicket>(
  {
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    eventee: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    code: { type: String, required: true, unique: true },
    status: { type: String, enum: TICKET_STATUSES, default: 'valid' },
    checkedInAt: Date,
    checkedInBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, versionKey: false },
);

ticketSchema.index({ creator: 1, event: 1 });
ticketSchema.index({ event: 1, eventee: 1 });

export const Ticket = model<ITicket>('Ticket', ticketSchema);
