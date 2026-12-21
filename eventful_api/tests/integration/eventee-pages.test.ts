import { Event } from '../../src/models/Event';
import { ticketState } from '../../src/views/eventPage';
import { api, auth, createEvent, mockPaystackSuccess, registerUser } from '../helpers';

describe('Event page ticket panel', () => {
  it('shows a Get tickets button with quantity limited to what is left (max 10)', async () => {
    const creator = await registerUser('creator');
    const big = await createEvent(creator.token, { capacity: 100, price: 2500 });
    const small = await createEvent(creator.token, { capacity: 3 });

    const page = await api().get(`/events/${big._id}`).expect(200);
    expect(page.text).toContain('id="buyBtn"');
    expect(page.text).toContain('Get tickets');
    expect(page.text).toContain(`data-event-id="${big._id}"`);
    expect(page.text.match(/<option value=/g)).toHaveLength(10);
    expect(page.text).toContain('<script src="/event.js"></script>');

    const few = await api().get(`/events/${small._id}`).expect(200);
    expect(few.text.match(/<option value=/g)).toHaveLength(3);
    expect(few.text).toContain('Only 3 left');
  });

  it('labels free events, and replaces the button when sales are closed', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const free = await createEvent(creator.token, { price: 0, capacity: 1 });
    expect((await api().get(`/events/${free._id}`)).text).toContain('Get free tickets');

    await api().post(`/api/events/${free._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);
    const soldOut = await api().get(`/events/${free._id}`).expect(200);
    expect(soldOut.text).not.toContain('id="buyBtn"');
    expect(soldOut.text).toContain('Sold out');

    const cancelled = await createEvent(creator.token);
    await Event.updateOne({ _id: cancelled._id }, { status: 'cancelled' });
    expect((await api().get(`/events/${cancelled._id}`)).text).toContain('This event has been cancelled');
  });

  it('ticketState explains every closed state', () => {
    const base = { capacity: 5, ticketsSold: 0, ticketsReserved: 0, status: 'published', startDate: new Date(Date.now() + 864e5) };
    const s = (o: object) => ticketState({ ...base, ...o } as never);
    expect(s({})).toMatchObject({ open: true, left: 5, maxQuantity: 5 });
    expect(s({ status: 'cancelled' })).toMatchObject({ open: false, message: 'This event has been cancelled' });
    expect(s({ startDate: new Date(Date.now() - 1000) })).toMatchObject({ open: false, message: 'This event has already started' });
    expect(s({ ticketsSold: 5 })).toMatchObject({ open: false, message: 'Sold out' });
    expect(s({ ticketsSold: 3, ticketsReserved: 2 })).toMatchObject({ open: false, message: expect.stringMatching(/being paid for/) });
  });
});

describe('My tickets and checkout return', () => {
  it('serves the My tickets page and its scripts', async () => {
    const page = await api().get('/my-tickets').expect(200);
    expect(page.text).toContain('<script src="/my-tickets.js"></script>');
    await api().get('/auth.js').expect(200);
    await api().get('/event.js').expect(200);
    await api().get('/app.css').expect(200);
  });

  it('the Paystack return page links to My tickets after a successful payment', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token);
    const checkout = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);

    const page = await api().get(`/api/payments/callback?reference=${checkout.body.data.reference}`).expect(200);
    expect(page.text).toContain('Payment successful');
    expect(page.text).toContain('href="/my-tickets?confirmed=1"');
  });
});
