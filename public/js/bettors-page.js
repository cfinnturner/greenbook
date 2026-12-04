/* GreenBook public bettor pages: /bettors (leaderboard) and /bettors/<id> (one bettor's picks).
   Reads the public overlay (GET /api/bets, no key). Units only; never Finn's own bets.
   Add ?drafts=1 to preview unconfirmed picks (labelled Unconfirmed, never counted).
   Running from a plain local server? Open bettor.html?id=pat-mayo instead of /bettors/pat-mayo. */
(function () {
  'use strict';
  var BT = window.GBBettors, SEED = window.GREENBOOK_BETTORS_SEED || { bettors: {}, picks: [] };
  var params = new URLSearchParams(location.search);
  var drafts = params.get('drafts') === '1';
  var page = document.body.getAttribute('data-page');
  var el = function (id) { return document.getElementById(id); };

  // A failed profile picture becomes an initials circle (CSP forbids inline onerror).
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !t.classList.contains('bt-av') || !t.dataset.ini) return;
    var s = document.createElement('span');
    s.className = t.className + ' ini h' + (t.dataset.hue || '0');
    s.setAttribute('aria-hidden', 'true');
    s.textContent = t.dataset.ini;
    t.replaceWith(s);
  }, true);

  function load() {
    if (!window.fetch || !/^https?:/.test(location.protocol)) return Promise.resolve({ bets: [], bettors: {} });
    return fetch('/api/bets', { headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return /json/i.test(r.headers.get('content-type') || '') && r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (d) { return d && Array.isArray(d.bets) ? d : { bets: [], bettors: {} }; });
  }

  function bettorId() {
    var q = params.get('id');
    if (q) return q.toLowerCase();
    var parts = location.pathname.split('/').filter(Boolean);
    var i = parts.indexOf('bettors');
    return i >= 0 && parts[i + 1] ? decodeURIComponent(parts[i + 1]).toLowerCase() : '';
  }

  function renderBoard(doc) {
    el('board').innerHTML = BT.leaderboardHtml(BT.leaderboard(doc, SEED));
    if (drafts) {
      el('drafts-note').hidden = false;
      Array.prototype.forEach.call(document.querySelectorAll('a.bt-who'), function (a) { a.href = a.getAttribute('href') + '?drafts=1'; });
    }
  }

  function renderBettor(doc) {
    var id = bettorId();
    var pr = BT.publicRows(doc, SEED, { drafts: drafts });
    var p = id && Object.prototype.hasOwnProperty.call(pr.profiles, id) ? pr.profiles[id] : null;
    if (!p || p.active === false) {
      el('profile').innerHTML = '<h1 class="bt-title">Bettor not found</h1><p class="muted">There is no tracked bettor here. <a href="/bettors">See all tracked bettors</a>.</p>';
      return;
    }
    document.title = (p.name || p.id) + ' · GreenBook';
    var rows = pr.rows.filter(function (r) { return window.GBOverlay.bettorKey(r) === id; });
    var stats = BT.summarize(rows);
    el('profile').innerHTML = BT.profileHeaderHtml(p, stats);
    if (drafts) {
      el('drafts-note').hidden = false;
      el('drafts-note').textContent = 'Preview mode: ' + stats.unconfirmed + ' unconfirmed pick' + (stats.unconfirmed === 1 ? '' : 's') +
        ' shown, labelled Unconfirmed. They are not in the totals above.';
      el('back-board').href = '/bettors?drafts=1';
    }
    el('filters').hidden = false;
    var filter = 'all';
    var draw = function () { el('feed').innerHTML = BT.feedHtml(BT.feed(rows, id, filter), p); };
    el('filters').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-filter]');
      if (!b) return;
      filter = b.getAttribute('data-filter');
      Array.prototype.forEach.call(el('filters').querySelectorAll('button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      draw();
    });
    draw();
  }

  load().then(function (doc) { if (page === 'board') renderBoard(doc); else renderBettor(doc); });
})();
