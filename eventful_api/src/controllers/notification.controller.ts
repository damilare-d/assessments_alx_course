import { Request, Response } from 'express';
import { currentUser } from '../middleware/auth';
import { Notification } from '../models/Notification';
import { notFound } from '../utils/AppError';
import { objectId, pageQuery } from '../utils/validators';

export async function myNotifications(req: Request, res: Response) {
  const { page, limit } = pageQuery.parse(req.query);
  const user = currentUser(req).id;
  const filter = { user, ...(req.query.unread === 'true' && { readAt: { $exists: false } }) };
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user, readAt: { $exists: false } }),
  ]);
  res.json({ success: true, data: items, unread, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}

export async function markRead(req: Request, res: Response) {
  const notification = await Notification.findOneAndUpdate(
    { _id: objectId.parse(req.params.id), user: currentUser(req).id },
    { $set: { readAt: new Date() } },
    { new: true },
  );
  if (!notification) throw notFound('Notification not found');
  res.json({ success: true, data: notification });
}

export async function markAllRead(req: Request, res: Response) {
  const result = await Notification.updateMany(
    { user: currentUser(req).id, readAt: { $exists: false } },
    { $set: { readAt: new Date() } },
  );
  res.json({ success: true, message: `${result.modifiedCount} notification(s) marked as read` });
}
