import crypto from 'crypto';
import { env } from '../../src/config/env';
import { Event } from '../../src/models/Event';
import { Payment } from '../../src/models/Payment';
import { Reminder } from '../../src/models/Reminder';
import { Ticket } from '../../src/models/Ticket';
import { paystack } from '../../src/services/paystack.service';
import { api, auth, buyPaidTickets, createEvent, mockPaystackSuccess, registerUser } from '../helpers';

describe('Buying tickets with Paystack', () => {
  it('starts a checkout, then issues tickets with QR codes once verified', async () => {
    const { init } = mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { price: 2500 });

    const checkout = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({ quantity: 2 }).expect(201);
    expect(checkout.body.data.amount).toBe(5000);
    expect(checkout.body.data.authorizationUrl).toContain('checkout.paystack.com');
    expect(init).toHaveBeenCalledWith(expect.objectContaining({ amountKobo: 500000, email: eventee.user.email }));
    expect(await Ticket.countDocuments()).toBe(0); // nothing issued before payment

    const verified = await api().get(`/api/payments/verify/${checkout.body.data.reference}`).set(auth(eventee.token)).expect(200);
    expect(verified.body.data.payment.status).toBe('success');
    expect(verified.body.data.tickets).toHaveLength(2);
    expect((await Event.findById(event._id))!.ticketsSold).toBe(2);

    // Verifying again must not issue more tickets.
    await api().get(`/api/payments/verify/${checkout.body.data.reference}`).set(auth(eventee.token)).expect(200);
    expect(await Ticket.countDocuments()).toBe(2);

    // Creator's default reminders (1w, 1d) are scheduled once for the buyer.
    expect(await Reminder.countDocuments({ user: eventee.user._id, source: 'creator' })).toBe(2);

    const mine = await api().get('/api/tickets/mine').set(auth(eventee.token)).expect(200);
    expect(mine.body.data.upcoming).toHaveLength(2);

    const ticketId = verified.body.data.tickets[0]._id;
    const one = await api().get(`/api/tickets/${ticketId}`).set(auth(eventee.token)).expect(200);
    expect(one.body.data.qrCode).toMatch(/^data:image\/png;base64,/);

    const png = await api().get(`/api/tickets/${ticketId}/qr`).set(auth(eventee.token)).expect(200);
    expect(png.headers['content-type']).toBe('image/png');

    // Another eventee cannot see this ticket.
    const stranger = await registerUser('eventee');
    await api().get(`/api/tickets/${ticketId}`).set(auth(stranger.token)).expect(403);
  });

  it('issues free-event tickets immediately without Paystack', async () => {
    const { init } = mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { price: 0 });

    const res = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);
    expect(res.body.data.tickets).toHaveLength(1);
    expect(res.body.data.tickets[0].qrCode).toMatch(/^data:image\/png/);
    expect(init).not.toHaveBeenCalled();
  });

  it('marks failed payments and issues no tickets; rejects amount mismatches', async () => {
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { price: 1000 });

    mockPaystackSuccess();
    const checkout = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);
    jest.spyOn(paystack, 'verifyTransaction').mockResolvedValueOnce({ status: 'failed', amountKobo: 100000, currency: 'NGN', gatewayResponse: 'Declined' });
    const failed = await api().get(`/api/payments/verify/${checkout.body.data.reference}`).set(auth(eventee.token)).expect(200);
    expect(failed.body.data.payment.status).toBe('failed');
    expect(await Ticket.countDocuments()).toBe(0);

    const second = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);
    jest.spyOn(paystack, 'verifyTransaction').mockResolvedValueOnce({ status: 'success', amountKobo: 100, currency: 'NGN' });
    await api().get(`/api/payments/verify/${second.body.data.reference}`).set(auth(eventee.token)).expect(400);
    expect(await Ticket.countDocuments()).toBe(0);
  });

  it('enforces capacity and role rules', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 2 });

    await api().post(`/api/events/${event._id}/tickets`).set(auth(creator.token)).send({}).expect(403);
    const tooMany = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({ quantity: 3 }).expect(400);
    expect(tooMany.body.message).toBe('Only 2 ticket(s) left');

    await buyPaidTickets(eventee.token, event._id, 2);
    const soldOut = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(400);
    expect(soldOut.body.message).toBe('This event is sold out');
  });

  it('accepts a signed Paystack webhook and rejects an unsigned one', async () => {
    mockPaystackSuccess();
    const original = env.paystack.secretKey;
    env.paystack.secretKey = 'sk_test_webhook';
    try {
      const creator = await registerUser('creator');
      const eventee = await registerUser('eventee');
      const event = await createEvent(creator.token);
      const checkout = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);

      const body = JSON.stringify({ event: 'charge.success', data: { reference: checkout.body.data.reference } });
      await api().post('/api/payments/webhook').set('Content-Type', 'application/json').send(body).expect(401);

      const signature = crypto.createHmac('sha512', 'sk_test_webhook').update(body).digest('hex');
      await api()
        .post('/api/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('x-paystack-signature', signature)
        .send(body)
        .expect(200);

      expect((await Payment.findOne({ reference: checkout.body.data.reference }))!.status).toBe('success');
      expect(await Ticket.countDocuments()).toBe(1);
    } finally {
      env.paystack.secretKey = original;
    }
  });

  it('shows the Paystack callback page after redirect', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token);
    const checkout = await api().post(`/api/events/${event._id}/tickets`).set(auth(eventee.token)).send({}).expect(201);

    const page = await api().get(`/api/payments/callback?reference=${checkout.body.data.reference}`).expect(200);
    expect(page.text).toContain('Payment successful');
  });
});

describe('QR verification at the gate', () => {
  it('admits a valid ticket once, then reports it as already used', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token);
    const [ticket] = await buyPaidTickets(eventee.token, event._id);

    const ok = await api().post('/api/tickets/verify').set(auth(creator.token)).send({ code: `EVENTFUL-${ticket.code}` }).expect(200);
    expect(ok.body.message).toMatch(/Valid ticket/);
    expect(ok.body.data.eventee.email).toBe(eventee.user.email);

    const again = await api().post('/api/tickets/verify').set(auth(creator.token)).send({ code: ticket.code }).expect(409);
    expect(again.body.details.checkedInAt).toBeDefined();
  });

  it('rejects unknown codes, other creators and eventees', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const otherCreator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const event = await createEvent(creator.token);
    const [ticket] = await buyPaidTickets(eventee.token, event._id);

    await api().post('/api/tickets/verify').set(auth(creator.token)).send({ code: 'EVENTFUL-00000000000000000000000000000000' }).expect(404);
    await api().post('/api/tickets/verify').set(auth(otherCreator.token)).send({ code: ticket.code }).expect(403);
    await api().post('/api/tickets/verify').set(auth(eventee.token)).send({ code: ticket.code }).expect(403);
  });
});
