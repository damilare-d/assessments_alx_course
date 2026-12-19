import { NextFunction, Request, Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { Role, User } from '../models/User';
import { forbidden, unauthorized } from '../utils/AppError';

interface TokenPayload {
  sub: string;
  role: Role;
}

export function signToken(userId: string, role: Role): string {
  return jwt.sign({ sub: userId, role } satisfies TokenPayload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as SignOptions['expiresIn'],
  });
}

/** Requires a valid `Authorization: Bearer <token>` header and loads the user. */
export async function protect(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized('Missing Bearer token');

  let payload: TokenPayload;
  try {
    payload = jwt.verify(header.slice(7), env.jwtSecret) as TokenPayload;
  } catch {
    throw unauthorized('Invalid or expired token');
  }

  const user = await User.findById(payload.sub).lean();
  if (!user) throw unauthorized('User no longer exists');

  req.user = { id: String(user._id), role: user.role, name: user.name, email: user.email };
  next();
}

/** Restricts a route to the given roles. Use after `protect`. */
export const authorize =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw forbidden(`Only ${roles.join(' or ')} accounts can do this`);
    }
    next();
  };

/** The authenticated user. Only call in handlers behind `protect`. */
export function currentUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}
