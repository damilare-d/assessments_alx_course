import type { Role } from '../models/User';

declare global {
  namespace Express {
    interface Request {
      /** Set by the `protect` middleware. */
      user?: { id: string; role: Role; name: string; email: string };
      /** Raw request body, kept for Paystack webhook signature checks. */
      rawBody?: Buffer;
    }
  }
}

export {};
