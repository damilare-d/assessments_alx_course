import { Request, Response } from 'express';
import { cache, cacheKeys } from '../config/cache';
import { currentUser } from '../middleware/auth';
import { IEvent } from '../models/Event';
import { Ticket, TicketDoc } from '../models/Ticket';
import { startCheckout } from '../services/payment.service';
import { extractTicketCode, qrDataUrl, qrPng } from '../services/qr.service';
import { badRequest, conflict, forbidden, notFound } from '../utils/AppError';
import { checkoutSchema, objectId, verifyTicketSchema } from '../utils/validators';

/** Eventee: buy ticket(s) for an event. Paid events return a Paystack checkout URL. */
export async function buyTickets(req: Request, res: Response) {
  const eventId = objectId.parse(req.params.id);
  const { quantity } = checkoutSchema.parse(req.body ?? {});
  const user = currentUser(req);

  const { payment, tickets } = await startCheckout(user, eventId, quantity);

  if (payment.provider === 'free') {
    return res.status(201).json({
      success: true,
      message: 'Free event: your tickets are confirmed',
      data: { payment, tickets: await withQr(tickets) },
    });
  }

  res.status(201).json({
    success: true,
    message: 'Complete payment at authorizationUrl, then your tickets and QR codes will be issued',
    data: {
      reference: payment.reference,
      amount: payment.amount,
      currency: payment.currency,
      authorizationUrl: payment.authorizationUrl,
      accessCode: payment.accessCode,
    },
  });
}

async function withQr(tickets: TicketDoc[]) {
  return Promise.all(
    tickets.map(async (t) => ({ ...t.toObject(), qrCode: await qrDataUrl(String(t._id), t.code) })),
  );
}

/** Eventee: all my tickets (the events I can attend), upcoming first. */
export async function myTickets(req: Request, res: Response) {
  const tickets = await Ticket.find({ eventee: currentUser(req).id })
    .populate<{ event: IEvent }>('event', 'title venue city startDate endDate status imageUrl')
    .sort({ createdAt: -1 })
    .lean();

  const now = Date.now();
  const upcoming = tickets.filter((t) => t.event && new Date(t.event.startDate).getTime() >= now);
  const past = tickets.filter((t) => t.event && new Date(t.event.startDate).getTime() < now);
  upcoming.sort((a, b) => new Date(a.event.startDate).getTime() - new Date(b.event.startDate).getTime());

  res.json({ success: true, data: { upcoming, past } });
}

async function findViewableTicket(req: Request) {
  const ticket = await Ticket.findById(objectId.parse(req.params.id)).populate('event', 'title venue city startDate status');
  if (!ticket) throw notFound('Ticket not found');
  const { id } = currentUser(req);
  if (String(ticket.eventee) !== id) throw forbidden('This is not your ticket');
  return ticket;
}

/** Eventee: one ticket with its QR code as a data URL. */
export async function getTicket(req: Request, res: Response) {
  const ticket = await findViewableTicket(req);
  res.json({ success: true, data: { ...ticket.toObject(), qrCode: await qrDataUrl(String(ticket._id), ticket.code) } });
}

/** Eventee: the QR code as a PNG image (handy for printing or saving to the phone). */
export async function getTicketQrImage(req: Request, res: Response) {
  const ticket = await findViewableTicket(req);
  res.type('png').set('Cache-Control', 'private, max-age=86400').send(await qrPng(ticket.code));
}

/**
 * Creator: scan a QR code at the gate.
 * A ticket can only be checked in once; scanning it again returns 409 with the first check-in time.
 */
export async function verifyTicket(req: Request, res: Response) {
  const { code: scanned, eventId } = verifyTicketSchema.parse(req.body);
  const code = extractTicketCode(scanned);
  const user = currentUser(req);

  const ticket = await Ticket.findOne({ code })
    .populate<{ event: IEvent & { _id: unknown } }>('event', 'title startDate status')
    .populate('eventee', 'name email');
  if (!ticket) throw notFound('Invalid ticket: this QR code does not belong to any Eventful ticket');
  if (String(ticket.creator) !== user.id) throw forbidden('This ticket is for an event you did not create');
  if (eventId && String(ticket.event._id) !== eventId) {
    throw badRequest(`Wrong event: this ticket is for "${ticket.event.title}"`);
  }
  if (ticket.event.status === 'cancelled') throw badRequest('This event has been cancelled');
  if (ticket.status === 'cancelled') throw badRequest('This ticket has been cancelled');

  // Atomic, so two gate scanners cannot both admit the same ticket.
  const checkedIn = await Ticket.findOneAndUpdate(
    { _id: ticket._id, status: 'valid' },
    { $set: { status: 'used', checkedInAt: new Date(), checkedInBy: user.id } },
    { new: true },
  );
  if (!checkedIn) {
    const current = await Ticket.findById(ticket._id).lean();
    throw conflict('Ticket already used', { checkedInAt: current?.checkedInAt, eventee: ticket.eventee });
  }

  await cache.delByPrefix(cacheKeys.analyticsPrefix(user.id));

  res.json({
    success: true,
    message: 'Valid ticket: admit eventee',
    data: {
      ticketId: checkedIn._id,
      status: checkedIn.status,
      checkedInAt: checkedIn.checkedInAt,
      event: { _id: ticket.event._id, title: ticket.event.title },
      eventee: ticket.eventee,
    },
  });
}
