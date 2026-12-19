import { Reminder } from '../../src/models/Reminder';
import { api, auth, buyPaidTickets, createEvent, eventInput, inDays, mockPaystackSuccess, registerUser } from '../helpers';

describe('Events', () => {
  it('only creators can create events; reminders are parsed into minutes', async () => {
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');

    await api().post('/api/events').set(auth(eventee.token)).send(eventInput()).expect(403);
    await api().post('/api/events').send(eventInput()).expect(401);

    const res = await api().post('/api/events').set(auth(creator.token)).send(eventInput({ reminders: ['1d', '1w', '1 day'] })).expect(201);
    expect(res.body.data.reminderOffsets).toEqual([10080, 1440]);
    expect(res.body.data.reminders).toEqual(['1 week', '1 day']);
    expect(res.body.share.links.whatsapp).toContain('wa.me');
  });

  it('validates input: past dates, bad reminders', async () => {
    const creator = await registerUser('creator');
    await api().post('/api/events').set(auth(creator.token)).send(eventInput({ startDate: inDays(-1) })).expect(400);
    await api().post('/api/events').set(auth(creator.token)).send(eventInput({ reminders: ['someday'] })).expect(400);
  });

  it('lists upcoming events publicly with filters, and caches the result', async () => {
    const creator = await registerUser('creator');
    await createEvent(creator.token, { title: 'Jazz by the Lagoon', category: 'concert', price: 0 });
    await createEvent(creator.token, { title: 'Super Eagles Friendly', category: 'sports', city: 'Abuja' });

    const first = await api().get('/api/events?category=sports').expect(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.body.data).toHaveLength(1);
    expect(first.body.data[0].title).toBe('Super Eagles Friendly');

    const second = await api().get('/api/events?category=sports').expect(200);
    expect(second.headers['x-cache']).toBe('HIT');

    const search = await api().get('/api/events?search=eagles').expect(200);
    expect(search.body.data.map((e: { title: string }) => e.title)).toEqual(['Super Eagles Friendly']);

    // Creating an event invalidates cached lists.
    await createEvent(creator.token, { title: 'Derby Day', category: 'sports' });
    const third = await api().get('/api/events?category=sports').expect(200);
    expect(third.headers['x-cache']).toBe('MISS');
    expect(third.body.data).toHaveLength(2);
  });

  it('serves a single event from cache and refreshes it after an update', async () => {
    const creator = await registerUser('creator');
    const event = await createEvent(creator.token);

    expect((await api().get(`/api/events/${event._id}`)).headers['x-cache']).toBe('MISS');
    expect((await api().get(`/api/events/${event._id}`)).headers['x-cache']).toBe('HIT');

    await api().patch(`/api/events/${event._id}`).set(auth(creator.token)).send({ title: 'Renamed Night' }).expect(200);
    const after = await api().get(`/api/events/${event._id}`).expect(200);
    expect(after.headers['x-cache']).toBe('MISS');
    expect(after.body.data.title).toBe('Renamed Night');

    await api().get('/api/events/not-an-id').expect(400);
    await api().get('/api/events/64b7f0f0f0f0f0f0f0f0f0f0').expect(404);
  });

  it('creators only manage their own events and see them under /mine', async () => {
    const owner = await registerUser('creator');
    const other = await registerUser('creator');
    const event = await createEvent(owner.token);

    await api().patch(`/api/events/${event._id}`).set(auth(other.token)).send({ title: 'Hijacked' }).expect(403);
    await api().get(`/api/events/${event._id}/attendees`).set(auth(other.token)).expect(403);

    const mine = await api().get('/api/events/mine').set(auth(owner.token)).expect(200);
    expect(mine.body.data).toHaveLength(1);
    const theirs = await api().get('/api/events/mine').set(auth(other.token)).expect(200);
    expect(theirs.body.data).toHaveLength(0);
  });

  it('deletes an event with no sales, but cancels one with sales and notifies holders', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const empty = await createEvent(creator.token);
    const sold = await createEvent(creator.token);
    await buyPaidTickets(eventee.token, sold._id);

    const del = await api().delete(`/api/events/${empty._id}`).set(auth(creator.token)).expect(200);
    expect(del.body.message).toBe('Event deleted');

    const cancel = await api().delete(`/api/events/${sold._id}`).set(auth(creator.token)).expect(200);
    expect(cancel.body.data.status).toBe('cancelled');
    expect(await Reminder.countDocuments({ event: sold._id, status: 'pending' })).toBe(0);

    const notes = await api().get('/api/notifications').set(auth(eventee.token)).expect(200);
    expect(notes.body.data.some((n: { title: string }) => n.title.startsWith('Event cancelled'))).toBe(true);
  });

  it('provides share links and a public page with Open Graph tags', async () => {
    const creator = await registerUser('creator');
    const event = await createEvent(creator.token, { title: 'Art </script> Expo' });

    const share = await api().get(`/api/events/${event._id}/share`).expect(200);
    expect(share.body.data.url).toMatch(new RegExp(`/events/${event._id}$`));
    expect(Object.keys(share.body.data.links)).toContain('linkedin');

    const page = await api().get(`/events/${event._id}`).expect(200);
    expect(page.headers['content-type']).toMatch(/html/);
    expect(page.text).toContain('<meta property="og:title" content="Art &#60;/script&#62; Expo">');
    expect(page.text).not.toContain('Art </script>');
  });
});
