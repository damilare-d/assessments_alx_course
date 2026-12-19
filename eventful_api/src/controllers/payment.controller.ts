import { Request, Response } from 'express';
import { FilterQuery, Types } from 'mongoose';
import { currentUser } from '../middleware/auth';
import { IPayment, Payment } from '../models/Payment';
import { paystack } from '../services/paystack.service';
import { verifyAndFulfil } from '../services/payment.service';
import { forbidden } from '../utils/AppError';
import { logger } from '../utils/logger';
import { pageQuery, paymentsQuery } from '../utils/validators';

/** Eventee: confirm a payment by reference and receive the tickets. */
export async function verifyPayment(req: Request, res: Response) {
  const reference = String(req.params.reference);
  const { payment, tickets } = await verifyAndFulfil(reference);
  if (String(payment.eventee) !== currentUser(req).id) throw forbidden('This payment is not yours');

  res.json({
    success: true,
    message:
      payment.status === 'success'
        ? 'Payment successful, tickets issued'
        : payment.status === 'refunded' || payment.status === 'refund_pending'
          ? 'The event sold out before your payment completed, so your payment is being refunded'
          : `Payment ${payment.status}`,
    data: { payment, tickets },
  });
}

/** Paystack redirects the buyer here after checkout (callback_url). */
export async function paymentCallback(req: Request, res: Response) {
  const reference = String(req.query.reference ?? req.query.trxref ?? '');
  let title = 'Payment not found';
  let body = 'We could not find this payment.';
  if (reference) {
    try {
      const { payment, tickets } = await verifyAndFulfil(reference);
      if (payment.status === 'success') {
        title = 'Payment successful';
        body = `${tickets.length} ticket(s) issued. Open "My tickets" in Eventful to see your QR code(s).`;
      } else if (payment.status === 'refunded' || payment.status === 'refund_pending') {
        title = 'Sorry, this event sold out';
        body = 'The last tickets were taken before your payment completed, so no ticket was issued and your payment is being refunded.';
      } else {
        title = `Payment ${payment.status}`;
        body = 'Your payment was not completed. You have not been charged for any tickets.';
      }
    } catch (err) {
      logger.error('Payment callback failed:', (err as Error).message);
      body = 'We could not confirm this payment yet. Please check "My tickets" again shortly.';
    }
  }
  const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  res.type('html').send(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>` +
      '<style>body{font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;text-align:center;color:#1f2937}h1{font-size:1.5rem}</style></head>' +
      `<body><h1>${escape(title)}</h1><p>${escape(body)}</p><p><small>Reference: ${escape(reference || '-')}</small></p></body></html>`,
  );
}

/**
 * Paystack webhook. Configure https://<your-host>/api/payments/webhook in the Paystack dashboard.
 * The signature is checked against the raw body, and the transaction is re-verified with Paystack
 * before any ticket is issued.
 */
export async function paystackWebhook(req: Request, res: Response) {
  const signature = req.header('x-paystack-signature');
  if (!paystack.verifyWebhookSignature(req.rawBody, signature)) {
    return res.status(401).json({ success: false, message: 'Invalid signature' });
  }

  const { event, data } = (req.body ?? {}) as { event?: string; data?: { reference?: string } };
  if (event === 'charge.success' && data?.reference) {
    try {
      await verifyAndFulfil(data.reference);
    } catch (err) {
      // Still answer 200 so Paystack does not retry a payment we will never recognise.
      logger.error('Webhook processing failed:', (err as Error).message);
    }
  }
  res.sendStatus(200);
}

/** Creator: payments for all my events (filter by eventId / status), with totals. */
export async function creatorPayments(req: Request, res: Response) {
  const q = paymentsQuery.parse(req.query);
  const creator = new Types.ObjectId(currentUser(req).id);

  const filter: FilterQuery<IPayment> = { creator };
  if (q.eventId) filter.event = new Types.ObjectId(q.eventId);
  if (q.status) filter.status = q.status;

  const summaryMatch: FilterQuery<IPayment> = { creator, ...(q.eventId && { event: new Types.ObjectId(q.eventId) }) };

  const [items, total, summary] = await Promise.all([
    Payment.find(filter)
      .select('-accessCode -authorizationUrl')
      .populate('eventee', 'name email')
      .populate('event', 'title startDate')
      .sort({ createdAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    Payment.countDocuments(filter),
    Payment.aggregate<{ _id: string; count: number; amount: number; tickets: number }>([
      { $match: summaryMatch },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' }, tickets: { $sum: '$quantity' } } },
    ]),
  ]);

  const byStatus = Object.fromEntries(summary.map((s) => [s._id, { count: s.count, amount: s.amount, tickets: s.tickets }]));

  res.json({
    success: true,
    data: items,
    summary: {
      totalRevenue: byStatus.success?.amount ?? 0,
      currency: 'NGN',
      successfulPayments: byStatus.success?.count ?? 0,
      ticketsPaidFor: byStatus.success?.tickets ?? 0,
      byStatus,
    },
    pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) },
  });
}

/** Eventee: my payment history. */
export async function myPayments(req: Request, res: Response) {
  const { page, limit } = pageQuery.parse(req.query);
  const filter = { eventee: currentUser(req).id };
  const [items, total] = await Promise.all([
    Payment.find(filter)
      .select('-accessCode')
      .populate('event', 'title startDate')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}
