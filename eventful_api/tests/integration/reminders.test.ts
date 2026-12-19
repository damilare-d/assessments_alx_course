import { Notification } from '../../src/models/Notification';
import { Reminder } from '../../src/models/Reminder';
import { processDueReminders } from '../../src/services/reminder.service';
import { api, auth, buyPaidTickets, createEvent, inDays, mockPaystackSuccess, registerUser } from '../helpers';

const DAY = 24 * 60 * 60 * 1000;

describe('Reminders', () => {
  it('lets eventees add reminders by offset or exact time, and validates them', async () => {
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { startDate: inDays(5) });

    const byOffset = await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, offset: '3 hours', note: 'Book a cab' }).expect(201);
    expect(byOffset.body.data.offsetMinutes).toBe(180);
    expect(byOffset.body.data.offsetLabel).toBe('3 hours before');

    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, remindAt: inDays(2) }).expect(201);

    // Both or neither, past times, or after the event are rejected.
    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id }).expect(400);
    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, offset: '1d', remindAt: inDays(1) }).expect(400);
    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, offset: '1w' }).expect(400);
    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, remindAt: inDays(6) }).expect(400);

    const list = await api().get('/api/reminders').set(auth(eventee.token)).expect(200);
    expect(list.body.data).toHaveLength(2);
  });

  it('lets eventees change or turn off the creator\'s default reminders', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { reminders: ['1d'] });
    await buyPaidTickets(eventee.token, event._id);

    const [defaultReminder] = (await api().get('/api/reminders').set(auth(eventee.token))).body.data;
    expect(defaultReminder.source).toBe('creator');

    const changed = await api().patch(`/api/reminders/${defaultReminder._id}`).set(auth(eventee.token)).send({ offset: '2d' }).expect(200);
    expect(changed.body.data.offsetMinutes).toBe(2880);
    expect(changed.body.data.source).toBe('eventee');

    await api().delete(`/api/reminders/${defaultReminder._id}`).set(auth(eventee.token)).expect(200);
    expect((await api().get('/api/reminders').set(auth(eventee.token))).body.data).toHaveLength(0);

    const stranger = await registerUser('eventee');
    await api().delete(`/api/reminders/${defaultReminder._id}`).set(auth(stranger.token)).expect(403);
  });

  it('moves relative reminders when the creator changes the event date or default reminders', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { startDate: inDays(10), reminders: ['1d'] });
    await buyPaidTickets(eventee.token, event._id);
    await api().post('/api/reminders').set(auth(eventee.token)).send({ eventId: event._id, offset: '2h' }).expect(201);

    const newStart = new Date(Date.now() + 20 * DAY);
    await api()
      .patch(`/api/events/${event._id}`)
      .set(auth(creator.token))
      .send({ startDate: newStart.toISOString(), reminders: ['1w', '1d'] })
      .expect(200);

    const pending = await Reminder.find({ event: event._id, status: 'pending' }).sort({ remindAt: 1 }).lean();
    const offsets = pending.map((r) => r.offsetMinutes);
    expect(offsets).toEqual([10080, 1440, 120]);
    for (const r of pending) {
      expect(r.remindAt.getTime()).toBe(newStart.getTime() - r.offsetMinutes! * 60000);
    }

    const notes = await api().get('/api/notifications').set(auth(eventee.token)).expect(200);
    expect(notes.body.data.some((n: { title: string }) => n.title.startsWith('Event date changed'))).toBe(true);
  });

  it('the reminder job sends due reminders exactly once as notifications', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { startDate: inDays(3), reminders: ['1d', '2d'] });
    await buyPaidTickets(eventee.token, event._id);

    // Nothing is due yet.
    expect(await processDueReminders(new Date())).toBe(0);

    // 1.5 days later: the "2 days before" reminder is due, the "1 day before" is not.
    const later = new Date(Date.now() + 1.5 * DAY);
    expect(await processDueReminders(later)).toBe(1);
    expect(await processDueReminders(later)).toBe(0);

    const reminder = await Notification.findOne({ user: eventee.user._id, type: 'reminder' }).lean();
    expect(reminder!.title).toBe(`Reminder: ${event.title} starts in 2 days`);

    const unread = await api().get('/api/notifications?unread=true').set(auth(eventee.token)).expect(200);
    expect(unread.body.unread).toBeGreaterThanOrEqual(2); // ticket confirmation + reminder
    await api().patch('/api/notifications/read-all').set(auth(eventee.token)).expect(200);
    expect((await api().get('/api/notifications').set(auth(eventee.token))).body.unread).toBe(0);
  });
});
