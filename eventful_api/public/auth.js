/*
 * Shared sign-in for the eventee pages (event page and My tickets).
 * Keeps the JWT in localStorage and exposes window.EventfulAuth.
 */
(function () {
  'use strict';

  var TOKEN_KEY = 'eventful.token';
  var USER_KEY = 'eventful.user';

  function getToken() { return localStorage.getItem(TOKEN_KEY); }
  function getUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; }
  }
  function save(data) {
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, JSON.stringify({ name: data.user.name, email: data.user.email, role: data.user.role }));
  }
  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  /** fetch wrapper: JSON in/out, adds the token, signs out on an expired token. */
  function api(path, options) {
    options = options || {};
    var headers = { 'Content-Type': 'application/json' };
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(path, { method: options.method || 'GET', headers: headers, body: options.body ? JSON.stringify(options.body) : undefined })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (res.status === 401 && token) signOut();
          return { status: res.status, body: body };
        });
      }, function () {
        return { status: 0, body: { message: 'Cannot reach the server. If the site was asleep it may take up to a minute to wake up. Please try again.' } };
      });
  }

  /** A readable message from an API error body. */
  function errorMessage(body) {
    if (body && body.details && body.details.length && body.details[0].message) {
      var d = body.details[0];
      return (d.field ? d.field.charAt(0).toUpperCase() + d.field.slice(1) + ': ' : '') + d.message;
    }
    return (body && body.message) || 'Something went wrong. Please try again.';
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { node.append(c); });
    return node;
  }

  /** Puts a button into a busy state; returns a function that restores it. */
  function busy(button, label) {
    var original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = '';
    button.append(el('span', { class: 'spinner', 'aria-hidden': 'true' }), document.createTextNode(label || 'Please wait…'));
    return function () { button.disabled = false; button.innerHTML = original; };
  }

  /**
   * Renders a "Sign in / Create account" box into `container`.
   * New accounts are eventee accounts (people who buy tickets).
   * Calls onDone(user) once signed in.
   */
  function renderAuthForm(container, opts) {
    opts = opts || {};
    container.innerHTML = '';
    var mode = opts.mode || 'signup';

    var heading = el('h3', { text: opts.title || 'Sign in to continue' });
    var tabSignup = el('button', { type: 'button', role: 'tab', text: 'Create account' });
    var tabSignin = el('button', { type: 'button', role: 'tab', text: 'Sign in' });
    var tabs = el('div', { class: 'tabs', role: 'tablist' }, [tabSignup, tabSignin]);

    var nameField = el('label', {}, ['Full name', el('input', { name: 'name', autocomplete: 'name', required: '', minlength: '2' })]);
    var emailField = el('label', {}, ['Email', el('input', { name: 'email', type: 'email', autocomplete: 'email', required: '' })]);
    var passwordInput = el('input', { name: 'password', type: 'password', required: '', minlength: '8' });
    var passwordField = el('label', {}, ['Password', passwordInput]);
    var submit = el('button', { type: 'submit', class: 'btn' });
    var error = el('p', { class: 'error', role: 'alert' });
    var form = el('form', { novalidate: '' }, [nameField, emailField, passwordField, submit, error]);

    function setMode(next) {
      mode = next;
      tabSignup.setAttribute('aria-selected', String(mode === 'signup'));
      tabSignin.setAttribute('aria-selected', String(mode === 'signin'));
      nameField.hidden = mode !== 'signup';
      nameField.querySelector('input').required = mode === 'signup';
      passwordInput.setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
      submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
      error.textContent = '';
    }
    tabSignup.addEventListener('click', function () { setMode('signup'); });
    tabSignin.addEventListener('click', function () { setMode('signin'); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      error.textContent = '';
      var data = { email: form.email.value.trim(), password: form.password.value };
      if (mode === 'signup') {
        data.name = form.name.value.trim();
        data.role = 'eventee';
        if (data.name.length < 2) { error.textContent = 'Please enter your name.'; return; }
        if (data.password.length < 8) { error.textContent = 'Password must be at least 8 characters.'; return; }
      }
      if (!data.email) { error.textContent = 'Please enter your email.'; return; }
      var done = busy(submit, mode === 'signup' ? 'Creating account…' : 'Signing in…');
      api(mode === 'signup' ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: data }).then(function (r) {
        done();
        if (r.status !== 200 && r.status !== 201) { error.textContent = errorMessage(r.body); return; }
        save(r.body.data);
        if (opts.onDone) opts.onDone(getUser());
      });
    });

    container.append(heading, tabs, form);
    setMode(mode);
    var first = form.querySelector(mode === 'signup' ? '[name=name]' : '[name=email]');
    if (opts.focus !== false) first.focus();
  }

  /** Fills a top-bar slot with "name · Sign out" or a "Sign in" link. */
  function renderUserSlot(slot, onSignOut) {
    slot.innerHTML = '';
    var user = getUser();
    if (!user || !getToken()) return;
    var out = el('button', { type: 'button', class: 'link-btn small', text: 'Sign out' });
    out.addEventListener('click', function () { signOut(); if (onSignOut) onSignOut(); else location.reload(); });
    slot.append(el('span', { class: 'who', text: user.name }), out);
  }

  window.EventfulAuth = {
    getToken: getToken,
    getUser: getUser,
    signOut: signOut,
    api: api,
    errorMessage: errorMessage,
    busy: busy,
    el: el,
    renderAuthForm: renderAuthForm,
    renderUserSlot: renderUserSlot,
  };
})();
