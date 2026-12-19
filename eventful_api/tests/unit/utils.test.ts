import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import { MemoryStore, cache } from '../../src/config/cache';
import { env } from '../../src/config/env';
import { createLimiter } from '../../src/middleware/rateLimit';
import { paystack } from '../../src/services/paystack.service';
import { extractTicketCode, generateTicketCode, qrPayload } from '../../src/services/qr.service';
import { remindAtFor } from '../../src/services/reminder.service';
import { buildShareLinks } from '../../src/services/share.service';
import { formatDuration, parseDuration } from '../../src/utils/duration';

describe('parseDuration / formatDuration', () => {
  it.each([
    ['30m', 30],
    ['2h', 120],
    ['1d', 1440],
    ['1w', 10080],
    ['3 days', 4320],
    ['1 Week', 10080],
    [90, 90],
  ])('parses %p as %p minutes', (input, minutes) => {
    expect(parseDuration(input)).toBe(minutes);
  });

  it.each(['', 'soon', '1y', '-2h', '0m', '100w', 1.5])('rejects %p', (input) => {
    expect(() => parseDuration(input as string | number)).toThrow();
  });

  it('formats minutes in the largest whole unit', () => {
    expect(formatDuration(10080)).toBe('1 week');
    expect(formatDuration(2880)).toBe('2 days');
    expect(formatDuration(60)).toBe('1 hour');
    expect(formatDuration(90)).toBe('90 minutes');
  });
});

describe('reminder time', () => {
  it('subtracts the offset from the event start', () => {
    const start = new Date('2027-01-10T18:00:00Z');
    expect(remindAtFor(start, 1440).toISOString()).toBe('2027-01-09T18:00:00.000Z');
  });
});

describe('QR codes', () => {
  it('generates unique 32-char hex codes', () => {
    const codes = new Set(Array.from({ length: 1000 }, generateTicketCode));
    expect(codes.size).toBe(1000);
    for (const c of codes) expect(c).toMatch(/^[0-9a-f]{32}$/);
  });

  it('round-trips the QR payload', () => {
    const code = generateTicketCode();
    expect(extractTicketCode(qrPayload(code))).toBe(code);
    expect(extractTicketCode(`  ${code} `)).toBe(code);
  });
});

describe('share links', () => {
  it('builds encoded links for each platform pointing at the public event page', () => {
    const share = buildShareLinks({
      _id: 'abc123',
      title: 'Rock & Roll Night',
      venue: 'Muri Okunola Park',
      city: 'Lagos',
      startDate: '2027-01-10T18:00:00Z',
    });
    expect(share.url).toBe(`${env.appUrl}/events/abc123`);
    expect(Object.keys(share.links)).toEqual(['x', 'facebook', 'linkedin', 'whatsapp', 'telegram', 'reddit', 'email']);
    expect(share.links.facebook).toContain(encodeURIComponent(share.url));
    expect(share.links.x).toContain('Rock%20%26%20Roll%20Night');
  });
});

describe('Paystack webhook signature', () => {
  const original = env.paystack.secretKey;
  beforeAll(() => {
    env.paystack.secretKey = 'sk_test_unit';
  });
  afterAll(() => {
    env.paystack.secretKey = original;
  });

  it('accepts a correct HMAC-SHA512 signature and rejects others', () => {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'ref1' } });
    const sig = crypto.createHmac('sha512', 'sk_test_unit').update(body).digest('hex');
    expect(paystack.verifyWebhookSignature(Buffer.from(body), sig)).toBe(true);
    expect(paystack.verifyWebhookSignature(Buffer.from(body), 'bad')).toBe(false);
    expect(paystack.verifyWebhookSignature(Buffer.from(`${body} `), sig)).toBe(false);
    expect(paystack.verifyWebhookSignature(undefined, sig)).toBe(false);
  });
});

describe('cache', () => {
  it('memory store expires entries after their TTL', async () => {
    jest.useFakeTimers();
    const store = new MemoryStore();
    await store.set('k', 'v', 10);
    expect(await store.get('k')).toBe('v');
    jest.advanceTimersByTime(11_000);
    expect(await store.get('k')).toBeNull();
    jest.useRealTimers();
  });

  it('wrap computes once, then serves hits; delByPrefix invalidates', async () => {
    const compute = jest.fn(async () => ({ n: 1 }));
    expect(await cache.wrap('t:a', 60, compute)).toEqual({ data: { n: 1 }, hit: false });
    expect(await cache.wrap('t:a', 60, compute)).toEqual({ data: { n: 1 }, hit: true });
    expect(compute).toHaveBeenCalledTimes(1);
    await cache.delByPrefix('t:');
    await cache.wrap('t:a', 60, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });
});

describe('rate limiter', () => {
  it('returns 429 once the limit is reached', async () => {
    const app = express();
    app.use(createLimiter({ windowMs: 60_000, limit: 2 }));
    app.get('/', (_req, res) => {
      res.send('ok');
    });
    await request(app).get('/').expect(200);
    await request(app).get('/').expect(200);
    const res = await request(app).get('/').expect(429);
    expect(res.body.message).toMatch(/Too many requests/);
  });
});
