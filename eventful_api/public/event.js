/*
 * Event page ticket panel: pick a quantity, sign in or sign up if needed, then
 * paid events go to Paystack and free events are confirmed straight away.
 */
(function () {
  'use strict';

  var A = window.EventfulAuth;
  var $ = function (id) { return document.getElementById(id); };
  var panel = $('buy');

  A.renderUserSlot($('userSlot'), function () { location.reload(); });

  var form = $('buyForm');
  if (!form) return; // sales closed: the server already rendered the reason

  var eventId = panel.getAttribute('data-event-id');
  var price = Number(panel.getAttribute('data-price'));
  var naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });

  function quantity() { return Number($('qty').value); }

  function updateTotal() {
    $('buyTotal').textContent = price > 0 ? 'Total: ' + naira.format(price * quantity()) : '';
  }
  $('qty').addEventListener('change', updateTotal);
  updateTotal();

  function message(kind, text, link) {
    var box = $('buyMsg');
    box.innerHTML = '';
    if (!text) return;
    var p = A.el('p', { class: 'notice ' + kind, text: text + (link ? ' ' : '') });
    if (link) p.append(A.el('a', { href: link.href, text: link.text }));
    box.append(p);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    message('', '');
    var user = A.getUser();
    if (!user || !A.getToken()) return askToSignIn();
    if (user.role !== 'eventee') {
      return message('warn', 'You are signed in as an event creator (' + user.name + '). Creator accounts cannot buy tickets. Sign out and sign in as an eventee.');
    }
    buy();
  });

  function askToSignIn() {
    var box = $('buyAuth');
    box.hidden = false;
    A.renderAuthForm(box, {
      title: 'Create an account or sign in to get your tickets',
      onDone: function (user) {
        box.hidden = true;
        A.renderUserSlot($('userSlot'), function () { location.reload(); });
        if (user.role !== 'eventee') {
          return message('warn', 'That is an event creator account. Creator accounts cannot buy tickets. Sign out and use an eventee account.');
        }
        buy();
      },
    });
  }

  function buy() {
    var button = $('buyBtn');
    var done = A.busy(button, price > 0 ? 'Starting checkout…' : 'Getting tickets…');
    A.api('/api/events/' + eventId + '/tickets', { method: 'POST', body: { quantity: quantity() } }).then(function (r) {
      if (r.status === 401) {
        done();
        return askToSignIn();
      }
      if (r.status !== 201) {
        done();
        return message('bad', A.errorMessage(r.body));
      }
      var data = r.body.data;
      if (data.authorizationUrl) {
        // Paystack takes over from here; it returns to /api/payments/callback when done.
        button.lastChild.textContent = 'Redirecting to Paystack…';
        location.href = data.authorizationUrl;
        return;
      }
      done();
      var n = (data.tickets || []).length;
      form.hidden = true;
      $('buyTotal').hidden = true;
      message('ok', 'You’re in! ' + n + ' ticket' + (n === 1 ? '' : 's') + ' confirmed.', { href: '/my-tickets', text: 'View my tickets and QR codes →' });
    });
  }
})();
