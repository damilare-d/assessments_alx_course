import { Event } from '../../src/models/Event';
import { Payment } from '../../src/models/Payment';
import { Ticket } from '../../src/models/Ticket';
import { paystack } from '../../src/services/paystack.service';
import { releaseExpiredHolds } from '../../src/services/payment.service';
import { api, auth, createEvent, mockPaystackSuccess, registerUser } from '../helpers';

const checkout = (token: string, eventId: string, quantity = 1) =>
  api().post(`/api/events/${eventId}/tickets`).set(auth(token)).send({ quantity });

const verify = (token: string, reference: string) =>
  api().get(`/api/payments/verify/${reference}`).set(auth(token));

async function expireAllHolds() {
  await Payment.updateMany({ holdActive: true }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
  return releaseExpiredHolds();
}

describe('Overbooking protection', () => {
  it('never sells more than capacity when many buyers check out at the same moment', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const event = await createEvent(creator.token, { capacity: 3 });
    const buyers = await Promise.all(Array.from({ length: 8 }, () => registerUser('eventee')));

    const results = await Promise.all(buyers.map((b) => checkout(b.token, event._id)));
    const accepted = results.filter((r) => r.status === 201);
    expect(accepted).toHaveLength(3);
    expect(results.filter((r) => r.status === 400)).toHaveLength(5);

    // Everyone who got a checkout pays.
    await Promise.all(
      accepted.map((r) => {
        const buyer = buyers[results.indexOf(r)];
        return verify(buyer.token, r.body.data.reference).expect(200);
      }),
    );

    const after = await Event.findById(event._id).lean();
    expect(after).toMatchObject({ ticketsSold: 3, ticketsReserved: 0 });
    expect(await Ticket.countDocuments({ event: event._id })).toBe(3);
  });

  it('holds the last seat for the buyer who is paying, and releases it if their payment fails', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const bob = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 1 });

    const a = await checkout(alice.token, event._id).expect(201);
    const blocked = await checkout(bob.token, event._id).expect(400);
    expect(blocked.body.message).toMatch(/being paid for by other buyers/);

    const shown = await api().get(`/api/events/${event._id}`).expect(200);
    expect(shown.body.data.ticketsRemaining).toBe(0);

    jest.spyOn(paystack, 'verifyTransaction').mockResolvedValueOnce({ status: 'failed', amountKobo: 0, currency: 'NGN' });
    await verify(alice.token, a.body.data.reference).expect(200);

    // Alice's failed payment gave the seat back; Bob can now buy it.
    const b = await checkout(bob.token, event._id).expect(201);
    await verify(bob.token, b.body.data.reference).expect(200);
    expect(await Event.findById(event._id).lean()).toMatchObject({ ticketsSold: 1, ticketsReserved: 0 });
  });

  it('releases holds that are not paid in time', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 2 });

    await checkout(alice.token, event._id, 2).expect(201);
    expect(await releaseExpiredHolds()).toBe(0); // not expired yet
    expect((await Event.findById(event._id).lean())!.ticketsReserved).toBe(2);

    expect(await expireAllHolds()).toBe(1);
    expect(await expireAllHolds()).toBe(0); // idempotent
    expect((await Event.findById(event._id).lean())!.ticketsReserved).toBe(0);
  });

  it('a late payer still gets tickets if seats are free after their hold expired', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 2 });

    const a = await checkout(alice.token, event._id).expect(201);
    await expireAllHolds();

    const paid = await verify(alice.token, a.body.data.reference).expect(200);
    expect(paid.body.data.payment.status).toBe('success');
    expect(paid.body.data.tickets).toHaveLength(1);
    expect(await Event.findById(event._id).lean()).toMatchObject({ ticketsSold: 1, ticketsReserved: 0 });
  });

  it('refunds a late payer through Paystack if the event sold out after their hold expired', async () => {
    mockPaystackSuccess();
    const refund = jest.spyOn(paystack, 'refundTransaction').mockResolvedValue({ status: 'pending' });
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const bob = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 1 });

    const a = await checkout(alice.token, event._id).expect(201);
    await expireAllHolds();

    // Bob takes the seat and pays.
    const b = await checkout(bob.token, event._id).expect(201);
    await verify(bob.token, b.body.data.reference).expect(200);

    // Alice pays late: no seat left, so she is refunded rather than overbooked.
    const late = await verify(alice.token, a.body.data.reference).expect(200);
    expect(late.body.data.payment.status).toBe('refunded');
    expect(late.body.data.tickets).toHaveLength(0);
    expect(late.body.message).toMatch(/refunded/);
    expect(refund).toHaveBeenCalledWith(a.body.data.reference);

    expect(await Event.findById(event._id).lean()).toMatchObject({ ticketsSold: 1, ticketsReserved: 0 });
    expect(await Ticket.countDocuments({ event: event._id })).toBe(1);

    const notes = await api().get('/api/notifications').set(auth(alice.token)).expect(200);
    expect(notes.body.data[0].title).toMatch(/^Refund:/);

    // Creators see the refund, and it does not count as revenue.
    const payments = await api().get('/api/payments').set(auth(creator.token)).expect(200);
    expect(payments.body.summary.totalRevenue).toBe(5000);
    expect(payments.body.summary.byStatus.refunded.count).toBe(1);
  });

  it('marks the payment refund_pending if the automatic refund fails', async () => {
    mockPaystackSuccess();
    jest.spyOn(paystack, 'refundTransaction').mockRejectedValue(new Error('Paystack down'));
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const bob = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 1 });

    const a = await checkout(alice.token, event._id).expect(201);
    await expireAllHolds();
    const b = await checkout(bob.token, event._id).expect(201);
    await verify(bob.token, b.body.data.reference).expect(200);

    const late = await verify(alice.token, a.body.data.reference).expect(200);
    expect(late.body.data.payment.status).toBe('refund_pending');
    expect(late.body.data.payment.gatewayResponse).toMatch(/Refund manually/);
  });

  it('does not let a creator lower capacity below sold + held seats', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const alice = await registerUser('eventee');
    const event = await createEvent(creator.token, { capacity: 5 });
    await checkout(alice.token, event._id, 3).expect(201);

    await api().patch(`/api/events/${event._id}`).set(auth(creator.token)).send({ capacity: 2 }).expect(400);
    await api().patch(`/api/events/${event._id}`).set(auth(creator.token)).send({ capacity: 3 }).expect(200);
  });
});
