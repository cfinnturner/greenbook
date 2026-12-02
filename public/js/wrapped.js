/* GreenBook Wrapped 2026. Real ledger only (sheet + book bets; no X-card estimates). */
(function () {
  var YEAR = '2026';
  var bundle = Array.isArray(window.GREENBOOK_BUNDLED) ? window.GREENBOOK_BUNDLED : [];
  var backfill = Array.isArray(window.GREENBOOK_BACKFILL) ? window.GREENBOOK_BACKFILL : [];
  var real = [].concat(
    window.GREENBOOK_BET99 || [],
    window.GREENBOOK_BETONLINE || [],
    window.GREENBOOK_SPORTS_INTERACTION || []
  );
  var merged = GB.mergeShipped([], bundle, backfill, { includeEstimates: false, real: real }).picks;
  GB.attachResults(merged, window.GREENBOOK_RESULTS);
  var picks = merged.filter(function (p) { return String(p.date || '').slice(0, 4) === YEAR; });

  function settled(p) { return p.result === 'win' || p.result === 'loss' || p.result === 'push'; }
  function profit(p) { return typeof p.pl === 'number' ? p.pl : GB.pickProfit(p); }
  function fmt(n, signed) {
    var x = Math.abs(n);
    var s = (x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
    return (signed ? (n > 0 ? '+' : n < 0 ? '−' : '') : '') + s;
  }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function shot(name) {
    var ids = GB.playerIds(name, window.GREENBOOK_PLAYERS);
    var url = ids.length ? GB.headshotUrl(ids[0], 72) : '';
    if (url) {
      return '<img src="' + esc(url) + '" alt="" width="36" height="36" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ini="' + esc(GB.initials(name)) + '">';
    }
    return '<span class="ini">' + esc(GB.initials(name)) + '</span>';
  }

  var s = GB.summarize(picks);
  var roi = s.staked ? (s.profit / s.staked) * 100 : 0;
  var rec = s.wins + '–' + s.losses + (s.pushes ? '–' + s.pushes : '');

  var byPlayer = {};
  picks.forEach(function (p) {
    if (GB.isAnonymousPick(p) || GB.isTruncatedPick(p)) return;
    var parts = GB.pickParts(p.pick);
    if (p.marketLabel === '2-leg parlay') return;
    parts.forEach(function (name) {
      var k = GB.normName(name); if (!k) return;
      var g = byPlayer[k] || (byPlayer[k] = { name: name, n: 0, staked: 0, profit: 0, wins: 0, losses: 0 });
      g.n++;
      if (settled(p)) {
        g.staked += p.units || 0;
        g.profit += profit(p) / Math.max(parts.length, 1);
        if (p.result === 'win') g.wins++;
        if (p.result === 'loss') g.losses++;
      }
    });
  });
  var players = Object.keys(byPlayer).map(function (k) { return byPlayer[k]; });
  var mostBet = players.slice().sort(function (a, b) { return b.n - a.n || b.staked - a.staked; }).slice(0, 5);
  var biggestLosers = players.filter(function (p) { return p.profit < 0; })
    .sort(function (a, b) { return a.profit - b.profit; }).slice(0, 5);

  var wins = picks.filter(function (p) { return p.result === 'win'; })
    .slice().sort(function (a, b) { return profit(b) - profit(a); });
  var longOdds = wins.filter(function (p) { return p.odds; }).slice()
    .sort(function (a, b) { return Math.abs(b.odds) - Math.abs(a.odds); })[0];
  var topWins = wins.slice(0, 3);

  var evs = GB.events(picks, window.GREENBOOK_TOURS).filter(function (e) { return e.summary.settled; });
  var bestEv = evs.slice().sort(function (a, b) { return b.summary.profit - a.summary.profit; })[0];
  var worstEv = evs.slice().sort(function (a, b) { return a.summary.profit - b.summary.profit; })[0];

  var books = {};
  picks.forEach(function (p) {
    var b = p.book || (p.source === 'bet99' ? 'BET99' : p.source === 'betonline' ? 'BetOnline' : p.source === 'sports-interaction' ? 'Sports Interaction' : p.source === 'x-estimate' ? '' : 'Sheet');
    if (p.source === 'x-estimate') return;
    if (!b) b = 'Unlisted';
    var g = books[b] || (books[b] = { name: b, n: 0, staked: 0, profit: 0 });
    g.n++;
    if (settled(p)) { g.staked += p.units || 0; g.profit += profit(p); }
  });
  var favBook = Object.keys(books).map(function (k) { return books[k]; })
    .sort(function (a, b) { return b.n - a.n || b.staked - a.staked; })[0];

  var pending = picks.filter(function (p) { return p.result === 'pending'; }).length;
  var eventsN = evs.length;
  var uniqueGolfers = players.length;
  var freeBets = picks.filter(function (p) { return p.freeBet; }).length;
  var winRate = s.settled ? Math.round((s.wins / s.settled) * 100) : 0;

  function row(left, right, name) {
    return '<div class="row"><div class="who">' + (name ? shot(name) : '') + esc(left) + '</div><div class="num">' + right + '</div></div>';
  }

  var slides = [
    { kicker: 'GreenBook · 2026', html: '<h1>Your year in golf picks.</h1><p class="sub">A Wrapped-style recap of the real bets in the book. Estimates stay off this stage.</p>' },
    { kicker: 'Volume', html: '<div class="big">' + s.count + '</div><p class="sub">picks in 2026, across ' + eventsN + ' events. Record ' + rec + (pending ? ', with ' + pending + ' still pending.' : '.') + '</p>' },
    { kicker: 'The ledger', html: '<div class="big' + (s.profit >= 0 ? ' pos' : ' neg') + '">' + fmt(s.profit, true) + 'u</div><p class="sub">' + fmt(s.staked) + 'u staked. ROI ' + (roi >= 0 ? '+' : '−') + Math.abs(roi).toFixed(1) + '%.</p>' },
    { kicker: 'Most-bet golfers', html: '<p class="sub">Who you kept coming back to.</p><div class="list">' + mostBet.map(function (p) {
      return row(p.name + ' · ' + p.n + ' bets', fmt(p.profit, true) + 'u', p.name);
    }).join('') + '</div>' },
    { kicker: 'Biggest wins', html: '<p class="sub">The results that paid.</p><div class="list">' + (topWins.length ? topWins.map(function (p) {
      var label = (GB.isAnonymousPick(p) ? 'BET99 bet' : p.pick) + ' · ' + p.tournament + (p.finish ? ' · ' + p.finish : '');
      return row(label, fmt(profit(p), true) + 'u', GB.isAnonymousPick(p) ? '' : p.pick);
    }).join('') : '<p class="sub">No wins in the real 2026 ledger.</p>') + '</div>' },
    { kicker: 'Toughest names', html: '<p class="sub">Most units lost on one player.</p><div class="list">' + (biggestLosers.length ? biggestLosers.map(function (p) {
      return row(p.name + ' · ' + p.losses + ' losses', fmt(p.profit, true) + 'u', p.name);
    }).join('') : '<p class="sub">No losing player totals to show.</p>') + '</div>' },
    { kicker: 'Events', html: '<p class="sub">Best week and the one that hurt.</p><div class="list">' +
      (bestEv ? row('Best · ' + bestEv.tournament, fmt(bestEv.summary.profit, true) + 'u') : '') +
      (worstEv ? row('Worst · ' + worstEv.tournament, fmt(worstEv.summary.profit, true) + 'u') : '') + '</div>' },
    { kicker: 'Favourite book', html: favBook
      ? '<div class="big">' + esc(favBook.name) + '</div><p class="sub">' + favBook.n + ' bets, ' + fmt(favBook.staked) + 'u staked, ' + fmt(favBook.profit, true) + 'u.</p>'
      : '<p class="sub">No book listed.</p>' },
    { kicker: 'Longest-odds win', html: longOdds
      ? '<div class="big pos">' + esc(GB.formatOdds(longOdds.odds, 'american')) + '</div><p class="sub">' + esc(GB.isAnonymousPick(longOdds) ? 'A BET99 bet' : longOdds.pick) + ' at ' + esc(longOdds.tournament) + ', ' + fmt(profit(longOdds), true) + 'u.</p>'
      : '<p class="sub">No priced wins to crown.</p>' },
    { kicker: 'One more thing', html: '<div class="big">' + uniqueGolfers + '</div><p class="sub">different golfers. You won ' + winRate + '% of settled bets' + (freeBets ? ', and used ' + freeBets + ' free bet' + (freeBets === 1 ? '' : 's') : '') + '. See you in 2027.</p>' }
  ];

  var deck = document.getElementById('deck');
  var dots = document.getElementById('dots');
  deck.innerHTML = slides.map(function (s, i) {
    return '<section class="slide" id="s' + i + '" data-i="' + i + '"><p class="kicker">' + esc(s.kicker) + '</p>' + s.html + '</section>';
  }).join('');
  dots.innerHTML = slides.map(function (_, i) {
    return '<button type="button" data-i="' + i + '" aria-label="Slide ' + (i + 1) + '"></button>';
  }).join('');

  function current() {
    var mid = deck.scrollTop + deck.clientHeight / 2;
    var nodes = deck.querySelectorAll('.slide');
    var best = 0, bestD = Infinity;
    nodes.forEach(function (n, i) {
      var d = Math.abs(n.offsetTop + n.offsetHeight / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }
  function paint() {
    var i = current();
    dots.querySelectorAll('button').forEach(function (b, j) {
      b.setAttribute('aria-current', j === i ? 'true' : 'false');
    });
  }
  deck.addEventListener('scroll', paint, { passive: true });
  dots.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var n = deck.querySelector('#s' + b.dataset.i);
    if (n) n.scrollIntoView({ behavior: 'smooth' });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== ' ' && e.key !== 'PageDown' && e.key !== 'PageUp') return;
    e.preventDefault();
    var i = current() + ((e.key === 'ArrowUp' || e.key === 'PageUp') ? -1 : 1);
    i = Math.max(0, Math.min(slides.length - 1, i));
    var n = deck.querySelector('#s' + i);
    if (n) n.scrollIntoView({ behavior: 'smooth' });
  });
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !t.dataset.ini) return;
    var s = document.createElement('span');
    s.className = 'ini';
    s.setAttribute('aria-hidden', 'true');
    s.textContent = t.dataset.ini;
    t.replaceWith(s);
  }, true);
  paint();
})();

