import { IEvent } from '../models/Event';
import { buildShareLinks } from '../services/share.service';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** JSON safe to embed in a <script> tag (a "</script>" inside a title cannot end the tag). */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

const MAX_PER_ORDER = 10;

/** What the ticket panel shows: open for sale, or why not. */
export function ticketState(event: IEvent, now = Date.now()) {
  const left = Math.max(event.capacity - event.ticketsSold - (event.ticketsReserved ?? 0), 0);
  if (event.status === 'cancelled') return { open: false as const, left, message: 'This event has been cancelled' };
  if (new Date(event.startDate).getTime() <= now) return { open: false as const, left, message: 'This event has already started' };
  if (event.ticketsSold >= event.capacity) return { open: false as const, left: 0, message: 'Sold out' };
  if (left === 0) {
    return { open: false as const, left, message: 'The last tickets are being paid for right now. Check back in a few minutes.' };
  }
  return { open: true as const, left, maxQuantity: Math.min(left, MAX_PER_ORDER) };
}

/**
 * The public page for an event: what share links open, and where visitors buy tickets.
 * Its Open Graph / Twitter tags give the event a rich preview (title, description, image)
 * on WhatsApp, X, Facebook, LinkedIn, etc. The ticket panel is driven by /event.js.
 */
export function renderEventPage(event: IEvent & { _id: unknown }): string {
  const share = buildShareLinks(event);
  const id = String(event._id);
  const description = event.description.length > 200 ? `${event.description.slice(0, 197)}...` : event.description;
  const when = new Date(event.startDate).toLocaleString('en-NG', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Africa/Lagos' });
  const price = event.price === 0 ? 'Free' : `₦${event.price.toLocaleString('en-NG')}`;
  const state = ticketState(event);
  const place = `${event.venue}${event.city ? `, ${event.city}` : ''}`;

  const links = Object.entries(share.links)
    .map(([name, href]) => `<a href="${escape(href)}" target="_blank" rel="noopener">${escape(name === 'x' ? 'X' : name[0].toUpperCase() + name.slice(1))}</a>`)
    .join('');

  const quantityOptions = state.open
    ? Array.from({ length: state.maxQuantity }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')
    : '';

  const panel = state.open
    ? `<div class="buy-price">${escape(price)}${event.price > 0 ? ' <small>per ticket</small>' : ''}</div>
      <p class="buy-left${state.left <= 10 ? ' low' : ''}">${state.left <= 10 ? `Only ${state.left} left` : `${state.left} tickets available`}</p>
      <form id="buyForm" class="buy-row">
        <label>Tickets <select id="qty" name="quantity">${quantityOptions}</select></label>
        <button id="buyBtn" class="btn" type="submit">${event.price === 0 ? 'Get free tickets' : 'Get tickets'}</button>
      </form>
      <p id="buyTotal" class="buy-total"></p>
      <div id="buyAuth" class="auth" hidden></div>
      <div id="buyMsg" role="status" aria-live="polite"></div>
      <p class="secure">${event.price === 0 ? 'Free entry, a ticket with a QR code is still required.' : 'Secure payment with Paystack. Each ticket comes with its own QR code.'}</p>`
    : `<div class="buy-price">${escape(price)}</div>
      <p class="buy-closed">${escape(state.message)}</p>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(event.title)} | Eventful</title>
<meta name="description" content="${escape(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Eventful">
<meta property="og:title" content="${escape(event.title)}">
<meta property="og:description" content="${escape(`${when} · ${event.venue} · ${price}`)}">
<meta property="og:url" content="${escape(share.url)}">
${event.imageUrl ? `<meta property="og:image" content="${escape(event.imageUrl)}">` : ''}
<meta name="twitter:card" content="${event.imageUrl ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${escape(event.title)}">
<meta name="twitter:description" content="${escape(description)}">
<link rel="stylesheet" href="/app.css">
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a href="/" class="logo"><span class="logo-mark">E</span>Eventful</a>
      <nav aria-label="Main">
        <a href="/#events" class="hide-sm">Events</a>
        <a href="/my-tickets">My tickets</a>
        <span id="userSlot"></span>
      </nav>
    </div>
  </header>

  <main class="event-page">
    <article>
      ${event.imageUrl ? `<img class="event-hero-img" src="${escape(event.imageUrl)}" alt="">` : ''}
      <p class="event-cat">${escape(event.category)}</p>
      <h1>${escape(event.title)}</h1>
      <ul class="facts">
        <li><span aria-hidden="true">📅</span><span>${escape(when)} (WAT)</span></li>
        <li><span aria-hidden="true">📍</span><span>${escape(place)}</span></li>
        <li><span aria-hidden="true">🎟️</span><span>${escape(price)}${event.price > 0 ? ' per ticket' : ''}</span></li>
      </ul>
      <p class="event-desc">${escape(event.description)}</p>
      <h2>Share this event</h2>
      <div class="share">${links}<button id="native" type="button" hidden>Share…</button><button id="copy" type="button">Copy link</button></div>
    </article>

    <aside class="buy" id="buy" aria-label="Tickets"
      data-event-id="${escape(id)}" data-price="${event.price}" data-title="${escape(event.title)}">
      ${panel}
    </aside>
  </main>

  <script>
    var url = ${scriptJson(share.url)}, text = ${scriptJson(share.text)};
    var native = document.getElementById('native');
    if (navigator.share) { native.hidden = false; native.onclick = function(){ navigator.share({ title: document.title, text: text, url: url }); }; }
    document.getElementById('copy').onclick = function(){ navigator.clipboard.writeText(url).then(function(){ document.getElementById('copy').textContent = 'Copied!'; }); };
  </script>
  <script src="/auth.js"></script>
  <script src="/event.js"></script>
</body>
</html>`;
}
