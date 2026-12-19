import { Request, Response } from 'express';
import { currentUser, signToken } from '../middleware/auth';
import { User } from '../models/User';
import { conflict, unauthorized } from '../utils/AppError';
import { loginSchema, registerSchema } from '../utils/validators';

export async function register(req: Request, res: Response) {
  const input = registerSchema.parse(req.body);
  if (await User.exists({ email: input.email })) throw conflict('An account with this email already exists');

  const user = await User.create(input);
  res.status(201).json({ success: true, data: { user, token: signToken(String(user._id), user.role) } });
}

export async function login(req: Request, res: Response) {
  const { email, password } = loginSchema.parse(req.body);
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) throw unauthorized('Invalid email or password');

  res.json({ success: true, data: { user, token: signToken(String(user._id), user.role) } });
}

export async function me(req: Request, res: Response) {
  const user = await User.findById(currentUser(req).id);
  res.json({ success: true, data: user });
}
