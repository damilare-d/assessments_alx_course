# Eventful API

Eventful is an event ticketing API. Creators publish concerts, plays, sports matches and cultural events. Eventees buy tickets through Paystack, receive a QR code per ticket, set reminders and share events on social media. At the gate, creators scan the QR codes, and they can see analytics and payment details for all their events.

Built with **Node.js + TypeScript** for the **Backend NodeJS 3rd Semester Examination**.

## Links

- **Live app (landing page + reviewer walkthrough)**: https://eventful-api-c92d.onrender.com
- **API docs (Swagger)**: https://eventful-api-c92d.onrender.com/api/docs (raw OpenAPI JSON for Postman: https://eventful-api-c92d.onrender.com/api/docs.json)
- **Gate scanner (for creators)**: https://eventful-api-c92d.onrender.com/scanner
- **Health check**: https://eventful-api-c92d.onrender.com/api/health
- **GitHub**: https://github.com/damilare-d/assessments_alx_course/tree/main/eventful_api (the project lives in the `eventful_api/` folder)

## Screenshots

### Landing page and reviewer walkthrough

The home page introduces Eventful, lists upcoming events live from the API, and walks a reviewer through every feature step by step.

![Landing page](docs/screenshots/landing-hero.png)

| Features | Upcoming events (live from the API) |
| --- | --- |
| ![Features](docs/screenshots/landing-features.png) | ![Upcoming events](docs/screenshots/landing-events.png) |

![Reviewer walkthrough](docs/screenshots/landing-walkthrough.png)

### Buying tickets

Every event has a public page (the page share links open) with a **Get tickets** panel. Visitors who are not signed in create an account or sign in right in the panel. Paid events then go to Paystack; free events are confirmed immediately.

| Event page | Sign up in the ticket panel |
| --- | --- |
| ![Event page](docs/screenshots/event-page.png) | ![Sign up](docs/screenshots/event-signup.png) |

| Tickets confirmed | After paying on Paystack |
| --- | --- |
| ![Confirmed](docs/screenshots/event-confirmed.png) | ![Payment successful](docs/screenshots/payment-success.png) |

### My tickets

Each ticket has its own QR code, with a download link. Tickets already scanned at the gate show **Checked in** with the time.

![My tickets](docs/screenshots/my-tickets.png)

### Gate scanner (creators)

Creators sign in on a phone, pick the event and scan tickets with the camera. Each ticket is admitted once only.

| Scanner | Valid ticket | Scanned again |
| --- | --- | --- |
| ![Scanner](docs/screenshots/scanner.png) | ![Admit](docs/screenshots/scanner-admit.png) | ![Already used](docs/screenshots/scanner-used.png) |

### On a phone, and the API docs

| Event page on a phone | Swagger API docs |
| --- | --- |
| ![Event page on a phone](docs/screenshots/event-mobile.png) | ![API docs](docs/screenshots/api-docs.png) |

## Features and how each requirement is met

