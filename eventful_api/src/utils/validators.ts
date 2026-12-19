import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { EVENT_CATEGORIES } from '../models/Event';
import { PAYMENT_STATUSES } from '../models/Payment';
import { ROLES } from '../models/User';
import { parseDuration } from './duration';

export const objectId = z.string().refine((v) => isValidObjectId(v), 'Invalid id');

/** "1d", "2h", "1 week" or a number of minutes. */
const duration = z.union([z.string(), z.number()]).transform((value, ctx) => {
  try {
    return parseDuration(value);
  } catch (err) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: (err as Error).message });
    return z.NEVER;
  }
});

// ---- Auth ----
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  role: z.enum(ROLES),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

// ---- Events ----
const eventBase = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(5000),
  category: z.enum(EVENT_CATEGORIES).default('other'),
  venue: z.string().trim().min(2).max(200),
  city: z.string().trim().max(100).optional(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().optional(),
  price: z.number().min(0).max(10_000_000),
  capacity: z.number().int().min(1).max(1_000_000),
  /** Default reminders for every ticket holder, e.g. ["1w", "1d", "2h"]. */
  reminders: z.array(duration).max(5).default(['1d']),
  imageUrl: z.string().url().optional(),
});

const dedupe = (arr: number[]) => [...new Set(arr)].sort((a, b) => b - a);

export const createEventSchema = eventBase
  .refine((e) => e.startDate.getTime() > Date.now(), { message: 'startDate must be in the future', path: ['startDate'] })
  .refine((e) => !e.endDate || e.endDate > e.startDate, { message: 'endDate must be after startDate', path: ['endDate'] })
  .transform(({ reminders, ...rest }) => ({ ...rest, reminderOffsets: dedupe(reminders) }));

export const updateEventSchema = eventBase
  .partial()
  .extend({ reminders: z.array(duration).max(5).optional() })
  .refine((e) => !e.startDate || e.startDate.getTime() > Date.now(), {
    message: 'startDate must be in the future',
    path: ['startDate'],
  })
  .transform(({ reminders, ...rest }) => ({
    ...rest,
    ...(reminders ? { reminderOffsets: dedupe(reminders) } : {}),
  }));

export const listEventsQuery = z.object({
  search: z.string().trim().max(100).optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  city: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(['startDate', '-startDate', 'price', '-price', '-createdAt']).default('startDate'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ---- Tickets ----
export const checkoutSchema = z.object({
  quantity: z.number().int().min(1).max(10).default(1),
});

export const verifyTicketSchema = z.object({
  /** The text read from the QR code (or the bare ticket code). */
  code: z.string().trim().min(10).max(200),
  /** Optional: the event being checked in at this gate. A ticket for another event is then refused. */
  eventId: objectId.optional(),
});

// ---- Reminders ----
export const createReminderSchema = z
  .object({
    eventId: objectId,
    /** Relative to the event start, e.g. "3h", "2 days". */
    offset: duration.optional(),
    /** An exact time instead of an offset. */
    remindAt: z.coerce.date().optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((r) => (r.offset === undefined) !== (r.remindAt === undefined), {
    message: 'Provide exactly one of "offset" or "remindAt"',
    path: ['offset'],
  });

export const updateReminderSchema = z
  .object({
    offset: duration.optional(),
    remindAt: z.coerce.date().optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((r) => !(r.offset !== undefined && r.remindAt !== undefined), {
    message: 'Provide "offset" or "remindAt", not both',
    path: ['offset'],
  });

// ---- Payments ----
export const paymentsQuery = pageQuery.extend({
  eventId: objectId.optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
});
