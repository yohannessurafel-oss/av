/* cbs-shell.js — shared application shell: one navigation menu on every screen.
   The menu is built from modules-registry.js, so a new module only needs adding there. */
(function () {
  'use strict';
  var GROUPS = [['client','Clients'],['credit','Lending'],['risk','Risk & Collateral'],['teller','Teller & Cash'],
                ['financials','Accounting'],['reports','Reports'],['admin','Administration'],['dev','System Tools']];
  var HOME = 'indexll.html';

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  // Text-only buttons: drop the decorative emoji some screens put in front of the label.
  function plainButtons() {
    document.querySelectorAll('.action-btn, .action-btn-inline, .gl-tab').forEach(function (b) {
      b.childNodes.forEach(function (n) {
        if (n.nodeType === 3) n.nodeValue = n.nodeValue.replace(/^(\s*)(?:[\u2190-\u2BFF]|[\uD83C-\uD83E][\uDC00-\uDFFF])\uFE0F?\s*/, '$1');
      });
    });
  }

  function build() {
    plainButtons();
    var workspace = document.querySelector('.workspace');
    if (!workspace) {
      // Older screens have no workspace: wrap whatever follows the title bar in one.
      var win = document.querySelector('.window-container'), top = win && win.querySelector('.title-bar');
      if (!top) return;
      workspace = el('div', { class: 'workspace' });
      var main = el('div', { class: 'main-content' });
      while (top.nextSibling) main.appendChild(top.nextSibling);
      workspace.appendChild(main);
      win.appendChild(workspace);
    }
    var side = workspace.querySelector('.sidebar');
    if (!side) { side = el('div', { class: 'sidebar' }); workspace.insertBefore(side, workspace.firstChild); }

    var page = decodeURIComponent(location.pathname.split('/').pop()) || HOME;
    if (/^nbe-/.test(page)) page = MODULES.some(function (m) { return m.path === page; }) ? page : 'nbe-reports.html';

    var nav = el('nav', { class: 'cbs-nav', 'aria-label': 'Modules' });
    function link(path, code, name) {
      var a = el('a', { href: path });
      if (path === page) a.setAttribute('aria-current', 'page');
      a.appendChild(el('span', { class: 'code' }, code));
      a.appendChild(el('span', {}, name));
      nav.appendChild(a);
    }
    link(HOME, '', 'Dashboard');
    GROUPS.forEach(function (g) {
      var list = MODULES.filter(function (m) { return m.cat === g[0] && m.status !== 'stub'; });
      if (!list.length) return;
      nav.appendChild(el('h4', {}, g[1]));
      list.forEach(function (m) { link(m.path, m.num, m.name); });
    });
    side.textContent = '';
    side.appendChild(nav);
    var current = nav.querySelector('[aria-current]');
    if (current) nav.scrollTop = Math.max(0, current.offsetTop - nav.offsetTop - nav.clientHeight / 2);

    var bar = document.querySelector('.title-bar');
    if (bar) {
      var btn = el('button', { type: 'button', class: 'cbs-menu-btn', 'aria-label': 'Open menu' }, '☰');
      btn.addEventListener('click', function () { side.classList.toggle('open'); });
      bar.insertBefore(btn, bar.firstChild);
    }

    // Show the real signed-in staff member; never a hard-coded role.
    var user = document.querySelector('.title-user');
    if (user) {
      var info = null;
      try { info = JSON.parse(localStorage.getItem('avmf_staff_info')); } catch (e) { /* storage blocked */ }
      info = info && info.info;
      var name = info && (info.full_name || info.name || info.staff_code);
      user.textContent = name || '';
    }
  }

  if (typeof MODULES !== 'undefined') build();
  else {
    var s = document.createElement('script');
    s.src = 'modules-registry.js';
    s.onload = build;
    document.head.appendChild(s);
  }
})();
