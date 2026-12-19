import { IEvent } from '../models/Event';
import { buildShareLinks } from '../services/share.service';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** JSON safe to embed in a <script> tag (a "</script>" inside a title cannot end the tag). */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/**
 * The public page a shared link opens. Its Open Graph / Twitter tags give the event a
 * rich preview (title, description, image) on WhatsApp, X, Facebook, LinkedIn, etc.
 */
export function renderEventPage(event: IEvent & { _id: unknown }): string {
  const share = buildShareLinks(event);
  const description = event.description.length > 200 ? `${event.description.slice(0, 197)}...` : event.description;
  const when = new Date(event.startDate).toLocaleString('en-NG', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  });
  const price = event.price === 0 ? 'Free' : `₦${event.price.toLocaleString('en-NG')}`;
  const left = Math.max(event.capacity - event.ticketsSold - (event.ticketsReserved ?? 0), 0);
  const status = event.status === 'cancelled' ? 'This event has been cancelled' : left === 0 ? 'Sold out' : `${left} tickets left`;

  const links = Object.entries(share.links)
    .map(([name, href]) => `<a href="${escape(href)}" target="_blank" rel="noopener">${escape(name === 'x' ? 'X' : name[0].toUpperCase() + name.slice(1))}</a>`)
    .join('');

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
<style>
  body{font-family:system-ui,-apple-system,sans-serif;max-width:640px;margin:40px auto;padding:0 20px;color:#1f2937;line-height:1.5}
  img{width:100%;border-radius:12px;max-height:320px;object-fit:cover}
  .meta{color:#4b5563}.status{font-weight:600;color:#7c3aed}
  .share{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
  .share a,.share button{padding:8px 14px;border-radius:999px;border:1px solid #d1d5db;background:#fff;color:#111827;text-decoration:none;font:inherit;cursor:pointer}
</style>
</head>
<body>
  ${event.imageUrl ? `<img src="${escape(event.imageUrl)}" alt="">` : ''}
  <h1>${escape(event.title)}</h1>
  <p class="meta">${escape(when)} (WAT)<br>${escape(event.venue)}${event.city ? `, ${escape(event.city)}` : ''}<br>${escape(price)} · <span class="status">${escape(status)}</span></p>
  <p>${escape(event.description).replace(/\n/g, '<br>')}</p>
  <h2>Share this event</h2>
  <div class="share">${links}<button id="native" hidden>Share…</button><button id="copy">Copy link</button></div>
  <script>
    var url = ${scriptJson(share.url)}, text = ${scriptJson(share.text)};
    var native = document.getElementById('native');
    if (navigator.share) { native.hidden = false; native.onclick = function(){ navigator.share({ title: document.title, text: text, url: url }); }; }
    document.getElementById('copy').onclick = function(){ navigator.clipboard.writeText(url).then(function(){ document.getElementById('copy').textContent = 'Copied!'; }); };
  </script>
</body>
</html>`;
}
