import { Router } from 'express';
import * as analytics from '../controllers/analytics.controller';
import * as auth from '../controllers/auth.controller';
import * as events from '../controllers/event.controller';
import * as notifications from '../controllers/notification.controller';
import * as payments from '../controllers/payment.controller';
import * as reminders from '../controllers/reminder.controller';
import * as tickets from '../controllers/ticket.controller';
import { authorize, protect } from '../middleware/auth';
import { authLimiter, checkoutLimiter } from '../middleware/rateLimit';

export const router = Router();

// ---- Auth ----
router.post('/auth/register', authLimiter, auth.register);
router.post('/auth/login', authLimiter, auth.login);
router.get('/auth/me', protect, auth.me);

// ---- Events ----
// Static paths come before "/events/:id" so they are not read as an id.
router.get('/events', events.listEvents);
router.get('/events/mine', protect, authorize('creator'), events.myEvents);
router.post('/events', protect, authorize('creator'), events.createEvent);
router.get('/events/:id', events.getEvent);
router.patch('/events/:id', protect, authorize('creator'), events.updateEvent);
router.delete('/events/:id', protect, authorize('creator'), events.deleteEvent);
router.get('/events/:id/attendees', protect, authorize('creator'), events.eventAttendees);
router.get('/events/:id/share', events.shareEvent);
router.post('/events/:id/tickets', protect, authorize('eventee'), checkoutLimiter, tickets.buyTickets);

// ---- Tickets ----
router.get('/tickets/mine', protect, authorize('eventee'), tickets.myTickets);
router.post('/tickets/verify', protect, authorize('creator'), tickets.verifyTicket);
router.get('/tickets/:id', protect, tickets.getTicket);
router.get('/tickets/:id/qr', protect, tickets.getTicketQrImage);

// ---- Payments ----
router.post('/payments/webhook', payments.paystackWebhook);
router.get('/payments/callback', payments.paymentCallback);
router.get('/payments', protect, authorize('creator'), payments.creatorPayments);
router.get('/payments/mine', protect, authorize('eventee'), payments.myPayments);
router.get('/payments/verify/:reference', protect, authorize('eventee'), payments.verifyPayment);

// ---- Reminders ----
router.post('/reminders', protect, reminders.createReminder);
router.get('/reminders', protect, reminders.myReminders);
router.patch('/reminders/:id', protect, reminders.updateReminder);
router.delete('/reminders/:id', protect, reminders.deleteReminder);

// ---- Notifications ----
router.get('/notifications', protect, notifications.myNotifications);
router.patch('/notifications/read-all', protect, notifications.markAllRead);
router.patch('/notifications/:id/read', protect, notifications.markRead);

// ---- Analytics (creators) ----
router.get('/analytics/overview', protect, authorize('creator'), analytics.overview);
router.get('/analytics/events/:id', protect, authorize('creator'), analytics.forEvent);
