import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

export function createLimiter(options: { windowMs: number; limit: number; message?: string }) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, message: options.message ?? 'Too many requests, please try again later.' },
  });
}

/** Applied to every /api route. */
export const apiLimiter = createLimiter({ windowMs: env.rateLimit.windowMs, limit: env.rateLimit.max });

/** Stricter limit for login/register to slow down credential stuffing. */
export const authLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.authMax,
  message: 'Too many authentication attempts, please try again later.',
});

/** Limits checkout attempts, which each call Paystack. */
export const checkoutLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: env.isTest ? 100000 : 10,
  message: 'Too many checkout attempts, please wait a minute.',
});
