/* GreenBook tracked bettors: shared maths and HTML for /bettors, /bettors/<id> and /admin.
   Pure functions only (no DOM, no network), so node tests can require it:
     browser: window.GBBettors (needs core.js and overlay.js loaded first)
     node:    require('./bettors-core.js')

   Units only, never money. `units` on a bet is UNITS RISKED.
     decimal odds        +201 -> 3.01, -120 -> 1.8333
     to-win bet          risk = toWin / (decimal - 1)      (to win 5u at +201 = risk 1.66u)
     risk bet            to win = units * (decimal - 1)    (risk 1u at +100 = to win 1u)
     P/L (units)         win = risk * (decimal - 1), loss = -risk, push / void = 0, pending left out
     ROI                 P/L / units risked, over settled (win, loss, push) picks that have units
   A pick with no units (and no toWin) is "No units": shown and flagged, counted as a pick and in
   W-L-P, but left out of units risked, P/L and ROI.
   Public pages show only TRACKED bettors (a profile, never Finn's own bets), golf only,
   confirmed rows only. With drafts, unconfirmed rows and seed picks are shown too, labelled
   "Unconfirmed", and still never counted. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./overlay.js'));
  else root.GBBettors = factory(root.GB, root.GBOverlay);
})(typeof self !== 'undefined' ? self : this, function (GB, OV) {
  'use strict';

  var SPORT = 'golf';
  var FINN = GB.norm(OV.DEFAULT_BETTOR);

  /* ---------- stake maths ---------- */

  function decimalFromAmerican(a) {
    var n = typeof a === 'number' ? a : GB.parseAmerican(a);
    if (n === null || n === undefined || !isFinite(n)) return null;
    return GB.americanToDecimal(n);
  }
  function riskFromToWin(toWin, american) {
    var d = decimalFromAmerican(american);
    return d && d > 1 && toWin > 0 ? toWin / (d - 1) : null;
  }
  function toWinFromRisk(risk, american) {
    var d = decimalFromAmerican(american);
    return d && d > 1 && risk > 0 ? risk * (d - 1) : null;
  }
  // { mode, risk, toWin, noUnits }: exact numbers (round only for display).
  function stakeOf(r) {
    var mode = r && r.stakeMode === 'to-win' ? 'to-win' : 'risk';
    var risk = null, toWin = null;
    if (mode === 'to-win' && typeof r.toWin === 'number' && r.toWin > 0) {
      toWin = r.toWin;
      risk = riskFromToWin(r.toWin, r.odds);
      if (risk === null && typeof r.units === 'number' && r.units > 0) risk = r.units;
    } else if (r && typeof r.units === 'number' && r.units > 0) {
      risk = r.units;
      toWin = toWinFromRisk(r.units, r.odds);
    }
    return { mode: mode, risk: risk, toWin: toWin, noUnits: !(risk > 0) && !(toWin > 0) };
  }
  function round2(n) { return GB.round(n, 2); }
  function fmtU(n) { return round2(n) + 'u'; }
  function fmtPL(n) { var v = round2(n); return (v > 0 ? '+' : '') + v + 'u'; }
  function fmtROI(r) { return r === null || r === undefined ? '–' : (r > 0 ? '+' : '') + (Math.round(r * 1000) / 10) + '%'; }
  // "to win 5u / risk 1.66u", "risk 1u / to win 2u", or "No units".
  function stakeLine(r) {
    var s = stakeOf(r);
    if (s.noUnits) return 'No units';
    if (s.mode === 'to-win') return 'to win ' + fmtU(s.toWin) + (s.risk ? ' / risk ' + fmtU(s.risk) : '');
    return 'risk ' + fmtU(s.risk) + (s.toWin ? ' / to win ' + fmtU(s.toWin) : '');
  }
  // P/L in units; null for pending or No units (left out of totals).
  function plUnits(r) {
    var s = stakeOf(r);
    if (s.noUnits || !s.risk) return null;
    if (r.result === 'win') { var d = decimalFromAmerican(r.odds); return d ? s.risk * (d - 1) : null; }
    if (r.result === 'loss') return -s.risk;
    if (r.result === 'push' || r.result === 'void') return 0;
    return null;
  }

  /* ---------- who and what is public ---------- */

  // Seed profiles, then the overlay's saved profiles on top.
  function profilesFrom(doc, seed) {
    var out = {};
    [seed && seed.bettors, doc && doc.bettors].forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      Object.keys(m).forEach(function (id) { if (id !== FINN && m[id] && typeof m[id] === 'object') out[id] = Object.assign({}, m[id], { id: id }); });
    });
    return out;
  }
  // A tracked bettor's golf pick (never Finn's own bets).
  function isTrackedRow(r, profiles) {
    if (!r || r.deleted) return false;
    var k = OV.bettorKey(r);
    return k !== FINN && OV.sportKey(r) === SPORT && Object.prototype.hasOwnProperty.call(profiles, k);
  }
  function isConfirmed(r) { return !r.needsConfirm && !r.seed; }

  // Seed picks as rows (Needs confirm, source "seed"), skipping any whose dedupe key is already in
  // the overlay (deleted rows included, so a dismissed seed stays away).
  function seedRows(seed, overlayBets) {
    var have = {};
    (overlayBets || []).forEach(function (b) { if (b && b.odds !== null && b.odds !== undefined) have[OV.dedupeKey(b)] = 1; });
    var out = [];
    ((seed && seed.picks) || []).forEach(function (p) {
      var odds = OV.normalizeOdds(p);
      var row = { id: p.id, bettor: p.bettor, sport: p.sport || SPORT, event: p.event, date: OV.isoDate(p.date), player: p.player,
        market: GB.normalizeMarket(p.market || 'Outright'), odds: odds,
        units: typeof p.units === 'number' ? p.units : null,
        toWin: typeof p.toWin === 'number' ? p.toWin : null,
        stakeMode: p.stakeMode || null, unitsAssumed: !!p.unitsAssumed, noUnits: !!p.noUnits,
        sourceType: p.sourceType || 'x', sourceUrl: p.sourceUrl || null, sourceLabel: p.sourceLabel || null,
        result: 'pending', needsConfirm: true, sources: ['seed'], seed: true, deleted: false, createdAt: null };
      row.week = OV.weekOf(row.date);
      if (have[OV.dedupeKey(row)]) return;
      var prof = (seed && seed.bettors) ? seed.bettors[p.bettor] : null;
      OV.applyAssumedStake(row, prof);
      out.push(row);
    });
    return out;
  }

  // Rows for the public pages. opts.drafts adds Needs-confirm rows and seeds (labelled Unconfirmed).
  function publicRows(doc, seed, opts) {
    opts = opts || {};
    var profiles = profilesFrom(doc, seed);
    var bets = (doc && Array.isArray(doc.bets)) ? doc.bets : [];
    var rows = bets.filter(function (r) { return isTrackedRow(r, profiles) && (opts.drafts || isConfirmed(r)); });
    if (opts.drafts) rows = rows.concat(seedRows(seed, bets).filter(function (r) { return isTrackedRow(r, profiles); }));
    return { rows: rows, profiles: profiles };
  }

  // Totals over CONFIRMED rows only (drafts never count).
  function summarize(rows) {
    var s = { picks: 0, noUnits: 0, pending: 0, wins: 0, losses: 0, pushes: 0, voids: 0, risked: 0, pl: 0, roi: null, unconfirmed: 0 };
    (rows || []).forEach(function (r) {
      if (!isConfirmed(r)) { s.unconfirmed++; return; }
      s.picks++;
      var st = stakeOf(r);
      if (st.noUnits) s.noUnits++;
      if (r.result === 'win') s.wins++;
      else if (r.result === 'loss') s.losses++;
      else if (r.result === 'push') s.pushes++;
      else if (r.result === 'void') s.voids++;
      else s.pending++;
      if (st.noUnits) return;
      if (r.result === 'win' || r.result === 'loss' || r.result === 'push') {
        s.risked += st.risk;
        s.pl += plUnits(r) || 0;
      }
    });
    if (s.risked > 0) s.roi = s.pl / s.risked;
    return s;
  }
  function record(s) { return s.wins + '-' + s.losses + '-' + s.pushes; }

  // One row per active tracked bettor, best ROI first (then P/L, then picks).
  function leaderboard(doc, seed) {
    var pr = publicRows(doc, seed, {});
    var out = Object.keys(pr.profiles).map(function (id) {
      var p = pr.profiles[id];
      if (p.active === false) return null;
      return { profile: p, stats: summarize(pr.rows.filter(function (r) { return OV.bettorKey(r) === id; })) };
    }).filter(Boolean);
    out.sort(function (a, b) {
      var ra = a.stats.roi, rb = b.stats.roi;
      if ((ra === null) !== (rb === null)) return ra === null ? 1 : -1;
      if (ra !== null && rb !== null && ra !== rb) return rb - ra;
      if (a.stats.pl !== b.stats.pl) return b.stats.pl - a.stats.pl;
      if (a.stats.picks !== b.stats.picks) return b.stats.picks - a.stats.picks;
      return String(a.profile.name || a.profile.id).localeCompare(String(b.profile.name || b.profile.id));
    });
    out.forEach(function (r, i) { r.rank = i + 1; });
    return out;
  }

  function sourceLink(r) {
    var url = /^https?:\/\//i.test(r.sourceUrl || '') ? r.sourceUrl : '';
    var type = r.sourceType || 'x';
    if (url) return { url: url, label: type === 'x' ? 'View post on X' : type === 'newsletter' ? 'View newsletter' : 'View source' };
    return { url: '', label: r.sourceLabel || (type === 'newsletter' ? 'Newsletter' : type === 'x' ? 'X post (no link)' : 'Source not linked') };
  }

  // Feed items for one bettor, newest first. filter: 'all' | 'pending' | 'settled'.
  function feed(rows, bettorId, filter) {
    var list = (rows || []).filter(function (r) { return OV.bettorKey(r) === bettorId; });
    if (filter === 'pending') list = list.filter(function (r) { return !r.result || r.result === 'pending'; });
    else if (filter === 'settled') list = list.filter(function (r) { return r.result && r.result !== 'pending'; });
    list.sort(function (a, b) {
      if ((a.date || '') !== (b.date || '')) return (b.date || '') < (a.date || '') ? -1 : 1;
      return (b.createdAt || '') < (a.createdAt || '') ? -1 : (b.createdAt || '') > (a.createdAt || '') ? 1 : 0;
    });
    return list.map(function (r) {
      var st = stakeOf(r), dec = decimalFromAmerican(r.odds), pl = plUnits(r);
      return { id: r.id, date: r.date || '', event: r.event || '', market: r.market || '', player: r.player || '',
        oddsAmerican: r.odds === null || r.odds === undefined ? '' : GB.formatAmerican(r.odds), oddsDecimal: dec ? dec.toFixed(2) : '',
        stake: stakeLine(r), noUnits: st.noUnits, assumed: !!r.unitsAssumed, assumedLabel: r.unitsAssumed ? ('assumed: ' + fmtU(st.toWin || 1) + ' to win') : '',
        result: r.result || 'pending', pl: pl === null ? '' : fmtPL(pl),
        unconfirmed: !isConfirmed(r), seed: !!r.seed, source: sourceLink(r) };
    });
  }

  /* ---------- HTML (strings; the page scripts insert them) ---------- */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var EXT = ' target="_blank" rel="noopener noreferrer"';
  function xUrl(p) {
    if (/^https:\/\/(www\.)?x\.com\//i.test(p.profileUrl || '')) return p.profileUrl;
    return p.handle ? 'https://x.com/' + encodeURIComponent(p.handle) : '';
  }
  function pageUrl(p) { return '/bettors/' + encodeURIComponent(p.id); }
  // Round avatar: hotlinked profile image, or an initials circle (also used if the image fails).
  function avatarHtml(p, size) {
    var ini = GB.initials(p.name || p.handle || p.id), hue = GB.nameHue(p.name || p.id);
    var cls = 'bt-av s' + (size || 40);
    if (/^https:\/\/pbs\.twimg\.com\//i.test(p.imageUrl || '')) {
      return '<img class="' + cls + '" src="' + esc(p.imageUrl) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-ini="' + esc(ini) +
        '" data-hue="' + hue + '">';
    }
    return '<span class="' + cls + ' ini h' + hue + '" aria-hidden="true">' + esc(ini) + '</span>';
  }
  function plClass(n) { return n > 0 ? 'pos' : n < 0 ? 'neg' : ''; }

  function leaderboardHtml(board) {
    if (!board.length) return '<p class="empty">No tracked bettors yet.</p>';
    var head = '<thead><tr><th class="n">#</th><th>Bettor</th><th class="n">Picks</th><th class="n">Units risked</th>' +
      '<th class="n">Units won</th><th class="n">ROI</th><th class="n">W-L-P</th></tr></thead>';
    var body = board.map(function (r) {
      var p = r.profile, s = r.stats;
      return '<tr><td class="n">' + r.rank + '</td>' +
        '<td><a class="bt-who" href="' + esc(pageUrl(p)) + '">' + avatarHtml(p, 36) + '<span><span class="bt-name">' + esc(p.name || p.id) + '</span>' +
        (p.handle ? ' <span class="bt-handle">@' + esc(p.handle) + '</span>' : '') +
        (s.noUnits ? '<span class="bt-note">' + s.noUnits + ' pick' + (s.noUnits === 1 ? '' : 's') + ' with no units (not in totals)</span>' : '') +
        '</span></a></td>' +
        '<td class="n">' + s.picks + '</td><td class="n">' + fmtU(s.risked) + '</td>' +
        '<td class="n ' + plClass(s.pl) + '">' + fmtPL(s.pl) + '</td><td class="n ' + plClass(s.roi || 0) + '">' + fmtROI(s.roi) + '</td>' +
        '<td class="n">' + record(s) + '</td></tr>';
    }).join('');
    return '<div class="sheet-wrap"><table class="sheet bt-board">' + head + '<tbody>' + body + '</tbody></table></div>';
  }

  function statsStripHtml(s) {
    var cell = function (label, val, cls) { return '<div><dt>' + label + '</dt><dd class="' + (cls || '') + '">' + val + '</dd></div>'; };
    return '<dl class="bt-stats">' + cell('Units', fmtPL(s.pl), plClass(s.pl)) + cell('ROI', fmtROI(s.roi), plClass(s.roi || 0)) +
      cell('W-L-P', record(s)) + cell('Picks', String(s.picks)) + cell('Risked', fmtU(s.risked)) +
      (s.noUnits ? cell('No units', String(s.noUnits)) : '') + '</dl>';
  }

  function assumedNote(p) {
    var amt = OV.assumedToWinOf(p);
    if (amt === null) return '';
    return '<p class="bt-unitnote">He doesn\'t post units; we assume ' + esc(fmtU(amt)) + ' to win per pick.</p>';
  }
  function profileHeaderHtml(p, s) {
    var x = xUrl(p);
    var link = function (inner, cls) { return x ? '<a class="' + cls + '" href="' + esc(x) + '"' + EXT + '>' + inner + '</a>' : '<span class="' + cls + '">' + inner + '</span>'; };
    return '<div class="bt-head">' + avatarHtml(p, 96) + '<div class="bt-id">' +
      '<h1 class="bt-display">' + link(esc(p.name || p.id), 'bt-name-link') + '</h1>' +
      (p.handle ? '<p class="bt-handle-line">' + link('@' + esc(p.handle), 'bt-handle') + '</p>' : '') +
      (p.unitNote ? '<p class="bt-unitnote">' + esc(p.unitNote) + '</p>' : assumedNote(p)) +
      '</div></div>' + statsStripHtml(s);
  }

  function cardHtml(it, p) {
    var src = it.source.url ? '<a class="bt-src" href="' + esc(it.source.url) + '"' + EXT + '>' + esc(it.source.label) + '</a>'
      : '<span class="bt-src none">' + esc(it.source.label) + '</span>';
    return '<li class="bt-card' + (it.unconfirmed ? ' unconfirmed' : '') + ' r-' + esc(it.result) + '">' +
      '<div class="bt-card-top"><span class="bt-ev">' + esc(it.event) + '</span><span class="bt-date">' + esc(it.date) + '</span></div>' +
      '<div class="bt-pick"><span class="bt-player">' + esc(it.player) + '</span><span class="bt-mkt">' + esc(it.market) + '</span></div>' +
      '<div class="bt-line"><span class="bt-odds">' + esc(it.oddsAmerican) + (it.oddsDecimal ? ' <small>(' + esc(it.oddsDecimal) + ')</small>' : '') + '</span>' +
      (it.noUnits ? '<span class="bt-nounits" title="No units stated: shown, but left out of units and ROI">No units</span>' : '<span class="bt-stake">' + esc(it.stake) + '</span>') +
      (it.assumed ? '<span class="bt-assumed" title="Units were not stated on the source; GreenBook assumed this amount">' + esc(it.assumedLabel) + '</span>' : '') +
      '<span class="bt-pill ' + esc(it.result) + '">' + esc(it.result) + '</span>' + (it.pl ? '<span class="bt-pl">' + esc(it.pl) + '</span>' : '') + '</div>' +
      '<div class="bt-card-foot"><span class="bt-credit">Pick by ' + esc(p.name || p.id) + (p.handle ? ' (@' + esc(p.handle) + ')' : '') + '</span>' +
      (it.unconfirmed ? '<span class="bt-unconf">Unconfirmed</span>' : '') + src + '</div></li>';
  }
  function feedHtml(items, p) {
    if (!items.length) return '<p class="empty">No picks here yet.</p>';
    return '<ul class="bt-feed">' + items.map(function (it) { return cardHtml(it, p); }).join('') + '</ul>';
  }

  return {
    decimalFromAmerican: decimalFromAmerican, riskFromToWin: riskFromToWin, toWinFromRisk: toWinFromRisk, stakeOf: stakeOf,
    stakeLine: stakeLine, plUnits: plUnits, fmtU: fmtU, fmtPL: fmtPL, fmtROI: fmtROI,
    profilesFrom: profilesFrom, isTrackedRow: isTrackedRow, isConfirmed: isConfirmed, seedRows: seedRows, publicRows: publicRows,
    summarize: summarize, record: record, leaderboard: leaderboard, feed: feed, sourceLink: sourceLink,
    esc: esc, avatarHtml: avatarHtml, leaderboardHtml: leaderboardHtml, profileHeaderHtml: profileHeaderHtml, assumedNote: assumedNote,
    statsStripHtml: statsStripHtml, cardHtml: cardHtml, feedHtml: feedHtml, xUrl: xUrl, pageUrl: pageUrl
  };
});
