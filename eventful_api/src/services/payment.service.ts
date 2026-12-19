import crypto from 'crypto';
import { Types } from 'mongoose';
import { cache, cacheKeys } from '../config/cache';
import { env } from '../config/env';
import { Event } from '../models/Event';
import { Payment, PaymentDoc } from '../models/Payment';
import { Ticket, TicketDoc } from '../models/Ticket';
import { AppError, badRequest, notFound } from '../utils/AppError';
import { logger } from '../utils/logger';
import { notify } from './notification.service';
import { paystack } from './paystack.service';
import { generateTicketCode } from './qr.service';
import { scheduleCreatorReminders } from './reminder.service';

/*
 * How overbooking is prevented
 * ----------------------------
 * 1. Starting a checkout HOLDS the seats with one atomic update on the event:
 *      ticketsReserved += qty   only if   ticketsSold + ticketsReserved + qty <= capacity
 *    MongoDB applies this to one document atomically, so two buyers can never hold the
 *    same last seat, however many requests arrive at once.
 * 2. A successful payment converts its hold into sold tickets. A failed or abandoned payment,
 *    or a hold older than HOLD_MINUTES (released by the hold job), gives the seats back.
 * 3. Paystack checkout links do not expire, so someone can still pay after their hold was
 *    released. Then we try to take a free seat atomically; if there is none, the payment is
 *    refunded through Paystack instead of issuing a ticket that does not exist.
 */
export const HOLD_MINUTES = 30;

interface Buyer {
  id: string;
  email: string;
  name: string;
}

type Result = { payment: PaymentDoc; tickets: TicketDoc[] };

