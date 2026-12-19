import { api, auth, buyPaidTickets, createEvent, mockPaystackSuccess, registerUser } from '../helpers';

describe('Analytics and creator payments', () => {
  async function scenario() {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const bob = await registerUser('eventee');
    const concert = await createEvent(creator.token, { title: 'Concert', price: 5000 });
    const play = await createEvent(creator.token, { title: 'Play', price: 2000 });

    const aliceConcert = await buyPaidTickets(alice.token, concert._id, 2); // 10,000
    await buyPaidTickets(bob.token, concert._id, 1); // 5,000
    await buyPaidTickets(alice.token, play._id, 1); // 2,000
    // Bob starts a checkout but never pays.
    await api().post(`/api/events/${play._id}/tickets`).set(auth(bob.token)).send({}).expect(201);

    // Alice's two concert tickets are scanned at the gate.
    for (const t of aliceConcert) {
      await api().post('/api/tickets/verify').set(auth(creator.token)).send({ code: t.code }).expect(200);
    }
    return { creator, alice, bob, concert, play };
  }

  it('reports all-time totals and a per-event breakdown', async () => {
    const { creator } = await scenario();
    const res = await api().get('/api/analytics/overview').set(auth(creator.token)).expect(200);

    expect(res.body.data.totals).toEqual({
      events: 2,
      ticketsSold: 4,
      attendees: 2,
      buyers: 2, // distinct eventees across all events
      attendingEventees: 1,
      checkInRate: 50,
      revenue: 17000,
      currency: 'NGN',
    });
    const concert = res.body.data.events.find((e: { title: string }) => e.title === 'Concert');
    expect(concert).toMatchObject({ ticketsSold: 3, attendees: 2, buyers: 2, attendingEventees: 1, revenue: 15000 });
  });

  it('reports per-event numbers and is cached until something changes', async () => {
    const { creator, bob, concert } = await scenario();

    const first = await api().get(`/api/analytics/events/${concert._id}`).set(auth(creator.token)).expect(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.body.data).toMatchObject({
      ticketsSold: 3,
      ticketsRemaining: 97,
      buyers: 2,
      attendees: 2,
      attendingEventees: 1,
      notYetCheckedIn: 1,
      revenue: 15000,
    });
    expect(first.body.data.salesByDay[0].tickets).toBe(3);

    const second = await api().get(`/api/analytics/events/${concert._id}`).set(auth(creator.token)).expect(200);
    expect(second.headers['x-cache']).toBe('HIT');

    // A new sale invalidates the cached analytics.
    await buyPaidTickets(bob.token, concert._id, 1);
    const third = await api().get(`/api/analytics/events/${concert._id}`).set(auth(creator.token)).expect(200);
    expect(third.headers['x-cache']).toBe('MISS');
    expect(third.body.data.ticketsSold).toBe(4);
  });

  it('shows creators who paid, filtered by event and status, with totals', async () => {
    const { creator, play, concert } = await scenario();

    const all = await api().get('/api/payments').set(auth(creator.token)).expect(200);
    expect(all.body.data).toHaveLength(4);
    expect(all.body.summary.totalRevenue).toBe(17000);
    expect(all.body.summary.ticketsPaidFor).toBe(4);
    expect(all.body.data[0].eventee.email).toBeDefined();

    const playPending = await api().get(`/api/payments?eventId=${play._id}&status=pending`).set(auth(creator.token)).expect(200);
    expect(playPending.body.data).toHaveLength(1);

    const attendees = await api().get(`/api/events/${concert._id}/attendees`).set(auth(creator.token)).expect(200);
    expect(attendees.body.data.summary).toEqual({ eventees: 2, ticketsSold: 3, checkedIn: 2 });
    expect(JSON.stringify(attendees.body)).not.toContain('"code"'); // ticket secrets are never shown to creators
  });

  it('keeps analytics and payments private to the owning creator', async () => {
    const { concert, alice } = await scenario();
    const other = await registerUser('creator');

    await api().get(`/api/analytics/events/${concert._id}`).set(auth(other.token)).expect(403);
    await api().get('/api/analytics/overview').set(auth(alice.token)).expect(403);
    const otherPayments = await api().get('/api/payments').set(auth(other.token)).expect(200);
    expect(otherPayments.body.data).toHaveLength(0);

    const alicePayments = await api().get('/api/payments/mine').set(auth(alice.token)).expect(200);
    expect(alicePayments.body.data).toHaveLength(2);
  });
});
