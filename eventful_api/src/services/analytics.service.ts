import { PipelineStage, Types } from 'mongoose';
import { Event } from '../models/Event';
import { Payment } from '../models/Payment';
import { Ticket } from '../models/Ticket';

/**
 * Definitions used across analytics:
 * - ticketsSold: tickets issued after a successful (or free) payment
 * - buyers: distinct eventees who bought at least one ticket
 * - attendees: tickets whose QR code was scanned at the gate
 * - attendingEventees: distinct eventees with at least one scanned ticket
 * - revenue: sum of successful payments, in Naira
 */
interface TicketStats {
  ticketsSold: number;
  attendees: number;
  buyers: number;
  attendingEventees: number;
}

const ticketStatsStages: PipelineStage[] = [
  {
    $group: {
      _id: '$event',
      ticketsSold: { $sum: 1 },
      attendees: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
      buyers: { $addToSet: '$eventee' },
      attending: { $addToSet: { $cond: [{ $eq: ['$status', 'used'] }, '$eventee', '$$REMOVE'] } },
    },
  },
  {
    $project: {
      ticketsSold: 1,
      attendees: 1,
      buyers: { $size: '$buyers' },
      attendingEventees: { $size: '$attending' },
    },
  },
];

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

export async function creatorOverview(creatorId: string) {
  const creator = new Types.ObjectId(creatorId);

  const [events, perEventTickets, totals, revenue] = await Promise.all([
    Event.find({ creator }).select('title startDate status capacity price').sort({ startDate: -1 }).lean(),
    Ticket.aggregate<TicketStats & { _id: Types.ObjectId }>([
      { $match: { creator, status: { $ne: 'cancelled' } } },
      ...ticketStatsStages,
    ]),
    // All-time distinct counts must be computed across events, not summed per event.
    Ticket.aggregate<{ buyers: number; attendingEventees: number }>([
      { $match: { creator, status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: null,
          buyers: { $addToSet: '$eventee' },
          attending: { $addToSet: { $cond: [{ $eq: ['$status', 'used'] }, '$eventee', '$$REMOVE'] } },
        },
      },
      { $project: { buyers: { $size: '$buyers' }, attendingEventees: { $size: '$attending' } } },
    ]),
    Payment.aggregate<{ _id: Types.ObjectId; revenue: number }>([
      { $match: { creator, status: 'success' } },
      { $group: { _id: '$event', revenue: { $sum: '$amount' } } },
    ]),
  ]);

  const ticketsByEvent = new Map(perEventTickets.map((s) => [String(s._id), s]));
  const revenueByEvent = new Map(revenue.map((r) => [String(r._id), r.revenue]));

  const perEvent = events.map((e) => {
    const s = ticketsByEvent.get(String(e._id));
    const ticketsSold = s?.ticketsSold ?? 0;
    const attendees = s?.attendees ?? 0;
    return {
      eventId: e._id,
      title: e.title,
      startDate: e.startDate,
      status: e.status,
      capacity: e.capacity,
      ticketsSold,
      attendees,
      buyers: s?.buyers ?? 0,
      attendingEventees: s?.attendingEventees ?? 0,
      checkInRate: pct(attendees, ticketsSold),
      revenue: revenueByEvent.get(String(e._id)) ?? 0,
    };
  });

  const ticketsSold = perEvent.reduce((n, e) => n + e.ticketsSold, 0);
  const attendees = perEvent.reduce((n, e) => n + e.attendees, 0);

  return {
    totals: {
      events: events.length,
      ticketsSold,
      attendees,
      buyers: totals[0]?.buyers ?? 0,
      attendingEventees: totals[0]?.attendingEventees ?? 0,
      checkInRate: pct(attendees, ticketsSold),
      revenue: perEvent.reduce((n, e) => n + e.revenue, 0),
      currency: 'NGN',
    },
    events: perEvent,
  };
}

export async function eventAnalytics(eventId: string) {
  const id = new Types.ObjectId(eventId);

  const [event, stats, payments, salesByDay] = await Promise.all([
    Event.findById(id).select('title startDate status capacity price ticketsSold ticketsReserved').lean(),
    Ticket.aggregate<TicketStats>([{ $match: { event: id, status: { $ne: 'cancelled' } } }, ...ticketStatsStages]),
    Payment.aggregate<{ _id: string; count: number; amount: number }>([
      { $match: { event: id } },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    Ticket.aggregate<{ _id: string; tickets: number }>([
      { $match: { event: id, status: { $ne: 'cancelled' } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, tickets: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const s = stats[0] ?? { ticketsSold: 0, attendees: 0, buyers: 0, attendingEventees: 0 };
  const byStatus = Object.fromEntries(payments.map((p) => [p._id, { count: p.count, amount: p.amount }]));

  return {
    event,
    ticketsSold: s.ticketsSold,
    ticketsRemaining: event ? Math.max(event.capacity - s.ticketsSold - event.ticketsReserved, 0) : 0,
    ticketsOnHold: event?.ticketsReserved ?? 0,
    buyers: s.buyers,
    attendees: s.attendees,
    attendingEventees: s.attendingEventees,
    notYetCheckedIn: s.ticketsSold - s.attendees,
    checkInRate: pct(s.attendees, s.ticketsSold),
    revenue: byStatus.success?.amount ?? 0,
    currency: 'NGN',
    payments: byStatus,
    salesByDay: salesByDay.map((d) => ({ date: d._id, tickets: d.tickets })),
  };
}
