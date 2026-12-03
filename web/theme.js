/* ==========================================================
   Process Activity Logger - shared script (landing + dashboard)
   - applies the saved theme (dark by default) before the page paints
   - fills <div id="pal-controls"></div> with the theme button and the menu
   - exposes window.PAL with small helpers for the dashboard
   ========================================================== */
(function () {
  'use strict';

  var KEY = 'pal-theme';
  var root = document.documentElement;

  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function write(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* ignore */ } }

  function applyTheme(t) {
    root.setAttribute('data-theme', t);
    try { window.dispatchEvent(new CustomEvent('pal-theme', { detail: t })); } catch (e) { /* ignore */ }
  }

  // set the theme immediately so there is no flash of the wrong colours
  root.setAttribute('data-theme', read() === 'light' ? 'light' : 'dark');

  // process state letters from /proc written as full words
  var STATES = {
    R: 'Running', S: 'Sleeping', D: 'Disk wait', I: 'Idle', T: 'Stopped',
    t: 'Debug stop', Z: 'Zombie', X: 'Dead', x: 'Dead', K: 'Wake kill',
    W: 'Waking', P: 'Parked'
  };
  var STATE_TONES = {
    R: 'ok', S: 'idle', D: 'info', I: 'idle', T: 'rose', t: 'rose',
    Z: 'crit', X: 'crit', x: 'crit', K: 'rose', W: 'info', P: 'idle'
  };
  var STATE_HELP = {
    R: 'Using the CPU right now, or waiting in line for its turn.',
    S: 'Waiting for something (a timer, a key press, data). Most processes are here most of the time.',
    D: 'Waiting for the disk or the network and cannot be interrupted.',
    I: 'A kernel worker with nothing to do right now.',
    T: 'Paused, for example with Ctrl+Z.',
    Z: 'Finished, but its parent has not collected the result yet.',
    X: 'Gone. The kernel is cleaning up.'
  };

  var PAGES = [
    { id: 'home', label: 'Home', desc: 'Project overview', href: 'index.html' },
    { id: 'live', label: 'Live Processes', desc: 'What is running right now', href: 'dashboard.html#live' },
    { id: 'events', label: 'Event Log', desc: 'Every start and stop, with times', href: 'dashboard.html#events' },
    { id: 'notifications', label: 'Notifications', desc: 'Important warnings only', href: 'dashboard.html#notifications' },
    { id: 'system', label: 'Kernel & System', desc: 'Background and kernel work', href: 'dashboard.html#system' },
    { id: 'performance', label: 'Performance', desc: 'CPU, memory and pressure', href: 'dashboard.html#performance' }
  ];

  var ICON_SUN = '<svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var ICON_MOON = '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>';
  var ICON_HOME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>';
  var ICON_MENU = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

  function currentPageId() {
    var file = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (file !== 'dashboard.html') return 'home';
    var h = (location.hash || '').replace('#', '');
    return h || 'live';
  }

  function buildControls(el) {
    var items = PAGES.map(function (p) {
      return '<a href="' + p.href + '" data-page="' + p.id + '"><b>' + p.label + '</b><small>' + p.desc + '</small></a>';
    }).join('');
    el.innerHTML =
      '<button class="icon-btn" id="palTheme" type="button" aria-label="Switch between dark and light theme" title="Switch theme">' + ICON_SUN + ICON_MOON + '</button>' +
      '<div class="pal-menu-wrap">' +
      '<button class="icon-btn" id="palMenuBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="palMenu" aria-label="Open menu" title="Menu">' + ICON_MENU + '</button>' +
      '<nav class="pal-menu" id="palMenu" aria-label="Dashboards">' + items + '</nav>' +
      '</div>';

    var btn = el.querySelector('#palMenuBtn');
    var menu = el.querySelector('#palMenu');

    function markCurrent() {
      var id = currentPageId();
      Array.prototype.forEach.call(menu.querySelectorAll('a'), function (a) {
        a.classList.toggle('current', a.getAttribute('data-page') === id);
      });
    }
    function open(v) {
      menu.classList.toggle('open', v);
      btn.setAttribute('aria-expanded', v ? 'true' : 'false');
      if (v) markCurrent();
    }

    el.querySelector('#palTheme').addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      write(next);
      applyTheme(next);
    });
    btn.addEventListener('click', function (e) { e.stopPropagation(); open(!menu.classList.contains('open')); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) open(false); });
    document.addEventListener('click', function (e) { if (!el.contains(e.target)) open(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') open(false); });
    window.addEventListener('hashchange', markCurrent);
    markCurrent();
  }

  var ROUTES = ['live', 'events', 'notifications', 'system', 'performance'];

  function routeNow() {
    var h = (location.hash || '').replace('#', '').toLowerCase();
    return ROUTES.indexOf(h) >= 0 ? h : 'live';
  }

  window.PAL = {
    pages: PAGES,
    // dashboard routing: use PAL.route.on(function (id) { showSection(id); })
    route: {
      ids: ROUTES,
      current: routeNow,
      go: function (id) { if (ROUTES.indexOf(id) >= 0) location.hash = id; },
      on: function (cb) {
        window.addEventListener('hashchange', function () { cb(routeNow()); });
        cb(routeNow());
      }
    },
    page: function (id) {
      for (var i = 0; i < PAGES.length; i++) if (PAGES[i].id === id) return PAGES[i];
      return PAGES[1];
    },
    getTheme: function () { return root.getAttribute('data-theme'); },
    setTheme: function (t) { write(t); applyTheme(t); },
    stateWord: function (code) { return STATES[code] || (code ? String(code) : 'Unknown'); },
    stateTone: function (code) { return STATE_TONES[code] || 'idle'; },
    stateHelp: function (code) { return STATE_HELP[code] || ''; },
    cssVar: function (name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  };

  function init() {
    var el = document.getElementById('pal-controls');
    if (el) buildControls(el);
    var home = document.getElementById('pal-home');
    if (home) {
      home.className = 'icon-btn home-btn';
      home.setAttribute('href', 'index.html');
      home.setAttribute('aria-label', 'Home');
      home.setAttribute('title', 'Home');
      home.innerHTML = ICON_HOME;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
