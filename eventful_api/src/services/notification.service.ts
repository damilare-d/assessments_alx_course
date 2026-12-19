import nodemailer, { Transporter } from 'nodemailer';
import { Types } from 'mongoose';
import { env } from '../config/env';
import { INotification, Notification } from '../models/Notification';
import { logger } from '../utils/logger';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!env.smtp.host) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    });
  }
  return transporter;
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const mailer = getTransporter();
  if (!mailer) {
    logger.info(`[email skipped: SMTP not configured] to=${to} subject="${subject}"`);
    return;
  }
  try {
    await mailer.sendMail({ from: env.smtp.from, to, subject, text });
  } catch (err) {
    // Email is best-effort; the in-app notification is still stored.
    logger.error(`Email to ${to} failed:`, (err as Error).message);
  }
}

interface NotifyInput {
  user: { _id: Types.ObjectId | string; email: string };
  event?: Types.ObjectId | string;
  type: INotification['type'];
  title: string;
  message: string;
  email?: boolean;
}

/** Stores an in-app notification and (optionally) emails the user. */
export async function notify(input: NotifyInput): Promise<void> {
  await Notification.create({
    user: input.user._id,
    event: input.event,
    type: input.type,
    title: input.title,
    message: input.message,
  });
  if (input.email !== false) await sendEmail(input.user.email, input.title, input.message);
}