| Requirement | Implementation |
| --- | --- |
| **Authentication & authorization** | JWT auth with two roles, `creator` and `eventee`. Creators create and manage events, see their own events (`GET /api/events/mine`) and who got tickets for each (`GET /api/events/:id/attendees`). Eventees browse all upcoming events (`GET /api/events`), buy tickets and see the events they can attend (`GET /api/tickets/mine`). In the browser, eventees sign up or sign in from an event's **Get tickets** panel and see their tickets on the **My tickets** page (`/my-tickets`). Ownership is checked on every creator action. |
| **QR codes** | Every ticket gets a random 128-bit code, delivered as a QR image (`GET /api/tickets/:id` returns a data URL, `GET /api/tickets/:id/qr` returns a PNG). Creators scan tickets with the **scanner page at `/scanner`**, which reads QR codes from the phone camera (or an uploaded image, or a typed code) and shows a full-screen Admit / Already used / Do not admit result. It calls `POST /api/tickets/verify`. A ticket is admitted once only (an atomic update, so two scanners can't both admit it), and a second scan returns `409 Ticket already used`. Creators can only verify tickets for their own events, and a ticket for a different event than the one selected at the gate is refused. |
| **Shareability** | `GET /api/events/:id/share` returns ready-made links for X, Facebook, LinkedIn, WhatsApp, Telegram, Reddit and email. They point to a public page (`/events/:id`) with Open Graph and Twitter tags, so the shared link shows a rich preview. The page also has a native Share button and a Copy link button. |
| **Notifications & reminders** | Creators set default reminders when creating an event (`"reminders": ["1w", "1d", "2h"]`), and every ticket holder gets them. Eventees can add their own reminders, either relative (`"offset": "3 hours"`) or at an exact time (`"remindAt"`), with an optional note. They can also edit or switch off the creator's defaults. If the creator moves the event date, every relative reminder moves with it. A cron job (every minute) sends due reminders as in-app notifications and by email when SMTP is configured. Ticket holders are also notified when an event is rescheduled or cancelled. |
| **Analytics** | `GET /api/analytics/overview` gives all-time totals and a per-event breakdown. `GET /api/analytics/events/:id` covers one event. Both report: tickets sold, distinct buyers, attendees (QR scanned), distinct eventees who attended, check-in rate and revenue. The per-event view adds tickets remaining, payments by status and daily sales. |
| **Payments (Paystack)** | `POST /api/events/:id/tickets` creates a pending payment and returns a Paystack checkout URL (free events issue tickets straight away). Starting a checkout holds the seats for 30 minutes with one atomic update, so the event **can never be overbooked**, even when many people buy the last tickets at the same moment. A failed, abandoned or unpaid checkout gives its seats back. If someone pays after their hold expired and the event sold out meanwhile, they are refunded through Paystack automatically. Tickets are issued only after the transaction is verified with Paystack and the amount and currency match. Confirmation comes through the callback redirect, `GET /api/payments/verify/:reference`, or the signed webhook. All three are idempotent, so tickets are never issued twice. Creators see every payment for their events with revenue totals (`GET /api/payments`, filterable by event and status). |

### Best practices

- **Cache layer.** Redis when `REDIS_URL` is set, otherwise a built-in in-memory cache. Event lists, single events, analytics and QR images are cached. Writes invalidate the affected keys, and cached responses carry `X-Cache: HIT`.
- **Rate limiting.** Global limit on `/api`, a stricter one on login/register, and a per-minute limit on checkout.
- **Tests.** 64 unit and integration tests (Jest + Supertest + in-memory MongoDB). Paystack is mocked, so tests need no keys or network.
- **API docs.** Swagger UI at `/api/docs`. To use Postman, import `<url>/api/docs.json` (Import → Link).
- **Validation and errors.** Zod schemas on every input, with consistent `{ success, message, details }` error responses.
- **Security.** Bcrypt-hashed passwords, Helmet headers, webhook HMAC-SHA512 signature check. Ticket codes are never shown to creators.

## Tech stack

Node.js 20+, TypeScript, Express 5, MongoDB + Mongoose, Redis (ioredis), JWT, Zod, Paystack, `qrcode`, `node-cron`, Nodemailer, `express-rate-limit`, Swagger UI, Jest + Supertest + mongodb-memory-server.

## Run it locally

**Requirements:** Node.js 20+, and a MongoDB connection string (a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster or a local MongoDB). Redis is optional.

```bash
cd eventful_api
npm install
cp .env.example .env      # then fill in MONGO_URI, JWT_SECRET and PAYSTACK_SECRET_KEY
npm run dev               # http://localhost:5000, docs at http://localhost:5000/api/docs
```

Production build:

```bash
npm run build
npm start
```

### Tests

```bash
npm test                  # all tests
npm run test:coverage     # with a coverage report
npm run typecheck         # TypeScript check of src and tests
```

The first test run downloads a MongoDB binary (about 100 MB) for the in-memory test database.

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `MONGO_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes (prod) | Secret for signing tokens |
| `PAYSTACK_SECRET_KEY` | for paid events | Paystack secret key (`sk_test_...` for testing) |
| `APP_URL` | yes (prod) | Public URL of the API; used in share links and the Paystack callback |
| `REDIS_URL` | no | Redis connection string; without it an in-memory cache is used |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `1d` |
| `PAYSTACK_CALLBACK_URL` | no | Where Paystack redirects after checkout; default `APP_URL/api/payments/callback` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | no | Email delivery for reminders; without them reminders are in-app only |
| `REMINDER_CRON` | no | Reminder job schedule, default every minute |
| `RATE_LIMIT_WINDOW_MINUTES`, `RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX` | no | Rate limit settings |

## Try the full flow

**In the browser:** open an event from the landing page, click **Get tickets**, create an account in the panel and pay on Paystack (test mode: choose **Success**, or use the test card below). Your tickets and QR codes are then on **My tickets** (`/my-tickets`). Sign in to `/scanner` as the event's creator to check them in.

**Through the API:** use Swagger at `/api/docs`. After each register or login, click **Authorize** and paste the token.

1. **Register a creator**: `POST /api/auth/register` with `role: "creator"`.
2. **Create an event**: `POST /api/events`, for example
   ```json
   { "title": "Afrobeats Live", "description": "A night of live afrobeats.", "category": "concert",
     "venue": "Eko Convention Centre", "city": "Lagos", "startDate": "2027-03-01T18:00:00Z",
     "price": 5000, "capacity": 500, "reminders": ["1w", "1d"] }
   ```
   The response includes share links.
3. **Register an eventee** and buy a ticket: `POST /api/events/{id}/tickets` with `{ "quantity": 1 }`.
4. **Pay**: open `authorizationUrl` and use a [Paystack test card](https://paystack.com/docs/payments/test-payments/) (e.g. `4084 0840 8408 4081`, any future expiry, CVV `408`, PIN `0000`, OTP `123456`). Paystack redirects to the callback page, which issues the tickets.
5. **See the ticket and QR**: `GET /api/tickets/mine`, then `GET /api/tickets/{id}` (QR as data URL) or `GET /api/tickets/{id}/qr` (PNG).
6. **Set a reminder**: `POST /api/reminders` with `{ "eventId": "...", "offset": "3h" }`.
7. **As the creator, scan the ticket**: open `/scanner`, sign in, pick the event and scan the QR (or upload the PNG). Scanning again shows **Already used**. The API equivalent is `POST /api/tickets/verify` with `{ "code": "EVENTFUL-..." }`.
8. **As the creator, check the numbers**: `GET /api/analytics/overview`, `GET /api/analytics/events/{id}`, `GET /api/payments`.

## Using the gate scanner

Open `/scanner` on a phone (the camera needs HTTPS, which Render provides, or `localhost`). Sign in with a creator account, pick the event, tap **Start camera** and point it at a ticket QR code:

- **Green "Admit"**: valid ticket, now checked in. The attendee's name is shown.
- **Amber "Already used"**: this ticket was scanned before, with the time of the first check-in.
- **Red "Do not admit"**: not an Eventful ticket, a ticket for a different event, or a cancelled event.

The page vibrates and beeps on each result, shows a "checked in / sold" counter, and lists the last 10 scans. Without a camera (e.g. on a laptop) you can upload a picture of the QR code (such as the PNG from `GET /api/tickets/{id}/qr`) or paste the ticket code.

## Deploy (Render)

1. Create a free MongoDB Atlas cluster, and allow access from anywhere (`0.0.0.0/0`) under Network Access.
2. In Render, choose **New → Blueprint** and select this repository. `render.yaml` creates the web service and a free Redis-compatible Key Value instance.
3. Fill in `MONGO_URI` and `PAYSTACK_SECRET_KEY`, and set `APP_URL` to the service URL Render gives you (e.g. `https://eventful-api.onrender.com`).
4. In the Paystack dashboard (Settings → API Keys & Webhooks), set the webhook URL to `<APP_URL>/api/payments/webhook`.

On Render's free tier the service sleeps when idle. The first request after a quiet period can take up to a minute, and the reminder job only runs while the service is awake.

## API overview

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | public | Create account (`creator` / `eventee`) |
| POST | `/api/auth/login` | public | Get a JWT |
| GET | `/api/auth/me` | signed in | Current user |
| GET | `/api/events` | public | Browse upcoming events (search, category, city, dates, price, sort, pages) |
| GET | `/api/events/:id` | public | One event |
| GET | `/api/events/:id/share` | public | Social share links |
| GET | `/events/:id` | public | Event page with Open Graph tags and a **Get tickets** panel |
| GET | `/my-tickets` | eventee (signs in on the page) | My tickets with QR codes |
| POST | `/api/events` | creator | Create event |
| GET | `/api/events/mine` | creator | My events |
| PATCH | `/api/events/:id` | creator (owner) | Update event (reschedules reminders) |
| DELETE | `/api/events/:id` | creator (owner) | Delete, or cancel if tickets were sold |
| GET | `/api/events/:id/attendees` | creator (owner) | Who got tickets, check-in status |
| POST | `/api/events/:id/tickets` | eventee | Buy tickets (Paystack checkout / free) |
| GET | `/api/tickets/mine` | eventee | My tickets, upcoming and past |
| GET | `/api/tickets/:id` | eventee (owner) | Ticket with QR data URL |
| GET | `/api/tickets/:id/qr` | eventee (owner) | QR as PNG |
| POST | `/api/tickets/verify` | creator (owner) | Scan QR at the gate (optional `eventId` refuses other events' tickets) |
| GET | `/scanner` | creator (signs in on the page) | Camera QR scanner for the gate |
| GET | `/api/payments/verify/:reference` | eventee | Confirm payment, receive tickets |
| GET | `/api/payments/callback` | public | Paystack redirect target |
| POST | `/api/payments/webhook` | Paystack | Signed webhook |
| GET | `/api/payments` | creator | Payments for my events + totals |
| GET | `/api/payments/mine` | eventee | My payment history |
| GET/POST | `/api/reminders` | signed in | List / create my reminders |
| PATCH/DELETE | `/api/reminders/:id` | signed in (owner) | Change / turn off a reminder |
| GET | `/api/notifications` | signed in | My notifications (`?unread=true`) |
| PATCH | `/api/notifications/:id/read`, `/api/notifications/read-all` | signed in | Mark as read |
| GET | `/api/analytics/overview` | creator | All-time analytics |
| GET | `/api/analytics/events/:id` | creator (owner) | Per-event analytics |

## Project structure

```
src/
  app.ts, server.ts        Express app; startup (DB, cache, reminder job)
  config/                  env, MongoDB, cache (Redis / memory)
  models/                  User, Event, Ticket, Payment, Reminder, Notification
  middleware/              auth (JWT + roles), rate limiting, error handler
  services/                paystack, payment (checkout + fulfilment), qr, share,
                           reminder, notification (in-app + email), analytics
  controllers/, routes/    HTTP layer
  jobs/                    cron jobs: send due reminders, release expired seat holds
  views/eventPage.ts       public event page (share target + Get tickets panel)
  docs/openapi.ts          Swagger / OpenAPI spec
public/                    browser pages: landing (index.html), My tickets, gate scanner,
                           shared sign-in (auth.js) and the event page's ticket panel (event.js)
docs/screenshots/          screenshots used in this README
tests/
  unit/                    pure logic: durations, QR codes, share links, signatures, cache, rate limit
  integration/             auth, events, tickets + payments + QR, overbooking, scanner, reminders,
                           analytics, landing page, event page ticket panel and My tickets
```
