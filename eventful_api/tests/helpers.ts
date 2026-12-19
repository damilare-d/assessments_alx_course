import request from 'supertest';
import { app } from '../src/app';
import { paystack } from '../src/services/paystack.service';

export const api = () => request(app);

let counter = 0;

export async function registerUser(role: 'creator' | 'eventee', overrides: Record<string, string> = {}) {
  counter += 1;
  const body = {
    name: `${role} ${counter}`,
    email: `${role}${counter}@example.com`,
    password: 'password123',
    role,
    ...overrides,
  };
  const res = await api().post('/api/auth/register').send(body).expect(201);
  return { token: res.body.data.token as string, user: res.body.data.user as { _id: string; email: string } };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

export function eventInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Lagos Jazz Night',
    description: 'An evening of live jazz by the lagoon.',
    category: 'concert',
    venue: 'Terra Kulture',
    city: 'Lagos',
    startDate: inDays(10),
    price: 5000,
    capacity: 100,
    reminders: ['1w', '1d'],
    ...overrides,
  };
}

export async function createEvent(token: string, overrides: Record<string, unknown> = {}) {
  const res = await api().post('/api/events').set(auth(token)).send(eventInput(overrides)).expect(201);
  return res.body.data as { _id: string; title: string; price: number };
}

/**
 * Stubs Paystack: initialise always succeeds, and verify reports a successful charge
 * for the amount on the payment. No network calls are made.
 */
export function mockPaystackSuccess() {
  const amounts = new Map<string, number>();
  const init = jest.spyOn(paystack, 'initializeTransaction').mockImplementation(async (input) => {
    amounts.set(input.reference, input.amountKobo);
    return { authorizationUrl: `https://checkout.paystack.com/${input.reference}`, accessCode: 'ac_test', reference: input.reference };
  });
  const verify = jest.spyOn(paystack, 'verifyTransaction').mockImplementation(async (reference) => ({
    status: 'success',
    amountKobo: amounts.get(reference) ?? 0,
    currency: 'NGN',
    paidAt: new Date().toISOString(),
    channel: 'card',
    gatewayResponse: 'Approved',
  }));
  return { init, verify };
}

/** Buys `quantity` tickets for a paid event end to end and returns the issued tickets. */
export async function buyPaidTickets(eventeeToken: string, eventId: string, quantity = 1) {
  const checkout = await api()
    .post(`/api/events/${eventId}/tickets`)
    .set(auth(eventeeToken))
    .send({ quantity })
    .expect(201);
  const verified = await api()
    .get(`/api/payments/verify/${checkout.body.data.reference}`)
    .set(auth(eventeeToken))
    .expect(200);
  return verified.body.data.tickets as { _id: string; code: string }[];
}
