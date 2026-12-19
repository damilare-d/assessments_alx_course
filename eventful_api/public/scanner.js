/*
 * Eventful gate scanner.
 * Signs in a creator, lets them pick one of their events, then reads ticket QR codes from the
 * camera (decoded in the browser with jsQR) and checks each one in with POST /api/tickets/verify.
 */
(function () {
  'use strict';

  var TOKEN_KEY = 'eventful.scanner.token';
  var EVENT_KEY = 'eventful.scanner.event';
  var RESULT_MS = 2500; // how long a result stays on screen before scanning resumes
  var REPEAT_MS = 4000; // ignore the same code seen again within this window

  var $ = function (id) { return document.getElementById(id); };
  var state = { token: localStorage.getItem(TOKEN_KEY), user: null, stream: null, busy: false, lastCode: '', lastAt: 0, resultTimer: null };

  // ---------- API ----------
  function api(path, options) {
    options = options || {};
    var headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return fetch(path, { method: options.method || 'GET', headers: headers, body: options.body ? JSON.stringify(options.body) : undefined })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (res.status === 401 && state.token) signOut('Your session expired. Please sign in again.');
          return { status: res.status, body: body };
        });
      });
  }

  // ---------- Sign in ----------
  $('signInForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target;
    var button = form.querySelector('button');
    button.disabled = true;
    $('signInError').textContent = '';
    api('/api/auth/login', { method: 'POST', body: { email: form.email.value, password: form.password.value } })
      .then(function (r) {
        if (r.status !== 200) throw new Error(r.body.message || 'Sign in failed');
        if (r.body.data.user.role !== 'creator') throw new Error('Only creator accounts can scan tickets.');
        state.token = r.body.data.token;
        localStorage.setItem(TOKEN_KEY, state.token);
        return start();
      })
      .catch(function (err) { $('signInError').textContent = err.message === 'Failed to fetch' ? 'Cannot reach the server. Check your connection.' : err.message; })
      .finally(function () { button.disabled = false; });
  });

  $('signOut').addEventListener('click', function () { signOut(); });

  function signOut(message) {
    state.token = null;
    localStorage.removeItem(TOKEN_KEY);
    stopCamera();
    $('scanView').hidden = true;
    $('signInView').hidden = false;
    $('who').hidden = $('signOut').hidden = true;
    $('signInError').textContent = message || '';
  }

  function start() {
    return api('/api/auth/me').then(function (r) {
      if (r.status !== 200 || r.body.data.role !== 'creator') return signOut(r.status === 200 ? 'Only creator accounts can scan tickets.' : '');
      state.user = r.body.data;
      $('who').textContent = state.user.name;
      $('who').hidden = $('signOut').hidden = false;
      $('signInView').hidden = true;
      $('scanView').hidden = false;
      return loadEvents();
    });
  }

  // ---------- Events & progress ----------
  function loadEvents() {
    return api('/api/events/mine?limit=100').then(function (r) {
      var select = $('eventSelect');
      select.innerHTML = '';
      var events = (r.body.data || []).filter(function (e) { return e.status === 'published'; });
      if (!events.length) {
        select.appendChild(new Option('You have no active events', ''));
        select.disabled = true;
        $('progressText').textContent = '';
        return;
      }
      // Soonest upcoming first, then past events.
      var now = Date.now();
      events.sort(function (a, b) {
        var ta = new Date(a.startDate).getTime(), tb = new Date(b.startDate).getTime();
        var pa = ta < now - 864e5, pb = tb < now - 864e5;
        return pa === pb ? (pa ? tb - ta : ta - tb) : pa ? 1 : -1;
      });
      events.forEach(function (e) {
        var date = new Date(e.startDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
        select.appendChild(new Option(e.title + ' · ' + date, e._id));
      });
      select.disabled = false;
      var saved = localStorage.getItem(EVENT_KEY);
      if (saved && events.some(function (e) { return e._id === saved; })) select.value = saved;
      refreshProgress();
    });
  }

  $('eventSelect').addEventListener('change', function () {
    localStorage.setItem(EVENT_KEY, this.value);
    refreshProgress();
  });

  function refreshProgress() {
    var id = $('eventSelect').value;
    if (!id) return;
    api('/api/analytics/events/' + id).then(function (r) {
      if (r.status !== 200) return;
      var d = r.body.data;
      var pct = d.ticketsSold ? Math.round((d.attendees / d.ticketsSold) * 100) : 0;
      $('progressBar').style.width = pct + '%';
      $('progressText').textContent = d.attendees + ' / ' + d.ticketsSold + ' checked in';
    });
  }

  // ---------- Camera ----------
  $('startCamera').addEventListener('click', function () { startCamera(); });
  $('cameraSelect').addEventListener('change', function () { startCamera(this.value); });

  function startCamera(deviceId) {
    $('cameraError').textContent = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('cameraError').textContent = 'Camera not available here (it needs HTTPS or localhost). Use the code box or image upload below.';
      return;
    }
    stopCamera();
    var constraints = { audio: false, video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } } };
    navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
      state.stream = stream;
      var video = $('video');
      video.srcObject = stream;
      return video.play().then(function () {
        $('cameraIdle').hidden = true;
        listCameras(stream);
        requestAnimationFrame(tick);
      });
    }).catch(function (err) {
      $('cameraError').textContent = err.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow it in your browser settings, or use the options below.'
        : 'Could not start the camera: ' + err.message;
    });
  }

  function listCameras(stream) {
    navigator.mediaDevices.enumerateDevices().then(function (devices) {
      var cams = devices.filter(function (d) { return d.kind === 'videoinput'; });
      var select = $('cameraSelect');
      if (cams.length < 2) { select.hidden = true; return; }
      var current = stream.getVideoTracks()[0].getSettings().deviceId;
      select.innerHTML = '';
      cams.forEach(function (c, i) { select.appendChild(new Option(c.label || 'Camera ' + (i + 1), c.deviceId)); });
      select.value = current;
      select.hidden = false;
    });
  }

  function stopCamera() {
    if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); });
    state.stream = null;
    $('cameraIdle').hidden = false;
  }

  function tick() {
    if (!state.stream) return;
    var video = $('video');
    if (!state.busy && video.readyState === video.HAVE_ENOUGH_DATA) {
      var code = decode(video, video.videoWidth, video.videoHeight);
      if (code) handleScan(code);
    }
    requestAnimationFrame(tick);
  }

  /** Draws the source onto a small canvas and runs jsQR over it. */
  function decode(source, width, height) {
    var scale = Math.min(1, 640 / Math.max(width, height));
    var w = Math.round(width * scale), h = Math.round(height * scale);
    var canvas = $('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);
    var found = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
    return found && found.data ? found.data : null;
  }

  // ---------- Fallbacks ----------
  $('manualForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var value = $('manualCode').value.trim();
    if (value) { handleScan(value, true); $('manualCode').value = ''; }
  });

  $('fileInput').addEventListener('change', function () {
    var file = this.files[0];
    this.value = '';
    if (!file) return;
    var img = new Image();
    img.onload = function () {
      var code = decode(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(img.src);
      if (code) handleScan(code, true);
      else showResult('bad', '!', 'No QR code found', '', 'Try a sharper, closer image of the ticket QR code.');
    };
    img.src = URL.createObjectURL(file);
  });

  // ---------- Verify ----------
  function handleScan(code, manual) {
    var now = Date.now();
    if (!manual && code === state.lastCode && now - state.lastAt < REPEAT_MS) return;
    state.lastCode = code;
    state.lastAt = now;
    state.busy = true;

    var eventId = $('eventSelect').value;
    var body = { code: code };
    if (eventId) body.eventId = eventId;

    api('/api/tickets/verify', { method: 'POST', body: body }).then(function (r) {
      var b = r.body;
      var person = (b.data && b.data.eventee) || (b.details && b.details.eventee) || null;
      var name = person ? person.name : '';
      if (r.status === 200) {
        showResult('ok', '✓', 'Admit', name, b.data.event.title);
        addHistory('ok', name || 'Ticket', 'Admitted');
        refreshProgress();
      } else if (r.status === 409) {
        var at = b.details && b.details.checkedInAt ? new Date(b.details.checkedInAt).toLocaleTimeString() : '';
        showResult('warn', '!', 'Already used', name, at ? 'Checked in at ' + at : '');
        addHistory('warn', name || 'Ticket', 'Already used');
      } else if (r.status === 401) {
        state.busy = false;
      } else {
        var msg = b.message || 'Could not verify this ticket';
        if (r.status === 404) msg = 'This QR code is not a valid Eventful ticket.';
        showResult('bad', '✕', 'Do not admit', '', msg);
        addHistory('bad', 'Rejected', msg);
      }
    }).catch(function () {
      showResult('bad', '✕', 'No connection', '', 'Could not reach the server. Try again.');
    });
  }

  function showResult(kind, icon, title, name, detail) {
    var el = $('result');
    el.className = 'result ' + kind;
    $('resultIcon').textContent = icon;
    $('resultTitle').textContent = title;
    $('resultName').textContent = name || '';
    $('resultDetail').textContent = detail || '';
    el.hidden = false;
    feedback(kind);
    clearTimeout(state.resultTimer);
    state.resultTimer = setTimeout(hideResult, kind === 'ok' ? RESULT_MS : RESULT_MS * 2);
  }

  function hideResult() {
    clearTimeout(state.resultTimer);
    $('result').hidden = true;
    state.busy = false;
  }
  $('resultNext').addEventListener('click', hideResult);

  function addHistory(kind, label, detail) {
    var list = $('history');
    if (list.firstElementChild && !list.firstElementChild.querySelector('.dot')) list.innerHTML = '';
    var li = document.createElement('li');
    var dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = kind === 'ok' ? 'var(--ok)' : kind === 'warn' ? 'var(--warn)' : 'var(--bad)';
    var text = document.createElement('span');
    text.textContent = label + ' · ' + detail;
    var time = document.createElement('span');
    time.className = 'time';
    time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.append(dot, text, time);
    list.prepend(li);
    while (list.children.length > 10) list.lastElementChild.remove();
  }

  // Vibration + a short tone: high for admit, low for problems.
  var audio;
  function feedback(kind) {
    if (navigator.vibrate) navigator.vibrate(kind === 'ok' ? 80 : [120, 80, 120]);
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var osc = audio.createOscillator(), gain = audio.createGain();
      osc.frequency.value = kind === 'ok' ? 880 : 220;
      gain.gain.setValueAtTime(0.15, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.25);
    } catch (e) { /* sound is optional */ }
  }

  // ---------- Boot ----------
  if (state.token) start().catch(function () { signOut(); });
})();
