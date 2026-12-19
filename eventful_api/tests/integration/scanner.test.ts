import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { api, auth, buyPaidTickets, createEvent, mockPaystackSuccess, registerUser } from '../helpers';

/** Decodes a PNG the same way the scanner page does (jsQR over RGBA pixels). */
function decodeQr(png: Buffer): string | null {
  const img = PNG.sync.read(png);
  return jsQR(new Uint8ClampedArray(img.data), img.width, img.height)?.data ?? null;
}

describe('Gate scanner', () => {
  it('serves the scanner page and its QR decoder', async () => {
    const page = await api().get('/scanner').expect(200);
    expect(page.text).toContain('<script src="/vendor/jsQR.js"></script>');
    const lib = await api().get('/vendor/jsQR.js').expect(200);
    expect(lib.text).toContain('jsQR');
    await api().get('/scanner.js').expect(200);
  });

  it('a ticket QR image decodes to a code that checks the ticket in at the right gate only', async () => {
    mockPaystackSuccess();
    const creator = await registerUser('creator');
    const eventee = await registerUser('eventee');
    const concert = await createEvent(creator.token, { title: 'Concert' });
    const other = await createEvent(creator.token, { title: 'Other show' });
    const [ticket] = await buyPaidTickets(eventee.token, concert._id);

    const png = await api()
      .get(`/api/tickets/${ticket._id}/qr`)
      .set(auth(eventee.token))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const scanned = decodeQr(png.body as Buffer);
    expect(scanned).toBe(`EVENTFUL-${ticket.code}`);

    // Scanner set to a different event at this gate: refused, and the ticket stays valid.
    const wrong = await api()
      .post('/api/tickets/verify')
      .set(auth(creator.token))
      .send({ code: scanned, eventId: other._id })
      .expect(400);
    expect(wrong.body.message).toBe('Wrong event: this ticket is for "Concert"');

    const ok = await api()
      .post('/api/tickets/verify')
      .set(auth(creator.token))
      .send({ code: scanned, eventId: concert._id })
      .expect(200);
    expect(ok.body.data.eventee.name).toBeDefined();

    // Second scan: the scanner shows "Already used" with the person's name.
    const again = await api()
      .post('/api/tickets/verify')
      .set(auth(creator.token))
      .send({ code: scanned, eventId: concert._id })
      .expect(409);
    expect(again.body.details.eventee.name).toBe(ok.body.data.eventee.name);
  });
});
