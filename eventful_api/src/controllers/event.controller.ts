import crypto from 'crypto';
import { Request, Response } from 'express';
import { FilterQuery, SortOrder } from 'mongoose';
import { cache, cacheKeys } from '../config/cache';
import { currentUser } from '../middleware/auth';
import { EventDoc, Event, IEvent } from '../models/Event';
import { Ticket } from '../models/Ticket';
import { User } from '../models/User';
import { notify } from '../services/notification.service';
import { invalidateEventCaches } from '../services/payment.service';
import { cancelEventReminders, rescheduleEventReminders } from '../services/reminder.service';
import { buildShareLinks } from '../services/share.service';
import { badRequest, forbidden, notFound } from '../utils/AppError';
import { formatDuration } from '../utils/duration';
import { logger } from '../utils/logger';
import { createEventSchema, listEventsQuery, objectId, pageQuery, updateEventSchema } from '../utils/validators';

const EVENT_TTL = 300;
const LIST_TTL = 60;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Adds derived, client-friendly fields. */
function present(event: IEvent & { _id: unknown }) {
  return {
    ...event,
    ticketsRemaining: Math.max(event.capacity - event.ticketsSold - (event.ticketsReserved ?? 0), 0),
    reminders: event.reminderOffsets.map(formatDuration),
  };
}

async function findOwnedEvent(req: Request): Promise<EventDoc> {
  const event = await Event.findById(objectId.parse(req.params.id));
  if (!event) throw notFound('Event not found');
  if (String(event.creator) !== currentUser(req).id) throw forbidden('You can only manage events you created');
  return event;
}

/** Public: browse upcoming, published events. Cached per distinct query. */
export async function listEvents(req: Request, res: Response) {
  const q = listEventsQuery.parse(req.query);

  const filter: FilterQuery<IEvent> = { status: 'published', startDate: { $gte: q.from ?? new Date() } };
  if (q.to) filter.startDate = { ...filter.startDate, $lte: q.to };
  if (q.category) filter.category = q.category;
  if (q.city) filter.city = new RegExp(`^${escapeRegex(q.city)}$`, 'i');
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.price = { ...(q.minPrice !== undefined && { $gte: q.minPrice }), ...(q.maxPrice !== undefined && { $lte: q.maxPrice }) };
  }
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [{ title: rx }, { description: rx }, { venue: rx }, { city: rx }];
  }

  const sortField = q.sort.replace('-', '');
  const sort: Record<string, SortOrder> = { [sortField]: q.sort.startsWith('-') ? -1 : 1 };

  // "from" defaults to now; the key uses the literal "now" so it is shared across requests.
  // The short TTL keeps an event from showing for more than a minute after it starts.
  const keyInput = JSON.stringify({ ...q, from: q.from?.toISOString() ?? 'now' });
  const key = cacheKeys.eventList(crypto.createHash('sha1').update(keyInput).digest('hex'));

  const { data, hit } = await cache.wrap(key, LIST_TTL, async () => {
    const [items, total] = await Promise.all([
      Event.find(filter)
        .sort(sort)
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .populate('creator', 'name')
        .lean(),
      Event.countDocuments(filter),
    ]);
    return {
      items: items.map(present),
      pagination: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) },
    };
  });

  res.set('X-Cache', hit ? 'HIT' : 'MISS').json({ success: true, data: data.items, pagination: data.pagination });
}

/** Public: a single event. Cached. */
export async function getEvent(req: Request, res: Response) {
  const id = objectId.parse(req.params.id);
  const { data, hit } = await cache.wrap(cacheKeys.event(id), EVENT_TTL, async () => {
    const event = await Event.findById(id).populate('creator', 'name').lean();
    return event ? present(event) : null;
  });
  if (!data) {
    await cache.del(cacheKeys.event(id)); // don't keep a cached "null"
    throw notFound('Event not found');
  }
  res.set('X-Cache', hit ? 'HIT' : 'MISS').json({ success: true, data });
}

export async function createEvent(req: Request, res: Response) {
  const input = createEventSchema.parse(req.body);
  const event = await Event.create({ ...input, creator: currentUser(req).id });
  await cache.delByPrefix(cacheKeys.eventListPrefix);
  res.status(201).json({ success: true, data: present(event.toObject()), share: buildShareLinks(event) });
}

