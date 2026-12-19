import { HydratedDocument, Schema, Types, model } from 'mongoose';

/**
 * refunded: paid after the seat hold expired and the event had sold out in the meantime,
 *           so the money was returned through Paystack instead of issuing a ticket.
 * refund_pending: as above, but the automatic refund call failed and needs manual action.
 */
export const PAYMENT_STATUSES = ['pending', 'success', 'failed', 'abandoned', 'refunded', 'refund_pending'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface IPayment {
  reference: string;
  event: Types.ObjectId;
  eventee: Types.ObjectId;
  creator: Types.ObjectId;
  quantity: number;
  unitPrice: number;
  /** Total in Naira (Paystack receives it in kobo). */
  amount: number;
  currency: string;
  provider: 'paystack' | 'free';
  status: PaymentStatus;
  authorizationUrl?: string;
  accessCode?: string;
  channel?: string;
  gatewayResponse?: string;
  paidAt?: Date;
  /** True while this checkout is holding seats on the event (see Event.ticketsReserved). */
  holdActive: boolean;
  holdExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentDoc = HydratedDocument<IPayment>;

const paymentSchema = new Schema<IPayment>(
  {
    reference: { type: String, required: true, unique: true },
    event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    eventee: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    creator: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    provider: { type: String, enum: ['paystack', 'free'], required: true },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    authorizationUrl: String,
    accessCode: String,
    channel: String,
    gatewayResponse: String,
    paidAt: Date,
    holdActive: { type: Boolean, default: false },
    holdExpiresAt: Date,
  },
  { timestamps: true, versionKey: false },
);

paymentSchema.index({ creator: 1, event: 1, status: 1 });
// The hold-release job looks for expired holds.
paymentSchema.index({ holdActive: 1, holdExpiresAt: 1 });

export const Payment = model<IPayment>('Payment', paymentSchema);
