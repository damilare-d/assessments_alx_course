/* Landing page: live events, ready-to-paste walkthrough snippets and event-id links. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ID_KEY = 'eventful.walkthrough.eventId';

  // ---------- Walkthrough snippets ----------
  // A short random suffix makes the sample emails unique per page load (no "email already used").
  var run = Math.random().toString(36).slice(2, 7);

  function at(daysAhead, hourUtc) {
    var d = new Date(Date.now() + daysAhead * 864e5);
    d.setUTCHours(hourUtc, 0, 0, 0);
    return d.toISOString();
  }

  var snippets = {
    creator: { name: 'Ada Organiser', email: 'creator.' + run + '@example.com', password: 'password123', role: 'creator' },
    event: {
      title: 'Afrobeats Live in Lagos',
      description: 'A night of live afrobeats with the best bands in the city.',
      category: 'concert',
      venue: 'Eko Convention Centre',
      city: 'Lagos',
      startDate: at(14, 17),
      price: 5000,
      capacity: 200,
      reminders: ['1w', '1d'],
    },
    eventee: { name: 'Tolu Fan', email: 'fan.' + run + '@example.com', password: 'password123', role: 'eventee' },
    reminder: { eventId: '<your event id>', offset: '3h', note: 'Leave home early, traffic!' },
    soonEvent: {
      title: 'Quick Reminder Test',
      description: 'An event starting soon, to see a reminder arrive.',
      venue: 'Online',
      startDate: '<set by the page>',
      price: 0,
      capacity: 10,
      reminders: ['10m'],
    },
  };

  function renderSnippets() {
    var eventId = currentEventId();
    snippets.reminder.eventId = eventId || '<your event id>';
    // Starts 15 minutes from now, so the 10-minute reminder fires about 5 minutes later.
    snippets.soonEvent.startDate = new Date(Date.now() + 15 * 60000).toISOString();
    document.querySelectorAll('pre[data-snippet]').forEach(function (pre) {
      pre.textContent = JSON.stringify(snippets[pre.getAttribute('data-snippet')], null, 2);
    });
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.copy');
    if (!btn) return;
    if (btn.nextElementSibling.getAttribute('data-snippet') === 'soonEvent') renderSnippets(); // fresh time
    var text = btn.nextElementSibling.textContent;
    var done = function () {
      btn.textContent = 'Copied!';
      setTimeout(function () { btn.textContent = 'Copy'; }, 1500);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
    function fallback() {
      var range = document.createRange();
      range.selectNodeContents(btn.nextElementSibling);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      btn.textContent = 'Press Ctrl/⌘+C';
    }
  });

  // ---------- Event id box ----------
  var OBJECT_ID = /^[a-f0-9]{24}$/i;

  function currentEventId() {
    var v = $('eventId').value.trim();
    return OBJECT_ID.test(v) ? v : '';
  }

  function applyEventId() {
    var raw = $('eventId').value.trim();
    var id = currentEventId();
    if (id) localStorage.setItem(ID_KEY, id);
    else if (!raw) localStorage.removeItem(ID_KEY);

    document.querySelectorAll('[data-event-link]').forEach(function (a) {
      var template = a.getAttribute('data-event-link');
      if (id) {
        a.href = template.replace('{id}', id);
        a.classList.remove('disabled');
        a.removeAttribute('aria-disabled');
        if (a.classList.contains('endpoint')) a.textContent = 'GET ' + template.replace('{id}', id.slice(0, 6) + '…');
      } else {
        a.removeAttribute('href');
        a.classList.add('disabled');
        a.setAttribute('aria-disabled', 'true');
        if (a.classList.contains('endpoint')) a.textContent = 'GET ' + template;
      }
    });

    $('eventIdHint').textContent = !raw
      ? 'Links that need an event id are greyed out until you paste one.'
      : id ? 'Links below now point to this event.' : 'That does not look like an event id (24 letters/digits).';
    renderSnippets();
  }

  $('eventId').addEventListener('input', applyEventId);
  $('clearEventId').addEventListener('click', function () {
    $('eventId').value = '';
    applyEventId();
    $('eventId').focus();
  });
  $('eventId').value = localStorage.getItem(ID_KEY) || '';
  applyEventId();

  // ---------- Live events ----------
  var naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });

  function eventCard(e) {
    var a = document.createElement('a');
    a.className = 'event-card';
    a.href = '/events/' + e._id;

    var top = document.createElement('div');
    top.className = 'event-top';

    var body = document.createElement('div');
    body.className = 'event-body';
    var cat = document.createElement('span');
    cat.className = 'event-cat';
    cat.textContent = e.category;
    var title = document.createElement('span');
    title.className = 'event-title';
    title.textContent = e.title;
    var meta = document.createElement('span');
    meta.className = 'event-meta';
    var when = new Date(e.startDate).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    meta.textContent = when + ' · ' + e.venue + (e.city ? ', ' + e.city : '');
    body.append(cat, title, meta);

    var foot = document.createElement('div');
    foot.className = 'event-foot';
    var price = document.createElement('span');
    price.className = 'event-price';
    price.textContent = e.price === 0 ? 'Free' : naira.format(e.price);
    var left = document.createElement('span');
    left.className = 'event-left' + (e.ticketsRemaining <= 10 ? ' low' : '');
    left.textContent = e.ticketsRemaining === 0 ? 'Sold out' : e.ticketsRemaining + ' left';
    foot.append(price, left);

    a.append(top, body, foot);
    return a;
  }

  function showEmpty(title, text) {
    var grid = $('eventGrid');
    grid.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'empty';
    var strong = document.createElement('strong');
    strong.textContent = title;
    var p = document.createElement('p');
    p.className = 'muted';
    p.textContent = text;
    box.append(strong, p);
    grid.append(box);
  }

  fetch('/api/events?limit=6')
    .then(function (res) { return res.json(); })
    .then(function (body) {
      var events = body.data || [];
      $('statEvents').textContent = body.pagination ? body.pagination.total : events.length;
      if (!events.length) {
        return showEmpty('No upcoming events yet', 'Create the first one in step 2 of the walkthrough below, then refresh this page.');
      }
      var grid = $('eventGrid');
      grid.innerHTML = '';
      events.forEach(function (e) { grid.append(eventCard(e)); });
    })
    .catch(function () {
      $('statEvents').textContent = '–';
      showEmpty('Could not load events', 'The server may be waking up (free hosting sleeps when idle). Refresh in a moment.');
    });

  // ---------- Decorative QR on the hero ticket ----------
  (function drawQr() {
    var svg = $('heroQr');
    var size = 25;
    var seed = 7;
    var rand = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // The three corner "finder" squares plus their white margin occupy 8x8 cells each.
    var corner = function (x, y) {
      if (x < 8 && y < 8) return [x, y];
      if (x >= size - 8 && y < 8) return [x - (size - 7), y];
      if (x < 8 && y >= size - 8) return [x, y - (size - 7)];
      return null;
    };
    var parts = [];
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var c = corner(x, y);
        var on;
        if (c) {
          var fx = c[0], fy = c[1];
          var inside = fx >= 0 && fx <= 6 && fy >= 0 && fy <= 6;
          on = inside && (fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4));
        } else {
          on = rand() > 0.52;
        }
        if (on) parts.push('M' + x + ' ' + y + 'h1v1h-1z');
      }
    }
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', parts.join(''));
    path.setAttribute('fill', '#111827');
    svg.append(path);
  })();
})();
