/* My tickets: the signed-in eventee's tickets with their QR codes. */
(function () {
  'use strict';

  var A = window.EventfulAuth;
  var $ = function (id) { return document.getElementById(id); };
  var el = A.el;

  function refreshUserSlot() {
    A.renderUserSlot($('userSlot'), function () { start(); });
  }

  function notice(kind, text) {
    $('banner').innerHTML = '';
    if (text) $('banner').append(el('p', { class: 'notice ' + kind, text: text }));
  }

  function start() {
    refreshUserSlot();
    $('content').innerHTML = '';
    var user = A.getUser();
    if (!user || !A.getToken()) {
      $('authCard').hidden = false;
      A.renderAuthForm($('auth'), {
        title: 'Sign in to see your tickets',
        mode: 'signin',
        focus: false,
        onDone: function () { $('authCard').hidden = true; start(); },
      });
      return;
    }
    $('authCard').hidden = true;
    if (user.role !== 'eventee') {
      $('content').append(
        el('div', { class: 'empty' }, [
          el('strong', { text: 'Creator accounts don’t hold tickets' }),
          el('p', { class: 'muted', text: 'To check people in at your event, use the scanner. To see your own tickets, sign out and sign in as an eventee.' }),
          el('a', { class: 'btn', href: '/scanner', text: 'Open the scanner' }),
        ]),
      );
      return;
    }
    load();
  }

  function load() {
    $('content').append(el('p', { class: 'muted', text: 'Loading your tickets…' }));
    A.api('/api/tickets/mine').then(function (r) {
      $('content').innerHTML = '';
      if (r.status === 401) return start();
      if (r.status !== 200) return notice('bad', A.errorMessage(r.body));
      var upcoming = r.body.data.upcoming || [];
      var past = r.body.data.past || [];

      if (!upcoming.length && !past.length) {
        $('content').append(
          el('div', { class: 'empty' }, [
            el('strong', { text: 'No tickets yet' }),
            el('p', { class: 'muted', text: 'Find an event you like and get tickets. They will appear here with their QR codes.' }),
            el('a', { class: 'btn', href: '/#events', text: 'Browse events' }),
          ]),
        );
        return;
      }
      if (upcoming.length) section('Upcoming', upcoming, false);
      if (past.length) section('Past events', past, true);
    });
  }

  function section(title, tickets, isPast) {
    // "Ticket 2 of 3" numbering per event.
    var totals = {};
    tickets.forEach(function (t) { totals[t.event._id] = (totals[t.event._id] || 0) + 1; });
    var seen = {};

    var grid = el('div', { class: 'tickets' });
    tickets.forEach(function (t) {
      seen[t.event._id] = (seen[t.event._id] || 0) + 1;
      var label = totals[t.event._id] > 1 ? 'Ticket ' + seen[t.event._id] + ' of ' + totals[t.event._id] : 'Admit one';
      grid.append(ticketCard(t, label, isPast));
    });
    $('content').append(el('h2', { text: title + ' (' + tickets.length + ')' }), grid);
  }

  function ticketCard(t, label, isPast) {
    var ev = t.event;
    var when = new Date(ev.startDate).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

    var status;
    if (ev.status === 'cancelled') status = el('span', { class: 'pill cancelled', text: 'Event cancelled' });
    else if (t.status === 'used') status = el('span', { class: 'pill used', text: 'Checked in' + (t.checkedInAt ? ' · ' + new Date(t.checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '') });
    else if (isPast) status = el('span', { class: 'pill used', text: 'Not used' });
    else status = el('span', { class: 'pill valid', text: 'Valid' });

    var titleLink = el('a', { href: '/events/' + ev._id, text: ev.title });
    var info = el('div', { class: 'ticket-info' }, [
      el('span', { class: 'small muted', text: label }),
      el('h3', {}, [titleLink]),
      el('span', { class: 'ticket-meta', text: when }),
      el('span', { class: 'ticket-meta', text: ev.venue + (ev.city ? ', ' + ev.city : '') }),
      status,
    ]);

    var qr = el('div', { class: 'ticket-qr' + (t.status === 'used' ? ' is-used' : '') }, [el('div', { class: 'qr-placeholder', 'aria-label': 'Loading QR code' })]);
    loadQr(t._id, qr, ev.title);

    return el('article', { class: 'ticket' + (isPast ? ' past' : '') }, [info, qr]);
  }

  /** The list endpoint has no images; each ticket's QR comes from GET /api/tickets/:id. */
  function loadQr(ticketId, box, title) {
    A.api('/api/tickets/' + ticketId).then(function (r) {
      box.innerHTML = '';
      if (r.status !== 200 || !r.body.data.qrCode) {
        box.append(el('span', { class: 'small muted', text: 'QR unavailable' }));
        return;
      }
      var src = r.body.data.qrCode;
      box.append(
        el('img', { src: src, alt: 'QR code for your ticket to ' + title }),
        el('a', { href: src, download: 'eventful-ticket-' + ticketId + '.png', text: 'Download QR' }),
      );
    });
  }

  // Arriving from checkout: "?confirmed=1".
  if (/[?&]confirmed=1/.test(location.search)) notice('ok', 'Payment confirmed. Your tickets are below.');
  start();
})();
