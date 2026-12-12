/* ============================================================================
   auth-guard.js  v1.0
   Africa Village Microfinance CBS: sign-in for every page.

   Include as the FIRST script in each CBS page:   <script src="auth-guard.js"></script>
   (add_auth_guard.py does this for all pages.)

   What it does
     1. No valid session  -> sends the browser to the sign-in page (login-cbs.html), then back.
     2. Valid session     -> every request to the Supabase REST API is sent with the signed-in user's token
                             instead of the public key, so the database knows who is acting.
     3. Looks up the staff record for the login (my_staff). The staff ID is stored for the screens
        that show or send it; the DATABASE takes the identity from the token, not from this value.
     4. Refreshes the session before it expires, signs out after IDLE_MINUTES without activity,
        and shows "who is signed in" with a Sign out button.

   Roll-out switch: set REQUIRE_LOGIN to false to install the file everywhere first without redirecting
   anyone (pages keep working as before until you set it back to true).
   ============================================================================ */
(function () {
  'use strict';
  if (window.AVMF_AUTH) return;

  /* ── Settings ─────────────────────────────────────────── */
  var SUPABASE_URL  = 'https://oxzthrubidohuwwhxsrk.supabase.co';
  var ANON_KEY      = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';        // the public (anon) key: it is meant to be public
  var REQUIRE_LOGIN = true;
  var LOGIN_PAGE    = 'login-cbs.html';
  var IDLE_MINUTES  = 30;

  var SESSION_KEY = 'avmf_session', STAFF_KEY = 'avmf_staff_id', STAFF_INFO_KEY = 'avmf_staff_info', ACTIVITY_KEY = 'avmf_last_activity';
  var IS_TOP = (function () { try { return window.self === window.top; } catch (e) { return false; } })();
  var origFetch = window.fetch ? window.fetch.bind(window) : null;

  /* ── Storage helpers ──────────────────────────────────── */
  function readJSON(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }
  function nowSec() { return Math.floor(Date.now() / 1000); }
  function readSession() { var s = readJSON(SESSION_KEY); return s && s.access_token && s.refresh_token ? s : null; }
  function writeSession(s) { writeJSON(SESSION_KEY, s); }
  function fromTokenResponse(d) {
    return { access_token: d.access_token, refresh_token: d.refresh_token,
             expires_at: d.expires_at || (nowSec() + (d.expires_in || 3600)), user: d.user ? { id: d.user.id, email: d.user.email } : null };
  }

  /* ── Navigation ───────────────────────────────────────── */
  function goToLogin(reason) {
    var topWin = window; try { topWin = window.top; } catch (e) { /* cross-origin parent: use this window */ }
    var next = '';
    try { next = topWin.location.pathname.split('/').pop() + topWin.location.search; } catch (e) { next = ''; }
    var url = LOGIN_PAGE + '?' + (next && next !== LOGIN_PAGE ? 'next=' + encodeURIComponent(next) : '') + (reason ? '&reason=' + encodeURIComponent(reason) : '');
    try { document.documentElement.style.visibility = 'hidden'; } catch (e) { /* ignore */ }
    try { topWin.location.replace(url); } catch (e) { window.location.replace(url); }
  }

  /* ── Session refresh (one at a time, across frames and tabs) ── */
  var refreshing = null;
  // usedToken: the token the server just rejected (forces a real refresh); omit it when the token is simply about to expire
  function doRefresh(usedToken) {
    var s = readSession();
    if (!s) return Promise.reject(new Error('no session'));
    if (usedToken ? s.access_token !== usedToken : s.expires_at - nowSec() > 60) return Promise.resolve(s);   // another frame or tab already refreshed it
    return origFetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) { if (!r.ok) throw new Error('refresh failed'); return r.json(); })
      .then(function (d) { var ns = fromTokenResponse(d); if (!ns.user) ns.user = s.user; writeSession(ns); return ns; });
  }
  function refreshSession(usedToken) {
    if (refreshing) return refreshing;
    var run = (navigator.locks && navigator.locks.request) ? navigator.locks.request('avmf_refresh', function () { return doRefresh(usedToken); }) : doRefresh(usedToken);
    refreshing = Promise.resolve(run).then(function (v) { refreshing = null; return v; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  function ensureToken() {
    var s = readSession();
    if (!s) return Promise.resolve(null);
    if (s.expires_at - nowSec() > 60) return Promise.resolve(s.access_token);
    return refreshSession().then(function (ns) { return ns.access_token; });
  }

  /* ── Send the user's token with every REST request ─────── */
  function withAuth(input, init, token) {
    var h = new Headers((init && init.headers) || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined));
    h.set('Authorization', 'Bearer ' + token);
    if (!h.has('apikey')) h.set('apikey', ANON_KEY);
    var ni = {}; for (var k in (init || {})) ni[k] = init[k];
    ni.headers = h;
    return [input, ni];
  }
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (url.indexOf(SUPABASE_URL + '/rest/v1/') !== 0) return origFetch(input, init);
      return ensureToken().then(function (token) {
        if (!token) { if (REQUIRE_LOGIN) goToLogin('expired'); return origFetch(input, init); }
        var a = withAuth(input, init, token);
        return origFetch(a[0], a[1]).then(function (res) {
          if (res.status !== 401) return res;
          return refreshSession(token).then(function (ns) { var b = withAuth(input, init, ns.access_token); return origFetch(b[0], b[1]); })
                                 .catch(function () { if (REQUIRE_LOGIN) goToLogin('expired'); return res; });
        });
      }, function () { if (REQUIRE_LOGIN) goToLogin('expired'); return origFetch(input, init); });
    };
  }

  /* ── Sign out ─────────────────────────────────────────── */
  function signOut(reason) {
    var s = readSession();
    try { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(STAFF_KEY); localStorage.removeItem(STAFF_INFO_KEY); } catch (e) { /* ignore */ }
    if (s && origFetch) {
      try { origFetch(SUPABASE_URL + '/auth/v1/logout', { method: 'POST', keepalive: true, headers: { apikey: ANON_KEY, Authorization: 'Bearer ' + s.access_token } }).catch(function () {}); } catch (e) { /* ignore */ }
    }
    goToLogin(reason || 'signed_out');
  }

  /* ── Who is signed in ─────────────────────────────────── */
  var api = { staff: null, signOut: signOut, requireLogin: REQUIRE_LOGIN,
              session: function () { return readSession(); }, isSignedIn: function () { return !!readSession(); } };
  window.AVMF_AUTH = api;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function renderChip(info) {
    if (!IS_TOP || !document.body) { if (IS_TOP) document.addEventListener('DOMContentLoaded', function () { renderChip(info); }); return; }
    var el = document.getElementById('avmfAuthChip');
    if (!el) {
      el = document.createElement('div'); el.id = 'avmfAuthChip';
      el.style.cssText = 'position:fixed;right:10px;bottom:8px;z-index:2147483000;background:#1b5199;color:#fff;font:12px/1.4 Segoe UI,Arial,sans-serif;padding:5px 10px;border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.3);opacity:.92;';
      document.body.appendChild(el);
    }
    el.innerHTML = '\u{1F464} ' + esc(info.full_name || info.staff_code) + ' (' + esc(info.staff_code) + (info.role ? ', ' + esc(info.role) : '') + ') &nbsp;\u00B7&nbsp; <a href="#" id="avmfSignOut" style="color:#ffd;text-decoration:underline;">Sign out</a>';
    var a = document.getElementById('avmfSignOut'); if (a) a.onclick = function (e) { e.preventDefault(); signOut('signed_out'); };
  }
  function applyStaff(info) {
    if (!info || !info.staff_code) { signOut('not_linked'); return; }
    try { localStorage.setItem(STAFF_KEY, info.staff_code); } catch (e) { /* ignore */ }
    api.staff = info; renderChip(info);
    try { window.dispatchEvent(new CustomEvent('avmf:staff', { detail: info })); } catch (e) { /* old browser */ }
  }
  function loadStaff() {
    var s = readSession(); if (!s || !origFetch) return;
    var c = readJSON(STAFF_INFO_KEY);
    if (c && c.info && c.user_id === (s.user && s.user.id) && Date.now() - c.at < 5 * 60000) { applyStaff(c.info); return; }
    window.fetch(SUPABASE_URL + '/rest/v1/rpc/my_staff', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON_KEY }, body: '{}' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (info) {
        if (!info) return;                                        // network or server trouble: do not sign anyone out for that
        writeJSON(STAFF_INFO_KEY, { info: info, at: Date.now(), user_id: s.user && s.user.id });
        applyStaff(info);
      }).catch(function () { /* offline: keep working with the cached staff */ });
  }

  /* ── Idle timeout (shared across frames and tabs) ─────── */
  var lastBeat = 0;
  function beat() { var t = Date.now(); if (t - lastBeat > 15000) { lastBeat = t; try { localStorage.setItem(ACTIVITY_KEY, String(t)); } catch (e) { /* ignore */ } } }
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach(function (ev) { window.addEventListener(ev, beat, { passive: true }); });
  function idleCheck() {
    if (!readSession()) return;
    var last = Number(localStorage.getItem(ACTIVITY_KEY) || Date.now()), idle = Date.now() - last, limit = IDLE_MINUTES * 60000;
    if (idle >= limit) { signOut('idle'); return; }
    var chip = document.getElementById('avmfAuthChip');
    if (chip) chip.style.background = (limit - idle < 60000) ? '#b3261e' : '#1b5199';
  }
  window.addEventListener('storage', function (e) { if (e.key === SESSION_KEY && !e.newValue && REQUIRE_LOGIN) goToLogin('signed_out'); });

  /* ── Start ────────────────────────────────────────────── */
  if (!readSession()) {
    if (REQUIRE_LOGIN) { goToLogin(); }
    return;                                                       // legacy mode (REQUIRE_LOGIN false): leave the page alone
  }
  beat(); lastBeat = 0; beat();
  setInterval(idleCheck, 20000);
  ensureToken().then(loadStaff, function () { if (REQUIRE_LOGIN) goToLogin('expired'); });
})();
