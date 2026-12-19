import { Request, Response } from 'express';
import { cache, cacheKeys } from '../config/cache';
import { currentUser } from '../middleware/auth';
import { Event } from '../models/Event';
import { creatorOverview, eventAnalytics } from '../services/analytics.service';
import { forbidden, notFound } from '../utils/AppError';
import { objectId } from '../utils/validators';

// Analytics are aggregation-heavy, so they are cached briefly. Sales and check-ins
// invalidate the creator's analytics keys, so numbers are fresh after any change.
const TTL = 120;

/** Creator: all-time totals plus a per-event breakdown. */
export async function overview(req: Request, res: Response) {
  const { id } = currentUser(req);
  const { data, hit } = await cache.wrap(cacheKeys.analyticsOverview(id), TTL, () => creatorOverview(id));
  res.set('X-Cache', hit ? 'HIT' : 'MISS').json({ success: true, data });
}

/** Creator: detailed numbers for one of my events. */
export async function forEvent(req: Request, res: Response) {
  const eventId = objectId.parse(req.params.id);
  const { id } = currentUser(req);

  const event = await Event.findById(eventId).select('creator').lean();
  if (!event) throw notFound('Event not found');
  if (String(event.creator) !== id) throw forbidden('You can only see analytics for your own events');

  const { data, hit } = await cache.wrap(cacheKeys.analyticsEvent(id, eventId), TTL, () => eventAnalytics(eventId));
  res.set('X-Cache', hit ? 'HIT' : 'MISS').json({ success: true, data });
}
