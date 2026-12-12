/* login-cbs.js  v1.0: sign-in page for the AVMF CBS (works with auth-guard.js) */
(function () {
  'use strict';
  var SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
  var ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';
  var DEFAULT_PAGE = 'indexll.html';
  var SESSION_KEY = 'avmf_session', STAFF_KEY = 'avmf_staff_id', STAFF_INFO_KEY = 'avmf_staff_info', ACTIVITY_KEY = 'avmf_last_activity';
  var MIN_PASSWORD = 10;

  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);

  function nowSec() { return Math.floor(Date.now() / 1000); }
  function setMsg(text, kind) { var m = $('msg'); m.textContent = text || ''; m.className = 'msg' + (text ? ' ' + (kind || 'err') : ''); }
  function show(which) { ['signInForm', 'forgotForm', 'resetForm'].forEach(function (f) { $(f).classList.toggle('hide', f !== which); }); }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = on ? 'Please wait…' : label; }

  // Only ever go to another page of this site, never to an address from the URL
  function nextPage() {
    var n = params.get('next') || '';
    return /^[A-Za-z0-9_\-]+\.html(\?[A-Za-z0-9_=&%.\-]*)?$/.test(n) && n.indexOf('login') !== 0 ? n : DEFAULT_PAGE;
  }

  var REASONS = {
    idle: ['You were signed out after a period of inactivity. Please sign in again.', 'info'],
    expired: ['Your session has ended. Please sign in again.', 'info'],
    signed_out: ['You have been signed out.', 'info'],
    not_linked: ['Your login is not linked to an active staff record. Ask the administrator to link or reactivate it.', 'err']
  };
  var reason = params.get('reason');
  if (reason && REASONS[reason]) setMsg(REASONS[reason][0], REASONS[reason][1]);

  function api(path, opts, token) {
    var h = { apikey: ANON_KEY, 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(SUPABASE_URL + path, Object.assign({ headers: h }, opts));
  }
  function clearLocal() { [SESSION_KEY, STAFF_KEY, STAFF_INFO_KEY].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }); }

  // Already signed in with a session that is still valid? Go straight on.
  try {
    var existing = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (existing && existing.access_token && existing.expires_at - nowSec() > 60 && !reason) { location.replace(nextPage()); return; }
  } catch (e) { /* ignore */ }

  /* ── Password recovery link (#access_token=...&type=recovery) ── */
  var hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  var recoveryToken = hash.get('type') === 'recovery' ? hash.get('access_token') : null;
  if (recoveryToken) {
    history.replaceState(null, '', location.pathname + location.search);   // do not leave the token in the address bar
    show('resetForm'); setMsg('Set a new password to finish.', 'info');
  }

  /* ── Sign in ──────────────────────────────────────────── */
  $('signInForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('btnSignIn'); setMsg('');
    busy(btn, true, 'Sign in');
    api('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value }) })
      .then(function (r) {
        if (r.status === 429) throw new Error('Too many attempts. Wait a few minutes and try again.');
        if (!r.ok) throw new Error('Incorrect email or password.');
        return r.json();
      })
      .then(function (d) {
        var session = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || (nowSec() + (d.expires_in || 3600)),
                        user: d.user ? { id: d.user.id, email: d.user.email } : null };
        // Is this login linked to an active staff member?
        return api('/rest/v1/rpc/my_staff', { method: 'POST', body: '{}' }, session.access_token)
          .then(function (r) { if (!r.ok) throw new Error('Signed in, but the staff record could not be checked. Try again.'); return r.json(); })
          .then(function (info) {
            if (!info || !info.staff_code) {
              api('/auth/v1/logout', { method: 'POST' }, session.access_token).catch(function () {});
              throw new Error(REASONS.not_linked[0]);
            }
            localStorage.setItem(SESSION_KEY, JSON.stringify(session));
            localStorage.setItem(STAFF_KEY, info.staff_code);
            localStorage.setItem(STAFF_INFO_KEY, JSON.stringify({ info: info, at: Date.now(), user_id: session.user && session.user.id }));
            localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
            location.replace(nextPage());
          });
      })
      .catch(function (err) { clearLocal(); $('password').value = ''; setMsg(err.message || 'Sign-in failed.'); })
      .then(function () { setTimeout(function () { busy(btn, false, 'Sign in'); }, 1200); });   // brief pause slows down guessing
  });

  /* ── Forgot password ──────────────────────────────────── */
  $('linkForgot').addEventListener('click', function (e) { e.preventDefault(); setMsg(''); $('forgotEmail').value = $('email').value; show('forgotForm'); });
  $('linkBack1').addEventListener('click', function (e) { e.preventDefault(); setMsg(''); show('signInForm'); });
  $('forgotForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('btnForgot'); busy(btn, true, 'Send reset link');
    var redirect = encodeURIComponent(location.origin + location.pathname);
    api('/auth/v1/recover?redirect_to=' + redirect, { method: 'POST', body: JSON.stringify({ email: $('forgotEmail').value.trim() }) })
      .then(function () { setMsg('If that email belongs to a staff login, a reset link has been sent. Check your inbox.', 'ok'); })
      .catch(function () { setMsg('Could not send the email. Check your connection and try again.'); })
      .then(function () { setTimeout(function () { busy(btn, false, 'Send reset link'); }, 1500); });
  });

  /* ── Set a new password ───────────────────────────────── */
  $('resetForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var p1 = $('newPassword').value, p2 = $('newPassword2').value;
    if (p1.length < MIN_PASSWORD) { setMsg('The password must be at least ' + MIN_PASSWORD + ' characters.'); return; }
    if (p1 !== p2) { setMsg('The two passwords do not match.'); return; }
    var btn = $('btnReset'); busy(btn, true, 'Save new password');
    api('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password: p1 }) }, recoveryToken)
      .then(function (r) { if (!r.ok) throw new Error('The reset link has expired. Request a new one.'); })
      .then(function () { $('newPassword').value = ''; $('newPassword2').value = ''; show('signInForm'); setMsg('Password changed. Sign in with the new password.', 'ok'); })
      .catch(function (err) { setMsg(err.message); })
      .then(function () { busy(btn, false, 'Save new password'); });
  });
})();
