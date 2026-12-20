/**
 * OpenAPI 3 description of the Eventful API.
 * Served as Swagger UI at /api/docs and as raw JSON at /api/docs.json
 * (the JSON can be imported straight into Postman: Import > Link).
 */
const bearer = [{ bearerAuth: [] }];
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const ok = (description: string) => ({ description });
const idParam = (name = 'id', description = 'MongoDB ObjectId') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string' },
});
const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
];
const errors = {
  400: ok('Validation error'),
  401: ok('Missing or invalid token'),
  403: ok('Wrong role or not the owner'),
  404: ok('Not found'),
  429: ok('Rate limit exceeded'),
};

const duration = {
  oneOf: [{ type: 'string', example: '1d' }, { type: 'integer', example: 90 }],
  description: 'Minutes (number) or a string such as "30m", "2h", "1d", "1w", "3 days".',
};

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Eventful API',
    version: '1.0.0',
    description:
      'Event ticketing API: creators publish events; eventees buy tickets with Paystack, get QR codes, ' +
      'set reminders and share events. Creators scan QR codes at the gate and see analytics and payments.\n\n' +
      '**Quick start:** register (role `creator` or `eventee`), copy the `token` from the response, click ' +
      '**Authorize** and paste it.\n\nResponses that come from the cache carry an `X-Cache: HIT` header.',
  },
  servers: [{ url: '/', description: 'This server' }],
  tags: [
    { name: 'Auth' },
    { name: 'Events' },
    { name: 'Tickets', description: 'Buying tickets, QR codes and gate check-in' },
    { name: 'Payments', description: 'Paystack checkout, verification, webhook and payment history' },
    { name: 'Reminders' },
    { name: 'Notifications' },
    { name: 'Analytics' },
  ],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Register: {
        type: 'object',
        required: ['name', 'email', 'password', 'role'],
        properties: {
          name: { type: 'string', example: 'Ada Lovelace' },
          email: { type: 'string', example: 'ada@example.com' },
          password: { type: 'string', example: 'password123', minLength: 8 },
          role: { type: 'string', enum: ['creator', 'eventee'] },
        },
      },
      Login: {
        type: 'object',
        required: ['email', 'password'],
        properties: { email: { type: 'string', example: 'ada@example.com' }, password: { type: 'string', example: 'password123' } },
      },
      EventInput: {
        type: 'object',
        required: ['title', 'description', 'venue', 'startDate', 'price', 'capacity'],
        properties: {
          title: { type: 'string', example: 'Afrobeats Live in Lagos' },
          description: { type: 'string', example: 'A night of live afrobeats with top artists.' },
          category: { type: 'string', enum: ['concert', 'theater', 'sports', 'culture', 'conference', 'festival', 'comedy', 'other'] },
          venue: { type: 'string', example: 'Eko Convention Centre' },
          city: { type: 'string', example: 'Lagos' },
          startDate: { type: 'string', format: 'date-time', example: '2027-03-01T18:00:00.000Z' },
          endDate: { type: 'string', format: 'date-time' },
          price: { type: 'number', example: 5000, description: 'Naira. 0 = free event.' },
          capacity: { type: 'integer', example: 500 },
          reminders: { type: 'array', items: duration, example: ['1w', '1d', '2h'], description: 'Default reminders for every ticket holder (max 5).' },
          imageUrl: { type: 'string', format: 'uri' },
        },
      },
      Event: {
        allOf: [
          { $ref: '#/components/schemas/EventInput' },
          {
            type: 'object',
            properties: {
              _id: { type: 'string' },
              creator: { type: 'object' },
              status: { type: 'string', enum: ['published', 'cancelled'] },
              ticketsSold: { type: 'integer' },
              ticketsRemaining: { type: 'integer' },
              reminderOffsets: { type: 'array', items: { type: 'integer' }, description: 'Minutes before start' },
            },
          },
        ],
      },
      Ticket: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          event: { type: 'string' },
          eventee: { type: 'string' },
          code: { type: 'string', description: 'Secret code encoded in the QR' },
          status: { type: 'string', enum: ['valid', 'used', 'cancelled'] },
          checkedInAt: { type: 'string', format: 'date-time' },
          qrCode: { type: 'string', description: 'PNG data URL of the QR code' },
        },
      },
      ReminderInput: {
        type: 'object',
        required: ['eventId'],
        properties: {
          eventId: { type: 'string' },
          offset: duration,
          remindAt: { type: 'string', format: 'date-time', description: 'Exact time instead of offset' },
          note: { type: 'string', example: 'Leave home by 5pm' },
        },
      },
    },
  },
  paths: {
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create an account (creator or eventee)',
        requestBody: json({ $ref: '#/components/schemas/Register' }),
        responses: { 201: ok('Account created; returns user and token'), 409: ok('Email already used'), ...errors },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Log in and receive a JWT',
        requestBody: json({ $ref: '#/components/schemas/Login' }),
        responses: { 200: ok('Returns user and token'), ...errors },
      },
    },
    '/api/auth/me': {
      get: { tags: ['Auth'], summary: 'The signed-in user', security: bearer, responses: { 200: ok('User'), ...errors } },
    },

    '/api/events': {
      get: {
        tags: ['Events'],
        summary: 'Browse upcoming events (public, cached)',
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'city', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'minPrice', in: 'query', schema: { type: 'number' } },
          { name: 'maxPrice', in: 'query', schema: { type: 'number' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['startDate', '-startDate', 'price', '-price', '-createdAt'] } },
          ...pageParams,
        ],
        responses: { 200: ok('Paginated events') },
      },
      post: {
        tags: ['Events'],
        summary: 'Create an event (creator)',
        security: bearer,
        requestBody: json({ $ref: '#/components/schemas/EventInput' }),
        responses: { 201: ok('Event created, with share links'), ...errors },
      },
    },
    '/api/events/mine': {
      get: { tags: ['Events'], summary: 'Events I created (creator)', security: bearer, parameters: pageParams, responses: { 200: ok('Events'), ...errors } },
    },
    '/api/events/{id}': {
      get: { tags: ['Events'], summary: 'Get one event (public, cached)', parameters: [idParam()], responses: { 200: ok('Event'), 404: ok('Not found') } },
      patch: {
        tags: ['Events'],
        summary: 'Update my event (creator). Changing startDate or reminders reschedules everyone\'s reminders.',
        security: bearer,
        parameters: [idParam()],
        requestBody: json({ $ref: '#/components/schemas/EventInput' }),
        responses: { 200: ok('Updated event'), ...errors },
      },
      delete: {
        tags: ['Events'],
        summary: 'Delete my event, or cancel it (and notify holders) if tickets were sold',
        security: bearer,
        parameters: [idParam()],
        responses: { 200: ok('Deleted or cancelled'), ...errors },
      },
    },
    '/api/events/{id}/attendees': {
      get: { tags: ['Events'], summary: 'Eventees who got tickets for my event (creator)', security: bearer, parameters: [idParam()], responses: { 200: ok('Attendees with check-in status'), ...errors } },
    },
    '/api/events/{id}/share': {
      get: { tags: ['Events'], summary: 'Share links for X, Facebook, LinkedIn, WhatsApp, Telegram, Reddit, email (public)', parameters: [idParam()], responses: { 200: ok('Share URL, text and links') } },
    },
    '/events/{id}': {
      get: { tags: ['Events'], summary: 'Public HTML page for an event, with Open Graph tags for rich social previews', parameters: [idParam()], responses: { 200: ok('HTML page') } },
    },

    '/api/events/{id}/tickets': {
      post: {
        tags: ['Tickets'],
        summary: 'Buy tickets (eventee). Paid events return a Paystack authorizationUrl; free events issue tickets at once.',
        description:
          'Seats are held for 30 minutes while the buyer pays, so the event can never be overbooked. ' +
          'If a buyer pays after the hold expired and the event sold out meanwhile, the payment is refunded through Paystack.',
        security: bearer,
        parameters: [idParam()],
        requestBody: json({ type: 'object', properties: { quantity: { type: 'integer', minimum: 1, maximum: 10, default: 1 } } }),
        responses: { 201: ok('Checkout started (paid) or tickets issued (free)'), ...errors },
      },
    },
    '/api/tickets/mine': {
      get: { tags: ['Tickets'], summary: 'My tickets, split into upcoming and past (eventee)', security: bearer, responses: { 200: ok('Tickets'), ...errors } },
    },
    '/api/tickets/{id}': {
      get: { tags: ['Tickets'], summary: 'One of my tickets with its QR code (data URL)', security: bearer, parameters: [idParam()], responses: { 200: json({ $ref: '#/components/schemas/Ticket' }), ...errors } },
    },
    '/api/tickets/{id}/qr': {
      get: { tags: ['Tickets'], summary: 'My ticket QR code as a PNG image', security: bearer, parameters: [idParam()], responses: { 200: { description: 'PNG', content: { 'image/png': {} } }, ...errors } },
    },
    '/api/tickets/verify': {
      post: {
        tags: ['Tickets'],
        summary: 'Scan a QR code at the gate (creator). Admits a ticket once; a second scan returns 409.',
        security: bearer,
        requestBody: json({ type: 'object', required: ['code'], properties: { code: { type: 'string', example: 'EVENTFUL-3f2a...' }, eventId: { type: 'string', description: 'Optional: refuse tickets for other events' } } }),
        responses: { 200: ok('Valid: admit'), 409: ok('Already used'), ...errors },
      },
    },

    '/api/payments/verify/{reference}': {
      get: { tags: ['Payments'], summary: 'Confirm a payment with Paystack and receive tickets (eventee)', security: bearer, parameters: [idParam('reference', 'Payment reference')], responses: { 200: ok('Payment and tickets'), ...errors } },
    },
    '/api/payments/callback': {
      get: { tags: ['Payments'], summary: 'Paystack redirects the buyer here after checkout (HTML)', parameters: [{ name: 'reference', in: 'query', schema: { type: 'string' } }], responses: { 200: ok('HTML result page') } },
    },
    '/api/payments/webhook': {
      post: { tags: ['Payments'], summary: 'Paystack webhook (signed with x-paystack-signature)', responses: { 200: ok('Received'), 401: ok('Bad signature') } },
    },
    '/api/payments': {
      get: {
        tags: ['Payments'],
        summary: 'Payments for my events, with revenue summary (creator)',
        security: bearer,
        parameters: [
          { name: 'eventId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'success', 'failed', 'abandoned', 'refunded', 'refund_pending'] } },
          ...pageParams,
        ],
        responses: { 200: ok('Payments'), ...errors },
      },
    },
    '/api/payments/mine': {
      get: { tags: ['Payments'], summary: 'My payment history (eventee)', security: bearer, parameters: pageParams, responses: { 200: ok('Payments'), ...errors } },
    },

    '/api/reminders': {
      get: {
        tags: ['Reminders'],
        summary: 'My reminders (pending by default)',
        security: bearer,
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'sent', 'cancelled', 'all'] } }],
        responses: { 200: ok('Reminders'), ...errors },
      },
      post: {
        tags: ['Reminders'],
        summary: 'Set my own reminder: an offset before the event or an exact time',
        security: bearer,
        requestBody: json({ $ref: '#/components/schemas/ReminderInput' }),
        responses: { 201: ok('Reminder created'), ...errors },
      },
    },
    '/api/reminders/{id}': {
      patch: {
        tags: ['Reminders'],
        summary: 'Change one of my reminders (including the creator\'s defaults)',
        security: bearer,
        parameters: [idParam()],
        requestBody: json({ type: 'object', properties: { offset: duration, remindAt: { type: 'string', format: 'date-time' }, note: { type: 'string' } } }),
        responses: { 200: ok('Updated'), ...errors },
      },
      delete: { tags: ['Reminders'], summary: 'Turn off a reminder', security: bearer, parameters: [idParam()], responses: { 200: ok('Cancelled'), ...errors } },
    },

    '/api/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'My notifications (reminders, tickets, event changes)',
        security: bearer,
        parameters: [{ name: 'unread', in: 'query', schema: { type: 'boolean' } }, ...pageParams],
        responses: { 200: ok('Notifications and unread count'), ...errors },
      },
    },
    '/api/notifications/{id}/read': {
      patch: { tags: ['Notifications'], summary: 'Mark one as read', security: bearer, parameters: [idParam()], responses: { 200: ok('Updated'), ...errors } },
    },
    '/api/notifications/read-all': {
      patch: { tags: ['Notifications'], summary: 'Mark all as read', security: bearer, responses: { 200: ok('Updated'), ...errors } },
    },

    '/api/analytics/overview': {
      get: {
        tags: ['Analytics'],
        summary: 'All-time totals and per-event breakdown (creator, cached)',
        description: 'ticketsSold, buyers (distinct eventees), attendees (QR scanned), attendingEventees, checkInRate, revenue.',
        security: bearer,
        responses: { 200: ok('Analytics'), ...errors },
      },
    },
    '/api/analytics/events/{id}': {
      get: { tags: ['Analytics'], summary: 'Analytics for one of my events (creator, cached)', security: bearer, parameters: [idParam()], responses: { 200: ok('Analytics'), ...errors } },
    },
    '/api/health': { get: { tags: ['Auth'], summary: 'Health check', responses: { 200: ok('OK') } } },
  },
};