export const newReference = () => `EVT-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
export const toKobo = (naira: number) => Math.round(naira * 100);

export async function invalidateEventCaches(eventId: string, creatorId: string) {
  await Promise.all([
    cache.del(cacheKeys.event(eventId)),
    cache.delByPrefix(cacheKeys.eventListPrefix),
    cache.delByPrefix(cacheKeys.analyticsPrefix(creatorId)),
  ]);
}

/** Atomically reserve `quantity` seats. Returns false if they are not available. */
async function holdSeats(eventId: Types.ObjectId, quantity: number): Promise<boolean> {
  const res = await Event.updateOne(
    {
      _id: eventId,
      status: 'published',
      $expr: { $lte: [{ $add: ['$ticketsSold', '$ticketsReserved', quantity] }, '$capacity'] },
    },
    { $inc: { ticketsReserved: quantity } },
  );
  return res.modifiedCount === 1;
}

/**
 * Give a checkout's held seats back. Idempotent: the payment's holdActive flag is
 * cleared atomically first, so the seats are only returned once.
 */
export async function releaseHold(paymentId: Types.ObjectId): Promise<boolean> {
  const payment = await Payment.findOneAndUpdate({ _id: paymentId, holdActive: true }, { $set: { holdActive: false } });
  if (!payment) return false;
  await Event.updateOne({ _id: payment.event }, { $inc: { ticketsReserved: -payment.quantity } });
  await invalidateEventCaches(String(payment.event), String(payment.creator));
  return true;
}

/** Releases holds of checkouts that were not paid within HOLD_MINUTES. Run by the hold job. */
export async function releaseExpiredHolds(now = new Date()): Promise<number> {
  const expired = await Payment.find({ holdActive: true, holdExpiresAt: { $lte: now } }).select('_id').limit(500).lean();
  let released = 0;
  for (const p of expired) if (await releaseHold(p._id)) released += 1;
  return released;
}

/**
 * Step 1 of buying tickets.
 * - Free events: tickets are issued immediately.
 * - Paid events: seats are held, a pending Payment is stored and a Paystack checkout URL is returned.
 */
export async function startCheckout(buyer: Buyer, eventId: string, quantity: number): Promise<Result> {
  const event = await Event.findById(eventId);
  if (!event) throw notFound('Event not found');
  if (event.status !== 'published') throw badRequest('This event has been cancelled');
  if (event.startDate.getTime() <= Date.now()) throw badRequest('This event has already started');

  if (!(await holdSeats(event._id, quantity))) {
    const fresh = (await Event.findById(event._id).lean()) ?? event;
    const free = fresh.capacity - fresh.ticketsSold - fresh.ticketsReserved;
    if (fresh.ticketsSold >= fresh.capacity) throw badRequest('This event is sold out');
    if (free <= 0) {
      throw badRequest('All remaining tickets are being paid for by other buyers. Please try again in a few minutes.');
    }
    throw badRequest(`Only ${free} ticket(s) left`);
  }

  const amount = event.price * quantity;
  let payment: PaymentDoc;
  try {
    payment = await Payment.create({
      reference: newReference(),
      event: event._id,
      eventee: buyer.id,
      creator: event.creator,
      quantity,
      unitPrice: event.price,
      amount,
      currency: event.currency,
      provider: amount === 0 ? 'free' : 'paystack',
      holdActive: true,
      holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60 * 1000),
    });
  } catch (err) {
    await Event.updateOne({ _id: event._id }, { $inc: { ticketsReserved: -quantity } });
    throw err;
  }
  await invalidateEventCaches(String(event._id), String(event.creator));

  if (amount === 0) {
    return fulfilPayment(payment, { channel: 'free', gatewayResponse: 'Free event' });
  }

  try {
    const checkout = await paystack.initializeTransaction({
      email: buyer.email,
      amountKobo: toKobo(amount),
      reference: payment.reference,
      callbackUrl: env.paystack.callbackUrl || `${env.appUrl}/api/payments/callback`,
      metadata: { eventId: String(event._id), eventTitle: event.title, quantity, eventeeId: buyer.id },
    });
    payment.authorizationUrl = checkout.authorizationUrl;
    payment.accessCode = checkout.accessCode;
    await payment.save();
    return { payment, tickets: [] };
  } catch (err) {
    await Payment.updateOne(
      { _id: payment._id },
      { $set: { status: 'failed', gatewayResponse: err instanceof Error ? err.message : 'Paystack initialisation failed' } },
    );
    await releaseHold(payment._id);
    throw err;
  }
}

/**
 * Step 2: confirm with Paystack and issue tickets. Safe to call many times for the same
 * reference (callback redirect, manual verify and webhook can all arrive): tickets are only issued once.
 */
export async function verifyAndFulfil(reference: string): Promise<Result> {
  const payment = await Payment.findOne({ reference });
  if (!payment) throw notFound('Payment not found');

  if (payment.status !== 'pending') {
    return { payment, tickets: await Ticket.find({ payment: payment._id }) };
  }

  const tx = await paystack.verifyTransaction(reference);

  if (tx.status !== 'success') {
    if (tx.status === 'failed' || tx.status === 'abandoned') {
      payment.status = tx.status;
      payment.gatewayResponse = tx.gatewayResponse;
      await payment.save();
      await releaseHold(payment._id);
    }
    return { payment, tickets: [] };
  }

  if (tx.amountKobo !== toKobo(payment.amount) || tx.currency !== payment.currency) {
    payment.status = 'failed';
    payment.gatewayResponse = `Amount mismatch: expected ${toKobo(payment.amount)} kobo, got ${tx.amountKobo}`;
    await payment.save();
    await releaseHold(payment._id);
    throw new AppError(400, 'Payment amount does not match the order');
  }

  return fulfilPayment(payment, {
    channel: tx.channel,
    gatewayResponse: tx.gatewayResponse,
    paidAt: tx.paidAt ? new Date(tx.paidAt) : new Date(),
  });
}

/**
 * Turns the payment's seats into sold tickets. Returns false if the seats are gone
 * (hold expired and the event sold out meanwhile).
 */
async function claimSeats(payment: PaymentDoc): Promise<boolean> {
  // Normal case: convert our own hold. Clearing holdActive atomically means the hold job
  // cannot release these seats at the same moment.
  const ownHold = await Payment.updateOne({ _id: payment._id, holdActive: true }, { $set: { holdActive: false } });
  if (ownHold.modifiedCount === 1) {
    await Event.updateOne({ _id: payment.event }, { $inc: { ticketsSold: payment.quantity, ticketsReserved: -payment.quantity } });
    return true;
  }
  // Late payment: the hold was released, so take free seats only if there are any.
  const res = await Event.updateOne(
    {
      _id: payment.event,
      $expr: { $lte: [{ $add: ['$ticketsSold', '$ticketsReserved', payment.quantity] }, '$capacity'] },
    },
    { $inc: { ticketsSold: payment.quantity } },
  );
  return res.modifiedCount === 1;
}

async function refundSoldOut(payment: PaymentDoc): Promise<Result> {
  let status: 'refunded' | 'refund_pending' = 'refunded';
  let note = 'Event sold out before payment completed; refunded';
  if (payment.provider === 'paystack') {
    try {
      await paystack.refundTransaction(payment.reference);
    } catch (err) {
      status = 'refund_pending';
      note = `Event sold out; automatic refund failed (${(err as Error).message}). Refund manually.`;
      logger.error(`Refund failed for ${payment.reference}:`, (err as Error).message);
    }
  }
  const updated = await Payment.findByIdAndUpdate(payment._id, { $set: { status, gatewayResponse: note } }, { new: true });

  const owner = await Payment.findById(payment._id).populate<{ eventee: { _id: Types.ObjectId; email: string } }>('eventee', 'email');
  const event = await Event.findById(payment.event).select('title').lean();
  if (owner?.eventee) {
    await notify({
      user: owner.eventee,
      event: payment.event,
      type: 'ticket',
      title: `Refund: ${event?.title ?? 'event'} sold out`,
      message:
        `Sorry, "${event?.title ?? 'this event'}" sold out before your payment was completed, so no ticket was issued. ` +
        `Your payment of ₦${payment.amount.toLocaleString('en-NG')} ${status === 'refunded' ? 'has been refunded' : 'will be refunded shortly'}.`,
    }).catch((err) => logger.error('Refund notification failed:', (err as Error).message));
  }
  await invalidateEventCaches(String(payment.event), String(payment.creator));
  return { payment: updated ?? payment, tickets: [] };
}

async function fulfilPayment(
  payment: PaymentDoc,
  info: { channel?: string; gatewayResponse?: string; paidAt?: Date },
): Promise<Result> {
  // Atomic claim: only one caller can move the payment out of "pending".
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: 'pending' },
    { $set: { status: 'success', paidAt: info.paidAt ?? new Date(), channel: info.channel, gatewayResponse: info.gatewayResponse } },
    { new: true },
  );
  if (!claimed) {
    const current = (await Payment.findById(payment._id)) ?? payment;
    return { payment: current, tickets: await Ticket.find({ payment: payment._id }) };
  }

  if (!(await claimSeats(claimed))) return refundSoldOut(claimed);

  const tickets = await Ticket.insertMany(
    Array.from({ length: claimed.quantity }, () => ({
      event: claimed.event,
      eventee: claimed.eventee,
      creator: claimed.creator,
      payment: claimed._id,
      code: generateTicketCode(),
    })),
  );

  await invalidateEventCaches(String(claimed.event), String(claimed.creator));

  const event = await Event.findById(claimed.event);
  if (event) {
    await scheduleCreatorReminders(event, claimed.eventee);
    const owner = await Payment.findById(claimed._id).populate<{ eventee: { _id: Types.ObjectId; email: string } }>(
      'eventee',
      'email',
    );
    if (owner?.eventee) {
      await notify({
        user: owner.eventee,
        event: event._id,
        type: 'ticket',
        title: `Your ticket${claimed.quantity > 1 ? 's' : ''} for ${event.title}`,
        message:
          `You have ${claimed.quantity} ticket(s) for "${event.title}" on ${event.startDate.toUTCString()}. ` +
          'Open "My tickets" in Eventful to see your QR code(s).',
      }).catch((err) => logger.error('Ticket notification failed:', (err as Error).message));
    }
  }

  const fresh = await Payment.findById(claimed._id);
  return { payment: fresh ?? claimed, tickets: tickets as unknown as TicketDoc[] };
}