export async function updateEvent(req: Request, res: Response) {
  const event = await findOwnedEvent(req);
  if (event.status === 'cancelled') throw badRequest('A cancelled event cannot be edited');

  const input = updateEventSchema.parse(req.body);
  const committed = event.ticketsSold + event.ticketsReserved;
  if (input.capacity !== undefined && input.capacity < committed) {
    throw badRequest(`Capacity cannot be below the ${committed} tickets already sold or being paid for`);
  }
  if (input.price !== undefined && input.price !== event.price && event.ticketsSold > 0) {
    throw badRequest('Price cannot change after tickets have been sold');
  }

  const dateChanged = input.startDate && input.startDate.getTime() !== event.startDate.getTime();
  const remindersChanged = input.reminderOffsets !== undefined;

  event.set(input);
  const end = event.endDate;
  if (end && end <= event.startDate) throw badRequest('endDate must be after startDate');
  await event.save();

  if (dateChanged || remindersChanged) await rescheduleEventReminders(event);
  if (dateChanged) await notifyHolders(event, 'Event date changed', `"${event.title}" now starts on ${event.startDate.toUTCString()}.`);
  await invalidateEventCaches(String(event._id), String(event.creator));

  res.json({ success: true, data: present(event.toObject()) });
}

/** Deletes an event with no sales; an event that sold tickets is cancelled instead (ticket holders are notified). */
export async function deleteEvent(req: Request, res: Response) {
  const event = await findOwnedEvent(req);
  if (event.ticketsSold === 0) {
    await event.deleteOne();
    await invalidateEventCaches(String(event._id), String(event.creator));
    return res.json({ success: true, message: 'Event deleted' });
  }

  event.status = 'cancelled';
  await event.save();
  await cancelEventReminders(event._id);
  await notifyHolders(event, 'Event cancelled', `"${event.title}" has been cancelled by the organiser.`);
  await invalidateEventCaches(String(event._id), String(event.creator));
  res.json({ success: true, message: 'Event cancelled; ticket holders have been notified', data: present(event.toObject()) });
}

async function notifyHolders(event: EventDoc, title: string, message: string) {
  const holderIds = await Ticket.distinct('eventee', { event: event._id });
  const holders = await User.find({ _id: { $in: holderIds } }).select('email').lean();
  await Promise.all(
    holders.map((user) =>
      notify({ user, event: event._id, type: 'event', title: `${title}: ${event.title}`, message }).catch((err) =>
        logger.error('Holder notification failed:', (err as Error).message),
      ),
    ),
  );
}

/** Creator: events I created (including past and cancelled ones). */
export async function myEvents(req: Request, res: Response) {
  const { page, limit } = pageQuery.parse(req.query);
  const filter = { creator: currentUser(req).id };
  const [items, total] = await Promise.all([
    Event.find(filter).sort({ startDate: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Event.countDocuments(filter),
  ]);
  res.json({ success: true, data: items.map(present), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}

/** Creator: the eventees who got tickets for one of my events. */
export async function eventAttendees(req: Request, res: Response) {
  const event = await findOwnedEvent(req);
  const tickets = await Ticket.find({ event: event._id })
    .select('-code')
    .populate('eventee', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  const byEventee = new Map<string, { eventee: unknown; tickets: number; checkedIn: number; ticketList: unknown[] }>();
  for (const t of tickets) {
    const id = String((t.eventee as unknown as { _id: unknown })._id);
    const entry = byEventee.get(id) ?? { eventee: t.eventee, tickets: 0, checkedIn: 0, ticketList: [] };
    entry.tickets += 1;
    if (t.status === 'used') entry.checkedIn += 1;
    entry.ticketList.push({ _id: t._id, status: t.status, checkedInAt: t.checkedInAt, purchasedAt: t.createdAt });
    byEventee.set(id, entry);
  }

  res.json({
    success: true,
    data: {
      event: { _id: event._id, title: event.title, startDate: event.startDate },
      summary: {
        eventees: byEventee.size,
        ticketsSold: tickets.length,
        checkedIn: tickets.filter((t) => t.status === 'used').length,
      },
      attendees: [...byEventee.values()],
    },
  });
}

/** Public: ready-made share links for social platforms. */
export async function shareEvent(req: Request, res: Response) {
  const event = await Event.findById(objectId.parse(req.params.id)).lean();
  if (!event) throw notFound('Event not found');
  res.json({ success: true, data: buildShareLinks(event) });
}
