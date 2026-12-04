/* GreenBook UI. Data is saved in this browser (localStorage). The only server call is the site's own
   /api/bets overlay (bot-recorded bets): read on load and when the tab comes back; written only
   when a write key is saved on the Data tab. No accounts. Offline / no function = localStorage only. */
(function () {
  'use strict';
  var GB = window.GB;
  var STORE = 'greenbook.v1';
  var BUNDLE = window.GREENBOOK_BUNDLED || [];
  var BMETA = window.GREENBOOK_BUNDLED_META || {};
  var BACKFILL = Array.isArray(window.GREENBOOK_BACKFILL) ? window.GREENBOOK_BACKFILL : []; // file may be deleted
  var XMETA = window.GREENBOOK_BACKFILL_META || {};
  var BET99 = Array.isArray(window.GREENBOOK_BET99) ? window.GREENBOOK_BET99 : [];
  var B99META = window.GREENBOOK_BET99_META || {};
  var BETONLINE = Array.isArray(window.GREENBOOK_BETONLINE) ? window.GREENBOOK_BETONLINE : [];
  var BOLMETA = window.GREENBOOK_BETONLINE_META || {};
  var SPORTS_INTERACTION = Array.isArray(window.GREENBOOK_SPORTS_INTERACTION) ? window.GREENBOOK_SPORTS_INTERACTION : [];
  var SIMETA = window.GREENBOOK_SPORTS_INTERACTION_META || {};
  var RULES = window.GREENBOOK_TOURS || null;
  var PLAYERS = window.GREENBOOK_PLAYERS || null;
  var THIS_WEEK = window.GREENBOOK_THIS_WEEK || null;
  var NO_SHOT = { '61193': 1, '61431': 1, '33689': 1, '60073': 1 }; // PGA ids known to have no headshot
  var EST_TITLE = 'Estimated from an X betting card: stake assumed, result from the final leaderboard';
  var B99_TITLE = 'Real BET99 stake, payout and result. Player name was not in the transaction export.';
  var BOL_TITLE = 'Real BetOnline stake, odds and result, transcribed from bet history.';
  var SI_TITLE = 'Real Sports Interaction stake, odds and result, transcribed from bet history.';
  var TOUR_TABS = ['All'].concat(GB.TOURS.filter(function (t) { return t !== 'LIV'; })); // LIV data stays; the tab is hidden
  var SHIPPED = (BMETA.generated || '') + ':' + BUNDLE.length + '|' + (XMETA.generated || '') + ':' + BACKFILL.length
    + '|b99:' + (B99META.generated || '') + ':' + BET99.length
    + '|bol:' + (BOLMETA.generated || '') + ':' + BETONLINE.length
    + '|si:' + (SIMETA.generated || '') + ':' + SPORTS_INTERACTION.length;

  var state = load();
  save();
  var ui = { filter: 'all', search: '', limit: 100, editing: null, openEvent: null, weekKey: null, sort: {} };

  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

  function allReal() {
    var a = [];
    [BET99, BETONLINE, SPORTS_INTERACTION].forEach(function (list) {
      if (Array.isArray(list) && list.length) a = a.concat(list);
    });
    return a;
  }
  function mergeOpts(includeEst) {
    return { corrections: BMETA.corrections, includeEstimates: includeEst, real: allReal() };
  }
  function withResults(picks) {
    var res = (typeof window !== 'undefined' && window.GREENBOOK_RESULTS) || null;
    if (res) GB.attachResults(picks, res);
    return picks;
  }
  function shipped(includeEst) {
    return withResults(GB.mergeShipped([], BUNDLE, BACKFILL, mergeOpts(includeEst)).picks);
  }

  // Saved state with picks wins (your edits and imports). New shipped data (bundle ids not seen
  // before, odds corrections, X-card estimates) is merged in once per shipped version.
  // Missing, corrupt or empty storage starts from the bundle (+ estimates).
  function load() {
    var settings = null;
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (d && typeof d === 'object') {
        if (d.settings && typeof d.settings === 'object') settings = d.settings;
        if (Array.isArray(d.picks) && d.picks.length) {
          d.settings = fillSettings(settings || {});
          if (d.settings.shipped !== SHIPPED) {
            d.picks = withResults(GB.mergeShipped(d.picks, BUNDLE, BACKFILL, mergeOpts(d.settings.includeEstimates)).picks);
            d.settings.shipped = SHIPPED;
          }
          return d;
        }
      }
    } catch (e) { /* corrupt or blocked storage: fall back to the bundle */ }
    settings = fillSettings(settings || {});
    settings.shipped = SHIPPED;
    return { picks: shipped(settings.includeEstimates), settings: settings };
  }
  function fillSettings(s) {
    if (!s.oddsView) s.oddsView = 'american';
    if (TOUR_TABS.indexOf(s.tour) < 0) s.tour = 'All';
    if (typeof s.includeEstimates !== 'boolean') s.includeEstimates = true;
    if (!s.statsSeason) s.statsSeason = 'All';
    return s;
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch (e) { alert('Could not save in this browser (storage full or blocked). Export a CSV backup.'); }
  }
  var view = function () { return state.settings.oddsView || 'american'; };

  /* ---------- scoping: estimates toggle + tour switch ---------- */
  function tourOfPick(p) { return GB.pickTour(p, RULES); }
  // GreenBook shows and totals Finn's golf bets only. Picks without bettor / sport (all the
  // baked history) count as Finn / golf. Other bettors and sports may sit in the overlay later.
  function inScope(p) {
    var b = String(p.bettor || 'Finn').trim().toLowerCase(), s = String(p.sport || 'golf').trim().toLowerCase();
    return b === 'finn' && s === 'golf';
  }
  function basePicks() {
    var inc = state.settings.includeEstimates;
    return state.picks.filter(function (p) { return (inc || p.source !== 'x-estimate') && inScope(p); });
  }
  function scoped() {
    var t = state.settings.tour;
    var b = basePicks();
    return t === 'All' ? b : b.filter(function (p) { return tourOfPick(p) === t; });
  }
  function scopedEvents() { return GB.events(scoped(), RULES); }

  /* ---------- formatting ---------- */
  function units(n, signed) {
    var v = GB.round(n, 2), s = Math.abs(v).toFixed(2) + 'u';
    if (!signed) return (v < 0 ? '−' : '') + s;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + s;
  }
  function pct(n, signed) {
    if (n === null || n === undefined) return 'n/a';
    var v = n * 100;
    return (signed && v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  }
  function clvText(s) {
    if (!s.clvCount) return 'n/a';
    var pts = s.clvPoints * 100;
    return (pts > 0 ? '+' : pts < 0 ? '−' : '') + Math.abs(pts).toFixed(2) + ' pts (' + pct(s.clvRelative, true) + ')';
  }
  function cls(n) { return n > 0.0000001 ? 'pos' : n < -0.0000001 ? 'neg' : ''; }
  function niceDate(d) {
    if (!d) return '';
    if (/^\d{4}-01-01$/.test(d)) return d.slice(0, 4) + ' season'; // old-sheet imports only know the season
    var dt = new Date(d + 'T12:00:00');
    return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function shortDate(d) {
    var dt = new Date(d + 'T12:00:00');
    return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function record(s) { return s.wins + '–' + s.losses + '–' + s.pushes; }
  function sorted(picks) {
    return picks.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (a.order || 0) - (b.order || 0);
    });
  }
  function byOrder(picks) { return picks.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }); }
  function estPill(n) {
    return '<span class="est" title="' + esc(EST_TITLE) + '">est.' + (n && n > 1 ? ' ' + n : '') + '</span>';
  }
  function b99Pill() { return '<span class="b99" title="' + esc(B99_TITLE) + '">BET99</span>'; }
  function bolPill() { return '<span class="bol" title="' + esc(BOL_TITLE) + '">BetOnline</span>'; }
  function siPill() { return '<span class="si" title="' + esc(SI_TITLE) + '">SI</span>'; }
  function inferredPill() { return '<span class="inferred" title="Player name inferred from a matching X-card pick (not on the BET99 export)">inferred</span>'; }
  function ncPill(p) {
    var from = (p.sources || []).filter(function (s) { return s !== 'app'; }).join(', ') || 'a bot';
    return '<span class="nc" title="' + esc('Recorded by ' + from + '. Check it, then Confirm, Edit or Delete.') + '">Needs confirm</span>';
  }
  function noStakePill() { return '<span class="nostake" title="No stake yet: left out of unit and P/L totals until you add units">no stake</span>'; }
  // Missing pick data (GB.pickGaps is the one rule): "Missing player", "Missing odds" or both.
  function gapPill(p) {
    var g = GB.pickGaps(p);
    if (!g.length) return '';
    var what = g.length === 2 ? 'the player name and the odds' : g[0] === 'player' ? 'the player name' : 'the odds';
    return ' <span class="gap" title="' + esc('This bet has no ' + what + ' recorded. Tap it, then Edit to fill ' + (g.length === 2 ? 'them' : 'it') + ' in.') + '">' + esc(GB.gapText(g)) + '</span>';
  }
  // noGap: the caller shows gapPill on its own line (pick cards, whose event line is cut off when long).
  function sourcePills(p, noGap) {
    if (!p) return '';
    var extra = (p.needsConfirm ? ' ' + ncPill(p) : '') + (GB.hasNoStake(p) ? ' ' + noStakePill() : '');
    return basePills(p) + (noGap ? '' : gapPill(p)) + extra;
  }
  function basePills(p) {
    if (p.source === 'bet99') return ' ' + b99Pill() + (p.inferred || p.resolvedHow ? ' ' + inferredPill() : '');
    if (p.source === 'betonline') return ' ' + bolPill();
    if (p.source === 'sports-interaction') return ' ' + siPill() + (p.freeBet ? ' <span class="est" title="Free bet: stake did not cost cash">free</span>' : '');
    if (p.source === 'x-estimate') return ' ' + estPill();
    return '';
  }
  function oddsText(p) {
    return GB.formatOdds(p.odds, view()) || '–';
  }
  // Odds as HTML: implied odds (BET99 winners: payout / stake) get a small "implied" label.
  function oddsHtml(p) {
    return esc(oddsText(p)) + (GB.oddsAreImplied(p) ? ' <span class="implied" title="Not the listed price: worked out from payout ÷ stake">implied</span>' : '');
  }
  // A row with no player whose market is the "Other" catch-all shows "Unknown", not a fake market choice.
  // The stored value is unchanged. long = show marketLabel when there is one (event tables).
  function marketText(p, long) {
    if (!p) return '';
    if (p.market === 'Other' && GB.pickGaps(p).indexOf('player') >= 0) return 'Unknown';
    return long && p.marketLabel ? p.marketLabel : p.market || '';
  }
  function pickName(p) { return p.pick || 'No player yet'; }
  function tourTag(t) { return '<span class="ttag t-' + esc(GB.normName(t).replace(/ /g, '-')) + '">' + esc(t) + '</span>'; }
  function finishText(p) {
    if (p.finish !== undefined && p.finish !== null && p.finish !== '') return String(p.finish);
    return p.result === 'win' ? 'W' : '–';
  }
  function sgText(p) { return GB.formatSgLine(p) || ''; }
  function finishBits(p) {
    var f = (p.finish !== undefined && p.finish !== null && p.finish !== '') ? String(p.finish) : '';
    var sg = p.sg !== undefined && p.sg !== null ? GB.formatSg(p.sg) : '';
    if (sg) sg = 'SG ' + sg;
    return [f, sg].filter(Boolean).join(' · ');
  }

  /* ---------- headshots ---------- */
  var SILHOUETTE = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="15" r="7.5"/><path d="M5 40c1.5-9 7.5-13.5 15-13.5S33.5 31 35 40z"/></svg>';
  function idsFor(p) { return GB.playerIds(p.pick, PLAYERS).filter(function (id) { return !NO_SHOT[id]; }); }
  function iniTile(name, extra) {
    return '<span class="ini h' + GB.nameHue(name, 6) + ' ' + (extra || '') + '" aria-hidden="true">' + esc(GB.initials(name)) + '</span>';
  }
  function img(id, px, name, klass) {
    return '<img class="' + klass + '" src="' + esc(GB.headshotUrl(id, px * 2)) + '" width="' + px + '" height="' + px +
      '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ini="' + esc(GB.initials(name)) +
      '" data-hue="' + GB.nameHue(name, 6) + '">';
  }
  // Round avatar(s) for lists: up to 2 overlapping.
  function avatars(p, px) {
    var ids = idsFor(p), parts = GB.pickParts(p.pick);
    if (!ids.length) return '<span class="avs s' + px + '">' + '<span class="ini none av">' + esc(GB.initials(p.pick)) + '</span></span>';
    return '<span class="avs s' + px + '">' + ids.slice(0, 2).map(function (id, i) {
      return img(id, px, parts[i] || p.pick, 'av');
    }).join('') + '</span>';
  }
  // Square headshot for pick cards (second player as a small round badge).
  function shot(p) {
    var ids = idsFor(p), parts = GB.pickParts(p.pick);
    if (!ids.length) return '<div class="pc-shot none">' + SILHOUETTE + '<span class="pc-ini">' + esc(GB.initials(p.pick)) + '</span></div>';
    return '<div class="pc-shot">' + img(ids[0], 112, parts[0] || p.pick, 'sq') +
      (ids[1] ? img(ids[1], 40, parts[1] || p.pick, 'av badge') : '') + '</div>';
  }
  // A failed image becomes an initials tile (CSP forbids inline onerror, so listen on the document).
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !t.dataset.ini) return;
    var s = document.createElement('span');
    s.className = 'ini h' + t.dataset.hue + ' ' + (t.classList.contains('sq') ? 'sq' : 'av') + (t.classList.contains('badge') ? ' badge' : '');
    s.setAttribute('aria-hidden', 'true');
    s.textContent = t.dataset.ini;
    t.replaceWith(s);
  }, true);

  /* ---------- tour switch ---------- */
  function renderTours() {
    var evs = GB.events(basePicks(), RULES), counts = { All: evs.length };
    evs.forEach(function (e) { counts[e.tour] = (counts[e.tour] || 0) + 1; });
    $('#tour-switch').innerHTML = TOUR_TABS.map(function (t) {
      return '<button type="button" data-tour="' + esc(t) + '" aria-pressed="' + (state.settings.tour === t) + '">' +
        esc(t) + ' <span class="cnt">' + (counts[t] || 0) + '</span></button>';
    }).join('');
  }

  /* ---------- season strip ---------- */
  function seasonStrip(el, picks, label) {
    var s = GB.seasonSummary(picks);
    el.innerHTML =
      '<div class="ss-main"><span class="ss-label">' + esc(label) + '</span>' +
        '<span class="ss-big ' + cls(s.profit) + '">' + units(s.profit, true) + '</span></div>' +
      '<dl class="ss-stats">' +
        '<div><dt>ROI</dt><dd class="' + cls(s.roi || 0) + '">' + pct(s.roi, true) + '</dd></div>' +
        '<div><dt>Record</dt><dd>' + record(s) + '</dd></div>' +
        '<div><dt>Picks</dt><dd>' + s.count + '</dd></div>' +
        '<div><dt>Events</dt><dd>' + s.events + '</dd></div>' +
        '<div><dt>Win rate</dt><dd>' + pct(s.winRate) + '</dd></div>' +
        '<div class="wide"><dt>Best week</dt><dd>' + (s.best ? esc(s.best.tournament) + ' <span class="pos">' + units(s.best.profit, true) + '</span>' : '–') + '</dd></div>' +
      '</dl>';
  }

  /* ---------- week (home) ---------- */
  function homeInfo(evs) { return GB.currentEvent(evs, THIS_WEEK); }
  function weekEvent(evs) {
    if (ui.weekKey) { var e = evs.filter(function (x) { return x.key === ui.weekKey; })[0]; if (e) return e; }
    return homeInfo(evs).event;
  }
  // Confirm / Edit / Delete for bot-recorded rows that still need Finn's OK.
  function confirmActions(p, klass) {
    if (!p.needsConfirm) return '';
    var id = esc(p.id);
    return '<div class="' + klass + '">' +
      '<button type="button" class="btn btn-ink btn-sm" data-act="confirm" data-id="' + id + '">Confirm</button>' +
      '<button type="button" class="btn btn-sm" data-act="edit" data-id="' + id + '">Edit</button>' +
      '<button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="' + id + '">Delete</button></div>';
  }
  function pickCard(p) {
    var pl = GB.pickProfit(p), st = p.result === 'win' ? 'win' : p.result === 'loss' ? 'loss' : p.result === 'pending' ? 'pending' : 'other';
    return '<article class="pcard ' + st + (p.needsConfirm ? ' needs-confirm' : '') + '"><button type="button" data-id="' + esc(p.id) + '">' +
      shot(p) +
      '<div class="pc-main">' +
        '<div class="pc-bar"><span class="pc-name">' + esc(pickName(p)) + '</span><span class="pc-tag">' + esc(marketText(p)) + '</span></div>' +
        '<div class="pc-event">' + esc(p.tournament) + sourcePills(p, true) + '</div>' +
        (GB.hasPickGaps(p) ? '<div class="pc-gap">' + gapPill(p) + '</div>' : '') +
        '<dl class="pc-stats">' +
          '<div><dt>Odds</dt><dd>' + oddsHtml(p) + '</dd></div>' +
          '<div><dt>Stake</dt><dd>' + esc(GB.fmtUnits(p.units)) + '</dd></div>' +
          '<div><dt>Finish</dt><dd>' + esc(finishText(p)) + '</dd></div>' +
          (sgText(p) ? '<div><dt>SG</dt><dd>' + esc(sgText(p)) + '</dd></div>' : '') +
          '<div><dt>P/L</dt><dd class="' + cls(pl) + '">' + (p.result === 'pending' ? 'Open' : GB.hasNoStake(p) ? '–' : units(pl, true)) + '</dd></div>' +
        '</dl></div></button>' + confirmActions(p, 'pc-actions') + '</article>';
  }
  function renderWeek() {
    var evs = scopedEvents(), info = homeInfo(evs), e = weekEvent(evs);
    // banner: this week's event with no picks yet
    var tw = info.thisWeek, banner = $('#week-banner');
    var twTour = tw && (tw.tour || GB.tourOf(tw.name, RULES));
    if (tw && !info.thisWeekHasPicks && (state.settings.tour === 'All' || state.settings.tour === twTour)) {
      banner.hidden = false;
      banner.innerHTML = '<span>This week: <b>' + esc(tw.name) + '</b>' + (tw.start ? ' (' + esc(rangeText(tw.start, tw.end)) + ')' : '') +
        '. No picks yet.</span><button type="button" class="btn btn-ink btn-sm" id="btn-add-week">Add a pick</button>';
    } else banner.hidden = true;

    $('#week-empty').hidden = !!e;
    // event picker
    var q = GB.norm($('#ev-search').value);
    var opts = evs.filter(function (x) { return !q || GB.norm(x.tournament + ' ' + x.date.slice(0, 4)).indexOf(q) >= 0 || (e && x.key === e.key); });
    $('#ev-select').innerHTML = opts.slice(0, 400).map(function (x) {
      return '<option value="' + esc(x.key) + '"' + (e && x.key === e.key ? ' selected' : '') + '>' + esc(x.tournament) + ' · ' + esc(niceDate(x.date)) + '</option>';
    }).join('');
    var idx = e ? evs.indexOf(e) : -1;
    $('#ev-prev').disabled = idx < 0 || idx >= evs.length - 1;
    $('#ev-next').disabled = idx <= 0;
    if (!e) { $('#week-head').innerHTML = ''; $('#week-cards').innerHTML = ''; $('#week-season').innerHTML = ''; return; }

    var season = e.date.slice(0, 4);
    seasonStrip($('#week-season'), scoped().filter(function (p) { return (p.date || '').slice(0, 4) === season; }),
      season + ' season' + (state.settings.tour === 'All' ? '' : ' · ' + state.settings.tour));
    var s = e.summary;
    var isHome = e === info.event;
    $('#week-head').innerHTML =
      '<p class="kicker">' + (isHome ? (info.thisWeekHasPicks ? 'This week' : 'Most recent event') : 'Event') + '</p>' +
      '<h3 class="ev-big">' + esc(e.tournament) + '</h3>' +
      '<p class="ev-sub">' + tourTag(e.tour) + ' <span>' + esc(niceDate(e.date)) + '</span>' + (e.picks && e.picks.some(function (x) { return x.source === 'bet99'; }) ? ' ' + b99Pill() : '') + (e.picks && e.picks.some(function (x) { return x.source === 'betonline'; }) ? ' ' + bolPill() : '') + (e.picks && e.picks.some(function (x) { return x.source === 'sports-interaction'; }) ? ' ' + siPill() : '') + (e.estimates ? ' ' + estPill() : '') + '</p>' +
      '<p class="ev-line"><span class="ev-pl-big ' + cls(s.profit) + '">' + (s.settled ? units(s.profit, true) : 'Pending') + '</span>' +
      ' <span class="muted">' + e.picks.length + ' pick' + (e.picks.length === 1 ? '' : 's') + ' · ' + record(s) + ' · ' + units(s.staked) + ' staked' +
      (s.pending ? ' · ' + s.pending + ' pending' : '') + '</span></p>';
    $('#week-cards').innerHTML = byOrder(e.picks).map(pickCard).join('');
  }
  function rangeText(a, b) {
    if (!b) return shortDate(a);
    var A = new Date(a + 'T12:00:00'), B = new Date(b + 'T12:00:00');
    if (A.getMonth() === B.getMonth()) return shortDate(a) + '–' + B.getDate();
    return shortDate(a) + ' – ' + shortDate(b);
  }

  /* ---------- picks ---------- */
  function filteredPicks() {
    var q = GB.norm(ui.search);
    return sorted(scoped()).filter(function (p) {
      if (ui.filter === 'pending' && p.result !== 'pending') return false;
      if (ui.filter === 'settled' && p.result === 'pending') return false;
      if (ui.filter === 'confirm' && !p.needsConfirm) return false;
      if (ui.filter === 'gaps' && !GB.hasPickGaps(p)) return false;
      return !q || GB.norm(p.pick + ' ' + p.tournament + ' ' + p.market).indexOf(q) >= 0;
    });
  }
  function setFilter(f) {
    ui.filter = f; ui.limit = 100;
    $$('.chip').forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.filter === f)); });
    renderPicks();
  }
  // "N bets are missing player or odds." above the Picks list, only when N > 0.
  function renderGapBanner() {
    var el = $('#gap-banner');
    if (!el) return;
    var n = GB.countGaps(scoped()).any;
    el.hidden = !n || ui.filter === 'gaps';
    if (n) el.innerHTML = '<span>' + n + ' bet' + (n === 1 ? ' is' : 's are') + ' missing player or odds. Filter to see them.</span>' +
      '<button type="button" class="btn btn-sm" id="btn-show-gaps">Show them</button>';
  }
  function resultText(p) {
    if (p.result === 'pending') return '<span class="tag pending">Pending</span>';
    var pl = GB.pickProfit(p);
    return '<span class="tag ' + p.result + '">' + p.result + '</span> <span class="' + cls(pl) + '">' + (GB.hasNoStake(p) ? '–' : units(pl, true)) + '</span>';
  }
  function renderPicks() {
    var list = filteredPicks();
    var shown = list.slice(0, ui.limit);
    $('#pick-list').innerHTML = shown.map(function (p) {
      return '<li><button type="button" data-id="' + esc(p.id) + '">' + avatars(p, 36) +
        '<span class="p-name">' + esc(pickName(p)) + sourcePills(p) + '</span>' +
        '<span class="p-odds">' + oddsHtml(p) + ' · ' + esc(GB.fmtUnits(p.units)) + '</span>' +
        '<span class="p-meta">' + esc(marketText(p)) + ' · ' + esc(p.tournament) + ' · ' + esc(niceDate(p.date)) + (p.book ? ' · ' + esc(p.book) : '') + (finishBits(p) ? ' · ' + esc(finishBits(p)) : '') + '</span>' +
        '<span class="p-res">' + resultText(p) + '</span></button>' + confirmActions(p, 'row-acts') + '</li>';
    }).join('');
    $('#picks-empty').hidden = scoped().length > 0;
    $('#btn-more').hidden = list.length <= ui.limit;
    renderGapBanner();
  }

  /* ---------- events ---------- */
  function renderEvents() {
    var evs = scopedEvents();
    $('#events-empty').hidden = evs.length > 0;
    $('#event-list').innerHTML = evs.map(function (e) {
      var s = e.summary, open = ui.openEvent === e.key;
      var body = '';
      if (open) {
        body = '<div class="ev-body"><div class="sheet-wrap"><table class="sheet dense"><thead><tr><th>Pick</th><th>Market</th><th class="n">Odds</th><th class="n">Units</th><th>Finish</th><th>SG</th><th>Result</th><th class="n">P/L</th></tr></thead><tbody>' +
          byOrder(e.picks).map(function (p) {
            var pl = GB.pickProfit(p);
            var link = safeUrl(p.link);
            var name = link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">' + esc(pickName(p)) + '</a>' : esc(pickName(p));
            return '<tr><td class="who">' + avatars(p, 24) + name + sourcePills(p) +
        '</td><td>' + esc(marketText(p, true)) + '</td><td class="n">' + oddsHtml(p) + '</td><td class="n">' + esc(GB.fmtUnits(p.units)) +
              '</td><td>' + esc(p.finish || '–') + '</td><td>' + esc(p.sg !== undefined && p.sg !== null ? GB.formatSg(p.sg) : '–') +
              '</td><td><span class="tag ' + p.result + '">' + p.result + '</span></td><td class="n ' + cls(pl) + '">' + (p.result === 'pending' ? '–' : units(pl, true)) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<button type="button" class="btn btn-quiet btn-sm" data-week="' + esc(e.key) + '">Open as cards</button></div>';
      }
      return '<li><button type="button" class="ev-head" data-key="' + esc(e.key) + '" aria-expanded="' + open + '">' +
        '<span class="ev-name">' + esc(e.tournament) + '</span>' +
        '<span class="ev-pl ' + cls(s.profit) + '">' + (s.settled ? units(s.profit, true) : 'Pending') + '</span>' +
        '<span class="ev-meta">' + tourTag(e.tour) + ' ' + esc(niceDate(e.date)) + ' · ' + e.picks.length + ' pick' + (e.picks.length === 1 ? '' : 's') +
        ' · ' + s.wins + 'W ' + s.losses + 'L' + (s.pushes ? ' ' + s.pushes + 'P' : '') + (s.pending ? ' · ' + s.pending + ' pending' : '') +
        (e.estimates ? ' ' + estPill(e.estimates) : '') + '</span>' +
        '</button>' + body + '</li>';
    }).join('');
  }

  /* ---------- stats ---------- */
  var COLS = [
    { k: 'key', label: '', text: true },
    { k: 'count', label: 'Bets' },
    { k: 'record', label: 'W–L–P', text: true, sortBy: 'wins' },
    { k: 'staked', label: 'Staked' },
    { k: 'profit', label: 'Profit' },
    { k: 'roi', label: 'ROI' }
  ];
  function statTable(id, firstLabel, rows, defaultSort) {
    var st = ui.sort[id] || defaultSort || null;
    var data = rows.map(function (r) {
      var s = r.summary;
      return { key: r.key, count: s.count, wins: s.wins, record: record(s), staked: s.staked, profit: s.profit, roi: s.roi === null ? -Infinity : s.roi, s: s };
    });
    if (st) {
      data.sort(function (a, b) {
        var x = a[st.k], y = b[st.k];
        if (typeof x === 'string') return st.dir * x.localeCompare(y);
        return st.dir * (x - y);
      });
    }
    var head = '<thead><tr>' + COLS.map(function (c, i) {
      var k = c.sortBy || c.k, on = st && st.k === k;
      return '<th class="' + (c.text && i === 0 ? '' : 'n') + '" aria-sort="' + (on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none') + '">' +
        '<button type="button" data-table="' + id + '" data-k="' + k + '">' + esc(i === 0 ? firstLabel : c.label) + (on ? (st.dir > 0 ? ' ▲' : ' ▼') : '') + '</button></th>';
    }).join('') + '</tr></thead>';
    var body = data.length ? data.map(function (d) {
      var s = d.s;
      return '<tr><td>' + esc(d.key) + '</td><td class="n">' + s.count + '</td><td class="n">' + record(s) + '</td><td class="n">' + units(s.staked) +
        '</td><td class="n ' + cls(s.profit) + '">' + units(s.profit, true) + '</td><td class="n ' + cls(s.roi || 0) + '">' + pct(s.roi, true) + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="empty">Nothing yet.</td></tr>';
    $('#' + id).innerHTML = head + '<tbody>' + body + '</tbody>';
  }
  function seasons() {
    var ys = {};
    basePicks().forEach(function (p) { if (p.date) ys[p.date.slice(0, 4)] = 1; });
    return Object.keys(ys).sort().reverse();
  }
  function renderStats() {
    var sel = $('#stats-season'), ys = seasons(), cur = state.settings.statsSeason;
    if (cur !== 'All' && ys.indexOf(cur) < 0) cur = state.settings.statsSeason = 'All';
    sel.innerHTML = ['All'].concat(ys).map(function (y) { return '<option value="' + y + '"' + (y === cur ? ' selected' : '') + '>' + (y === 'All' ? 'All seasons' : y) + '</option>'; }).join('');
    var all = scoped();
    var picks = cur === 'All' ? all : all.filter(function (p) { return (p.date || '').slice(0, 4) === cur; });
    var tourLabel = state.settings.tour === 'All' ? 'all tours' : state.settings.tour;
    seasonStrip($('#stats-season-strip'), picks, (cur === 'All' ? 'All time' : cur + ' season') + ' · ' + tourLabel);
    var s = GB.summarize(picks);
    var rows = [
      ['Units staked', units(s.staked)],
      ['Profit', '<span class="' + cls(s.profit) + '">' + units(s.profit, true) + '</span>'],
      ['ROI', '<span class="' + cls(s.roi || 0) + '">' + pct(s.roi, true) + '</span>'],
      ['Record (W–L–P)', record(s)],
      ['Pending', String(s.pending)],
      ['CLV' + (s.clvCount ? ' · ' + s.clvCount + ' with close' : ''), clvText(s)]
    ];
    $('#sum-ledger').innerHTML = rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>'; }).join('');
    var nEst = picks.filter(function (p) { return p.source === 'x-estimate'; }).length;
    var n99 = picks.filter(function (p) { return p.source === 'bet99'; }).length;
    var nBol = picks.filter(function (p) { return p.source === 'betonline'; }).length;
    var nSi = picks.filter(function (p) { return p.source === 'sports-interaction'; }).length;
    var bits = [];
    if (n99) bits.push(n99 + ' ' + b99Pill() + ' real bets (CAD).');
    if (nBol) bits.push(nBol + ' ' + bolPill() + ' real bets (USD).');
    if (nSi) bits.push(nSi + ' ' + siPill() + ' real bets (CAD).');
    if (n99 || nBol || nSi) bits.push('1u = $100 from December 2026. Bets before then count at 1u = $20 in the book\'s currency (USD or CAD). No FX.');
    if (s.noStake) bits.push(s.noStake + ' bot-recorded bet' + (s.noStake === 1 ? ' has' : 's have') + ' no stake yet and ' + (s.noStake === 1 ? 'is' : 'are') + ' left out of units and P/L until you add units.');
    if (state.settings.includeEstimates) {
      bits.push(nEst
        ? nEst + ' unmatched ' + estPill() + ' picks remain from X betting cards. Turn them off under Data.'
        : 'No estimated picks in this view.');
    } else {
      bits.push('X-card estimates are switched off (Data tab). Real book bets stay.');
    }
    $('#stats-est-note').innerHTML = bits.join(' ');
    statTable('t-season', 'Season', GB.groupSummary(picks, function (p) { return (p.date || '????').slice(0, 4); }).sort(function (a, b) { return a.key < b.key ? 1 : -1; }));
    statTable('t-tour', 'Tour', GB.groupSummary(picks, tourOfPick, GB.TOURS));
    statTable('t-market', 'Market', GB.groupSummary(picks, function (p) { return p.market; }, GB.MARKETS));
    statTable('t-band', 'Odds', GB.groupSummary(picks, function (p) { return GB.oddsBand(p.odds); }, GB.ODDS_BANDS));
    var players = GB.playerTable(picks, 3);
    statTable('t-top', 'Player', players.filter(function (r) { return r.summary.profit > 0; }).sort(function (a, b) { return b.summary.profit - a.summary.profit; }).slice(0, 15));
    statTable('t-bottom', 'Player', players.filter(function (r) { return r.summary.profit < 0; }).sort(function (a, b) { return a.summary.profit - b.summary.profit; }).slice(0, 15));
    var nExact = picks.filter(function (x) { return x.resolvedHow === 'exact'; }).length;
    var nInf = picks.filter(function (x) { return x.resolvedHow === 'inferred'; }).length;
    var gapCount = GB.countGaps(picks);
    var nNoPlayer99 = picks.filter(function (x) { return x.source === 'bet99' && GB.pickGaps(x).indexOf('player') >= 0; }).length;
    var note = $('#stats-players-note');
    if (note) {
      var bits = [];
      if (nExact || nInf) bits.push((nExact + nInf) + ' BET99 bet' + ((nExact + nInf) === 1 ? ' was' : 's were') + ' given an inferred player name from an unambiguous X-card match (' + nExact + ' exact, ' + nInf + ' close).');
      if (gapCount.player) bits.push(gapCount.player + ' bet' + (gapCount.player === 1 ? ' is' : 's are') + ' missing a player' +
        (nNoPlayer99 ? ' (' + nNoPlayer99 + ' of them BET99)' : '') + ' and left out of this table so they do not show up as a fake player. ' +
        'Filter Picks by "Missing pick data" to fill them in.');
      note.hidden = !bits.length;
      note.textContent = bits.join(' ');
    }
  }

  /* ---------- weekly card ---------- */
  function cardEvents() { return scopedEvents().slice(0, 60); }
  function renderCardOptions() {
    var evs = cardEvents(), sel = $('#card-event'), cur = sel.value;
    var home = weekEvent(scopedEvents());
    if (home && !evs.some(function (e) { return e.key === home.key; })) evs.unshift(home);
    sel.innerHTML = evs.map(function (e) {
      return '<option value="' + esc(e.key) + '">' + esc(e.tournament) + ' · ' + esc(niceDate(e.date)) + '</option>';
    }).join('');
    if (cur && sel.dataset.user && evs.some(function (e) { return e.key === cur; })) sel.value = cur;
    else if (home) sel.value = home.key;
    var e = currentCardEvent();
    if (e && (!$('#card-title').dataset.touched || $('#card-title').dataset.for !== e.key)) {
      $('#card-title').value = e.tournament; $('#card-title').dataset.for = e.key; delete $('#card-title').dataset.touched;
    }
  }
  function currentCardEvent() {
    var key = $('#card-event').value, evs = scopedEvents();
    return evs.filter(function (e) { return e.key === key; })[0] || weekEvent(evs) || null;
  }
  function renderCard() {
    renderCardOptions();
    var e = currentCardEvent();
    var picks = e ? byOrder(e.picks) : [];
    var title = $('#card-title').value.trim() || (e ? e.tournament : 'This week');
    var total = picks.reduce(function (t, p) { return t + (Number(p.units) || 0); }, 0);
    GBCard.drawCard($('#card-canvas'), {
      title: title,
      subtitle: e ? niceDate(e.date) + '  ·  ' + e.tour + '  ·  ' + picks.length + ' pick' + (picks.length === 1 ? '' : 's') + '  ·  ' + GB.round(total, 2) + 'u total' : '',
      picks: picks.map(function (p) {
        return { pick: p.pick, market: p.market, oddsText: GB.formatOdds(p.odds, view()), unitsText: GB.fmtUnits(p.units),
          initials: GB.initials(p.pick), hue: GB.nameHue(GB.pickParts(p.pick)[0] || p.pick, 6) };
      })
    });
    $('#card-caption').value = e ? GB.caption(title, picks, view()) : '';
  }

  /* ---------- render ---------- */
  function current() { var v = $$('.view').filter(function (x) { return !x.hidden; })[0]; return v ? v.id.replace('view-', '') : 'week'; }
  function renderAll() {
    $$('.seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.odds === view())); });
    $('#opt-estimates').checked = state.settings.includeEstimates;
    $('#opt-estimates').disabled = !BACKFILL.length;
    if ($('#real-note')) {
      var parts = [];
      if (BET99.length) parts.push(BET99.length + ' ' + b99Pill() + ' golf bets (CAD).');
      if (BETONLINE.length) parts.push(BETONLINE.length + ' ' + bolPill() + ' golf bets (USD). 17 BetOnline rows already in the sheet were left out.');
      if (SPORTS_INTERACTION.length) parts.push(SPORTS_INTERACTION.length + ' ' + siPill() + ' golf bets (CAD, batches 1–2).');
      parts.push('The ledger is shown in units, not dollars. 1u = $100 from December 2026. Bets before then count at 1u = $20 in the book\'s currency (USD at BetOnline, CAD at BET99 and Sports Interaction). No FX.');
      parts.push('An X-card estimate is replaced only when a real row matches that pick; otherwise it is kept.');
      $('#real-note').innerHTML = parts.join(' ');
    }
    renderTours();
    renderWeek(); renderEvents(); renderPicks();
    if (current() === 'stats') renderStats();
    if (current() === 'card') renderCard();
    renderSync();
    var names = {};
    state.picks.forEach(function (p) { names[p.tournament] = 1; });
    $('#tournament-list').innerHTML = Object.keys(names).slice(-80).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }

  function show(name) {
    $$('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    $$('.tabbar button').forEach(function (b) {
      if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (name === 'card') renderCard();
    if (name === 'stats') renderStats();
    window.scrollTo(0, 0);
  }

  /* ---------- auto-record overlay sync (/api/bets) ----------
     Reads are public. Writes need the write key, which is kept only in this browser's
     localStorage (KEY_STORE) and sent only in the X-GreenBook-Key header to this site.
     Changes made with a key go into a small queue so they survive being offline. */
  var OV = window.GBOverlay || null;
  var KEY_STORE = 'greenbook.writeKey', SYNC_STORE = 'greenbook.sync';
  var sync = loadSync();
  var net = { fetching: false, flushing: null, lastFetch: 0, reachable: null, error: '' };

  function loadSync() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(SYNC_STORE) || 'null'); } catch (e) { d = null; }
    d = d && typeof d === 'object' ? d : {};
    if (!Array.isArray(d.queue)) d.queue = [];
    if (!d.localEdits || typeof d.localEdits !== 'object') d.localEdits = {};
    if (!d.localDeletes || typeof d.localDeletes !== 'object') d.localDeletes = {};
    return d;
  }
  function saveSync() { try { localStorage.setItem(SYNC_STORE, JSON.stringify(sync)); } catch (e) { /* storage full: sync state only */ } }
  function writeKey() { try { return localStorage.getItem(KEY_STORE) || ''; } catch (e) { return ''; } }
  function canSync() { return !!(OV && window.fetch && /^https?:$/.test(location.protocol)); }
  function nowIso() { return new Date().toISOString(); }
  function toBet(p) { return OV ? OV.pickToBet(p) : null; }
  function markEdited(id) { sync.localEdits[id] = nowIso(); delete sync.localDeletes[id]; saveSync(); }

  // One request to /api/bets. Resolves { status, data } or { notApi: true } (static server, 404 page...).
  function api(method, body) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 10000) : null;
    var headers = { Accept: 'application/json' };
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['X-GreenBook-Key'] = writeKey(); }
    return fetch('/api/bets', { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store', credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!/json/i.test(r.headers.get('content-type') || '')) return { status: r.status, notApi: true };
        return r.json().then(function (d) { return { status: r.status, data: d }; }, function () { return { status: r.status, notApi: true }; });
      })
      .then(function (res) { if (timer) clearTimeout(timer); return res; }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  // Merge overlay rows into the book. fromPush: rows the server just returned for our own change.
  function applyRows(rows, fromPush) {
    var res = OV.applyOverlay(state.picks, rows, fromPush ? {} : { localEdits: sync.localEdits, localDeletes: sync.localDeletes });
    state.picks = withResults(res.picks);
    // Rows that match a baked real-book bet are hidden (not counted twice). Tell the server once.
    if (!fromPush && writeKey()) {
      res.matched.forEach(function (m) {
        if (m.row.matchedImport && (m.row.book || !m.real.book)) return;
        if (sync.queue.some(function (op) { return op.match === m.row.id; })) return;
        queueOp({ source: 'app', bet: { id: m.row.id, bettor: 'Finn', sport: 'golf', matchedImport: true, book: m.row.book || m.real.book || null } }, m.row.id, m.row.id);
      });
    }
    return res;
  }

  function queueOp(body, id, matchId) {
    if (sync.queue.length >= 500) sync.queue.shift();
    sync.queue.push({ at: nowIso(), id: id, match: matchId || undefined, body: body });
    saveSync();
  }

  // Record an app change on the server (only when a write key is saved; otherwise local only, as before).
  function pushChange(body, id) {
    if (!canSync() || !writeKey() || !body) return;
    queueOp(body, id);
    flushQueue().then(function (changed) { if (changed) { save(); renderAll(); } });
  }

  // Send queued changes in order. Resolves true when the book changed.
  function flushQueue() {
    if (net.flushing) return net.flushing;
    if (!canSync() || !writeKey() || !sync.queue.length) return Promise.resolve(false);
    var changed = false;
    function next() {
      if (!sync.queue.length) return Promise.resolve();
      var op = sync.queue[0];
      return api('POST', op.body).then(function (r) {
        if (r.notApi) { net.reachable = false; return; }
        net.reachable = true;
        if (r.status === 200 && r.data && r.data.ok) {
          sync.queue.shift();
          if (sync.localEdits[op.id] && sync.localEdits[op.id] <= op.at) delete sync.localEdits[op.id];
          applyRows((r.data.bets || []).filter(Boolean), true); changed = true;
          net.error = ''; saveSync();
          return next();
        }
        if (r.status === 401) { net.error = 'Write key rejected. Paste the right key below.'; return; }
        if (r.status === 503) { net.error = 'Writes are turned off on the server (GREENBOOK_WRITE_KEY is not set in Netlify).'; return; }
        var stillMissing = r.status === 409 && r.data && r.data.error === 'still_missing'; // never accepted as sent
        if (!stillMissing && (r.status === 409 || r.status === 429 || r.status >= 500)) { net.error = 'Server busy; changes will be sent later.'; return; }
        // 400 / 404 / 413: this change can never be accepted. Drop it so the queue keeps moving.
        sync.queue.shift(); saveSync();
        net.error = 'One change was not accepted by the server: ' + ((r.data && (r.data.message || r.data.error)) || ('HTTP ' + r.status)) + '. It is still saved in this browser.';
        return next();
      }, function () { net.reachable = false; });
    }
    net.flushing = next().then(function () { net.flushing = null; renderSync(); return changed; });
    return net.flushing;
  }

  // Pull the overlay (after sending anything queued). Silent when offline or there is no function.
  function fetchOverlay(force) {
    if (!canSync() || net.fetching) return Promise.resolve();
    if (!force && Date.now() - net.lastFetch < 15000) return Promise.resolve();
    net.fetching = true; net.lastFetch = Date.now();
    return flushQueue().then(function () { return api('GET'); }).then(function (r) {
      if (r.notApi || r.status !== 200 || !r.data || !Array.isArray(r.data.bets)) { net.reachable = false; return; }
      net.reachable = true;
      var applied = applyRows(r.data.bets, false);
      sync.lastSync = nowIso();
      sync.rows = r.data.bets.filter(function (b) { return b && !b.deleted && OV.inDefaultScope(b); }).length;
      sync.otherRows = applied.otherScope;
      saveSync(); save(); renderAll();
      if (sync.queue.length) return flushQueue().then(function (changed) { if (changed) { save(); renderAll(); } });
    }).catch(function () { net.reachable = false; })
      .then(function () { net.fetching = false; renderSync(); });
  }

  function renderSync() {
    var el = $('#sync-status');
    if (!el) return;
    var key = writeKey(), bits = [];
    var nc = state.picks.filter(function (p) { return p.needsConfirm; }).length;
    $('#write-key').placeholder = key ? 'Key saved (hidden)' : 'Paste the write key';
    $('#btn-key-forget').disabled = !key;
    if (!canSync()) bits.push('Sync is off here (open the site over http or https to sync). Everything stays in this browser.');
    else if (net.reachable === false) bits.push('Overlay not reachable right now (offline, or no server function here). Using this browser only.');
    else if (sync.lastSync) bits.push('Overlay checked ' + new Date(sync.lastSync).toLocaleString() + ': ' + (sync.rows || 0) + ' golf bet' + (sync.rows === 1 ? '' : 's') + ' of yours' +
      (sync.otherRows ? ' (plus ' + sync.otherRows + ' for other bettors or sports, stored but not shown here)' : '') + '.');
    else bits.push('Checking the overlay…');
    if (nc) bits.push(nc + ' need' + (nc === 1 ? 's' : '') + ' confirm.');
    bits.push(key ? 'Write key saved: your adds, edits, confirms and deletes are sent to the overlay.' : 'No write key: read-only, your changes stay in this browser.');
    if (sync.queue.length) bits.push(sync.queue.length + ' change' + (sync.queue.length === 1 ? '' : 's') + ' waiting to send.');
    if (net.error) bits.push(net.error);
    el.textContent = bits.join(' ');
  }

  /* ---------- pick dialog ---------- */
  var form = $('#pick-form'), dlg = $('#pick-dialog');
  form.elements.market.innerHTML = GB.MARKETS.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');

  function openPick(p, preset) {
    ui.editing = p ? p.id : null;
    $('#dlg-title').textContent = p ? 'Edit pick' : 'Add pick';
    $('#btn-delete').hidden = !p;
    $('#btn-confirm').hidden = !(p && p.needsConfirm);
    $('#form-error').textContent = '';
    var f = form.elements, last = sorted(state.picks)[0];
    var now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    f.date.value = p ? (p.date || '') : (preset && preset.date) || today;
    f.tournament.value = p ? p.tournament : (preset && preset.tournament) || (last ? last.tournament : '');
    f.market.value = p ? p.market : 'Outright';
    // A placeholder like "BET99 bet" is not shown as if it were a name; leaving the box empty keeps it.
    f.pick.value = p && !GB.isMissingPlayer(p.pick) ? p.pick : '';
    f.pick.placeholder = p && GB.isMissingPlayer(p.pick) ? 'Not recorded yet: type the player' : '';
    f.odds.value = p ? GB.formatAmerican(p.odds) : '';
    f.units.value = p ? (p.units === null ? '' : p.units) : 1;
    f.book.value = p ? p.book : '';
    f.link.value = p ? p.link : '';
    f.result.value = p ? p.result : 'pending';
    f.closing.value = p ? GB.formatAmerican(p.closing) : '';
    f.notes.value = p ? p.notes : '';
    var note = $('#pl-note'), msg = [];
    if (p && typeof p.pl === 'number') {
      var src = p.source === 'bet99' ? 'the BET99 payout' : p.source === 'betonline' ? 'the BetOnline payout' : p.source === 'sports-interaction' ? 'the Sports Interaction payout' : p.source === 'x-estimate' ? 'the estimate' : 'your old sheet';
      msg.push('Profit comes from ' + src + ' (' + units(p.pl, true) + '). Changing the result here switches it to the odds maths.');
    }
    if (p && p.source === 'x-estimate') msg.push('This is an X-card estimate; saving an edit turns it into your own pick.');
    if (p && p.source === 'bet99') msg.push('This is a real BET99 bet. The BET99 export had no player or odds (a winner\'s odds are implied from the payout). Fill them in from your BET99 bet history. Saving an edit turns it into your own pick.');
    if (p && p.source === 'betonline') msg.push('This is a real BetOnline bet. Saving an edit turns it into your own pick.');
    if (p && p.source === 'sports-interaction') msg.push('This is a real Sports Interaction bet' + (p.freeBet ? ' (free bet: the stake did not cost cash)' : '') + '. Saving an edit turns it into your own pick.');
    if (p && p.needsConfirm) msg.push('Recorded by ' + ((p.sources || []).filter(function (s) { return s !== 'app'; }).join(' and ') || 'a bot') + '. Check it, then press Save & confirm.');
    if (p && GB.hasNoStake(p)) msg.push('No stake yet: this bet stays out of unit and P/L totals until you add units.');
    note.hidden = !msg.length; note.textContent = msg.join(' ');
    ui.editingPick = p || null;
    renderGapNote();
    dlg.showModal();
    setTimeout(function () { (p && !GB.hasPickGaps(p) ? f.result : f.pick).focus(); }, 0);
  }

  // What the dialog would save is still missing (same rule as the list pills: GB.pickGaps).
  function formGaps() {
    var f = form.elements, cur = ui.editingPick;
    var name = f.pick.value.trim() || (cur && GB.isMissingPlayer(cur.pick) ? cur.pick : '');
    var oddsTxt = f.odds.value.trim();
    var odds = oddsTxt ? GB.parseAmerican(oddsTxt) : null;
    return GB.pickGaps({ pick: name, odds: odds });
  }
  function renderGapNote() {
    var el = $('#gap-note'), g = formGaps();
    if (!el) return;
    el.hidden = !g.length;
    el.textContent = g.length ? 'Still missing: ' + (g.length === 2 ? 'the player and the odds' : g[0] === 'player' ? 'the player' : 'the odds') +
      '. You can save now; the bet stays flagged "' + GB.gapText(g) + '" until you fill ' + (g.length === 2 ? 'them' : 'it') + ' in.' +
      (g.indexOf('player') >= 0 && writeKey() ? ' It stays in this browser and is sent to the overlay once it has a player.' : '') : '';
  }
  form.elements.pick.addEventListener('input', renderGapNote);
  form.elements.odds.addEventListener('input', renderGapNote);

  // Longshots default to 0.5u when units were left at 1 and odds are +5000 or longer.
  form.elements.odds.addEventListener('change', function () {
    var o = GB.parseAmerican(form.elements.odds.value);
    if (!ui.editing && o !== null && o >= 5000 && form.elements.units.value === '1') form.elements.units.value = '0.5';
  });

  // Save the dialog. confirmIt = "Save & confirm" on a bot-recorded row.
  function savePick(confirmIt) {
    var f = form.elements, err = '';
    var odds = GB.parseAmerican(f.odds.value), closing = f.closing.value.trim() ? GB.parseAmerican(f.closing.value) : null;
    var u = parseFloat(f.units.value);
    var cur = ui.editing ? pickById(ui.editing) : null;
    // A bot row with no stake may be saved with Units left blank (it stays out of totals).
    var keepNoStake = !f.units.value.trim() && cur && cur.units === null && !confirmIt;
    // Player and odds may be left blank (Finn might not know yet): the row is saved and stays
    // flagged "Missing ..." until they are filled in. Confirming needs them.
    var gaps = formGaps();
    if (!f.tournament.value.trim()) err = 'Add the tournament.';
    else if (f.odds.value.trim() && odds === null) err = 'Odds taken must be American, like +2000 or -118 (or leave them blank for now).';
    else if (confirmIt && gaps.length) err = 'Add ' + (gaps.length === 2 ? 'the player and the odds' : gaps[0] === 'player' ? 'the player' : 'the odds') + ', then press Save & confirm.';
    else if (f.closing.value.trim() && closing === null) err = 'Closing odds must be American, like +1600 or -125.';
    else if (!keepNoStake && !(u > 0)) err = confirmIt && !f.units.value.trim() ? 'Add the units, then press Save & confirm.' : 'Units must be more than 0.';
    else if (f.link.value.trim() && !safeUrl(f.link.value.trim())) err = 'Link must start with http:// or https://';
    if (err) { $('#form-error').textContent = err; return; }
    if (keepNoStake) u = null;
    // Empty box on a row whose pick was a placeholder ("BET99 bet") keeps the stored value as it was.
    var pickVal = f.pick.value.trim() || (cur && GB.isMissingPlayer(cur.pick) ? cur.pick : '');
    var data = { date: f.date.value, tournament: f.tournament.value, market: f.market.value, pick: pickVal, odds: odds,
      units: u, book: f.book.value, link: f.link.value, result: f.result.value, closing: closing, notes: f.notes.value };
    var p;
    if (ui.editing) {
      p = cur;
      if (p) {
        if (typeof p.pl === 'number' && (p.result !== data.result || p.odds !== odds || p.units !== u)) delete p.pl;
        if (p.oddsSource === 'implied' && p.odds !== odds) { delete p.oddsSource; delete p.impliedDecimal; } // real price typed in
        Object.keys(data).forEach(function (k) { p[k] = k === 'tournament' || k === 'pick' || k === 'book' || k === 'link' || k === 'notes' ? String(data[k]).trim() : data[k]; });
        // An edited estimate becomes the user's own pick (kept on reload, counted even with estimates off).
        if (p.source === 'x-estimate') { p.source = 'edited-estimate'; p.fromEstimate = p.id; p.id = 'u' + p.id; }
      if (p.source === 'bet99' || p.source === 'betonline' || p.source === 'sports-interaction') { p.fromBook = p.id; p.source = 'edited-' + p.source; p.id = 'u' + p.id; }
        if (confirmIt) { p.needsConfirm = false; p.confirmedAt = nowIso(); }
      }
    } else {
      p = GB.makePick(data);
      state.picks.push(p);
    }
    if (p) {
      var g = GB.pickGaps(p);
      if (g.length) p.gaps = g; else delete p.gaps;
      markEdited(p.id);
      // The overlay refuses a bet with no player (player_required), so such a row stays local until it has one.
      if (g.indexOf('player') < 0) pushChange(confirmBody(p, confirmIt), p.id);
    }
    save(); dlg.close(); renderAll();
  }
  // Confirm a row the server knows (overlay row) with action confirm; a local row (e.g. an import) is just saved.
  function confirmBody(p, confirmIt, withBet) {
    if (confirmIt && p.overlay) return withBet === false ? { action: 'confirm', id: p.id, source: 'app' } : { action: 'confirm', id: p.id, source: 'app', bet: toBet(p) };
    return { source: 'app', bet: toBet(p) };
  }
  form.addEventListener('submit', function (ev) { ev.preventDefault(); savePick(false); });
  $('#btn-confirm').addEventListener('click', function () { savePick(true); });
  $('#btn-cancel').addEventListener('click', function () { dlg.close(); });
  $('#btn-delete').addEventListener('click', function () {
    if (!ui.editing || !confirm('Delete this pick?')) return;
    deletePick(ui.editing);
    dlg.close(); renderAll();
  });

  function deletePick(id) {
    var p = pickById(id);
    state.picks = state.picks.filter(function (x) { return x.id !== id; });
    if (p) {
      sync.localDeletes[id] = nowIso(); saveSync();
      pushChange({ action: 'delete', id: id, source: 'app', bet: toBet(p) }, id);
    }
    save();
  }
  // Quick Confirm on a card: needs units first (a no-stake bet opens the dialog instead).
  function confirmPick(p) {
    var g = GB.pickGaps(p);
    if (g.length) {
      openPick(p);
      $('#form-error').textContent = 'Add ' + (g.length === 2 ? 'the player and the odds' : g[0] === 'player' ? 'the player' : 'the odds') + ', then press Save & confirm.';
      return;
    }
    if (GB.hasNoStake(p)) {
      openPick(p);
      $('#form-error').textContent = 'Add the units, then press Save & confirm.';
      return;
    }
    p.needsConfirm = false; p.confirmedAt = nowIso();
    markEdited(p.id);
    pushChange(confirmBody(p, true, false), p.id);
    save(); renderAll();
  }
  // Confirm / Edit / Delete buttons on Week cards and Picks rows. Returns true when handled.
  function rowAction(e) {
    var a = e.target.closest('button[data-act]');
    if (!a) return false;
    var p = pickById(a.dataset.id);
    if (!p) return true;
    if (a.dataset.act === 'edit') openPick(p);
    else if (a.dataset.act === 'confirm') confirmPick(p);
    else if (a.dataset.act === 'delete' && confirm('Delete this pick?')) { deletePick(p.id); renderAll(); }
    return true;
  }

  /* ---------- import / export ---------- */
  function report(html) { var r = $('#import-report'); r.innerHTML = html; r.hidden = false; }

  async function importFile(file) {
    var oddsMode = $('#legacy-odds').value, batches = [];
    if (/\.xlsx$/i.test(file.name)) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open .xlsx files. Save the season sheet as CSV and import that.');
      var sheets = await GBXlsx.readXlsx(await file.arrayBuffer());
      sheets.forEach(function (sh) {
        if (!GB.looksLikeLegacy(sh.rows)) { batches.push({ name: sh.name, skipped: true }); return; }
        var res = GB.picksFromLegacy(sh.rows, { name: sh.name, year: /^\d{4}$/.test(sh.name) ? sh.name : null, oddsMode: oddsMode });
        res.format = 'sheet ' + sh.name + ' (odds read as ' + res.oddsMode + ')';
        res.columns = { pick: 'Player', odds: 'Odds' };
        res.gaps = GB.flagImportGaps(res.picks); // same check as text imports (GB.importText)
        batches.push(res);
      });
    } else {
      var res = GB.importText(await file.text(), { oddsMode: oddsMode, name: file.name });
      batches.push(res);
    }
    var lines = [], errors = [], totals = { added: 0, updated: 0, unchanged: 0, matched: 0 };
    batches.forEach(function (b) {
      if (b.skipped) { lines.push('Skipped sheet “' + esc(b.name) + '” (not a season sheet).'); return; }
      // Rows that match a bot-recorded overlay bet fill that bet in (book, units, result) instead of
      // being added a second time.
      var mi = OV ? OV.matchImports(state.picks, b.picks) : { remaining: b.picks, matched: [] };
      mi.matched.forEach(function (p) { markEdited(p.id); pushChange({ source: 'app', bet: toBet(p) }, p.id); });
      // Book rows already in the book (e.g. a BET99 export that overlaps the baked BET99 bets) are not
      // added twice. Existing rows are left exactly as they are.
      var same = GB.matchExistingBookRows(state.picks, mi.remaining);
      var m = GB.mergePicks(state.picks, same.remaining);
      state.picks = m.picks;
      totals.added += m.added; totals.updated += m.updated; totals.unchanged += m.unchanged + same.already.length; totals.matched += mi.matched.length;
      lines.push(esc(b.format) + ': ' + b.picks.length + ' rows → ' + m.added + ' new, ' + m.updated + ' updated, ' + (m.unchanged + same.already.length) + ' already here' +
        (mi.matched.length ? ', ' + mi.matched.length + ' matched a bot-recorded bet (not counted twice)' : '') + '.');
      GB.importSummary(b).forEach(function (s) { lines.push(esc(s)); });
      errors = errors.concat(b.errors || []);
    });
    save(); renderAll();
    report('<b>' + esc(file.name) + '</b>: ' + totals.added + ' added, ' + totals.updated + ' updated, ' + totals.unchanged + ' already in your book.<ul>' +
      lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') +
      errors.slice(0, 50).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
      (errors.length > 50 ? '<li>…and ' + (errors.length - 50) + ' more notes.</li>' : '') + '</ul>');
  }

  $('#file-input').addEventListener('change', function (ev) {
    var file = ev.target.files[0];
    if (!file) return;
    importFile(file).catch(function (e) { report('Could not import <b>' + esc(file.name) + '</b>: ' + esc(e.message)); })
      .then(function () { ev.target.value = ''; });
  });

  function download(name, blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  $('#btn-export').addEventListener('click', function () {
    download('greenbook-' + new Date().toISOString().slice(0, 10) + '.csv',
      new Blob([GB.exportCSV(sorted(basePicks()))], { type: 'text/csv;charset=utf-8' }));
  });
  $('#btn-clear').addEventListener('click', function () {
    if (!state.picks.length) return;
    if (!confirm('Delete all ' + state.picks.length + ' picks from this browser? Export a CSV first if you want a backup.')) return;
    state.picks = []; save(); renderAll();
    report('All picks deleted from this browser. Next time the app opens with an empty book it loads the bundled history again.');
  });
  $('#btn-reset').addEventListener('click', function () {
    var fresh = shipped(state.settings.includeEstimates);
    if (!fresh.length) { report('No bundled data found in this copy of the app.'); return; }
    if (!confirm('This replaces the picks in this browser with the bundled 2022–2026 history' + (allReal().length ? ' plus real book bets' : '') + (state.settings.includeEstimates ? ' plus unmatched X-card estimates' : '') + '. Your later edits in this browser will be lost. Continue?')) return;
    state.picks = fresh; state.settings.shipped = SHIPPED; ui.openEvent = null; ui.weekKey = null; save(); renderAll();
    sync.localEdits = {}; sync.localDeletes = {}; saveSync();
    fetchOverlay(true); // bot-recorded and synced bets come back from the overlay
    report('Restored the bundled history: ' + fresh.length + ' picks.');
  });
  $('#opt-estimates').addEventListener('change', function (e) {
    var on = e.target.checked;
    state.settings.includeEstimates = on;
    state.picks = withResults(GB.mergeShipped(state.picks, [], BACKFILL, mergeOpts(on)).picks);
    ui.weekKey = null; save(); renderAll();
    report(on ? 'Unmatched X-card estimates are included.' : 'X-card estimates are hidden and left out of every total. Real book bets stay.');
  });

  /* ---------- card actions ---------- */
  $('#card-event').addEventListener('change', function () { $('#card-event').dataset.user = '1'; delete $('#card-title').dataset.touched; $('#card-title').dataset.for = ''; renderCard(); });
  $('#card-title').addEventListener('input', function () { $('#card-title').dataset.touched = '1'; renderCard(); });
  $('#btn-png').addEventListener('click', function () {
    var c = $('#card-canvas'), e = currentCardEvent();
    var name = 'greenbook-card-' + (e ? GB.norm(e.tournament).replace(/[^a-z0-9]+/g, '-') : 'week') + '.png';
    try {
      c.toBlob(function (b) {
        if (!b) { $('#card-status').textContent = 'Could not make the PNG in this browser.'; return; }
        download(name, b); $('#card-status').textContent = 'PNG saved (1600 × 900).';
      }, 'image/png');
    } catch (err) { $('#card-status').textContent = 'Could not make the PNG: ' + err.message; }
  });
  $('#btn-copy').addEventListener('click', function () {
    var t = $('#card-caption').value, st = $('#card-status');
    var done = function () { st.textContent = 'Caption copied.'; };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(t).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = $('#card-caption'); ta.removeAttribute('readonly'); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { st.textContent = 'Select the caption and copy it.'; }
      ta.setAttribute('readonly', '');
    }
  });

  /* ---------- wiring ---------- */
  $$('.tabbar button').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.view); }); });
  $$('.seg button').forEach(function (b) {
    b.addEventListener('click', function () { state.settings.oddsView = b.dataset.odds; save(); renderAll(); });
  });
  $('#tour-switch').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tour]');
    if (!b) return;
    state.settings.tour = b.dataset.tour; ui.weekKey = null; ui.openEvent = null; ui.limit = 100;
    delete $('#card-event').dataset.user;
    save(); renderAll();
  });
  $$('.chip').forEach(function (c) {
    c.addEventListener('click', function () { setFilter(c.dataset.filter); });
  });
  $('#gap-banner').addEventListener('click', function (e) {
    if (e.target.closest('#btn-show-gaps')) setFilter('gaps');
  });
  $('#pick-search').addEventListener('input', function (e) { ui.search = e.target.value; ui.limit = 100; renderPicks(); });
  $('#btn-more').addEventListener('click', function () { ui.limit += 200; renderPicks(); });
  $('#btn-add').addEventListener('click', function () { openPick(null); });
  function pickById(id) { return state.picks.filter(function (p) { return p.id === id; })[0]; }
  $('#pick-list').addEventListener('click', function (e) {
    if (rowAction(e)) return;
    var b = e.target.closest('button[data-id]');
    if (b) openPick(pickById(b.dataset.id));
  });
  $('#week-cards').addEventListener('click', function (e) {
    if (rowAction(e)) return;
    var b = e.target.closest('button[data-id]');
    if (b) openPick(pickById(b.dataset.id));
  });
  $('#week-banner').addEventListener('click', function (e) {
    if (e.target.closest('#btn-add-week') && THIS_WEEK) openPick(null, { tournament: THIS_WEEK.name, date: THIS_WEEK.start });
  });
  function stepEvent(d) {
    var evs = scopedEvents(), e = weekEvent(evs), i = evs.indexOf(e) + d;
    if (i >= 0 && i < evs.length) { ui.weekKey = evs[i].key; renderWeek(); }
  }
  $('#ev-prev').addEventListener('click', function () { stepEvent(1); });
  $('#ev-next').addEventListener('click', function () { stepEvent(-1); });
  $('#ev-select').addEventListener('change', function (e) { ui.weekKey = e.target.value; renderWeek(); });
  $('#ev-search').addEventListener('input', function () {
    // best match: query found earliest in "name year" (so "masters 2025" picks The Masters, not Omega European Masters)
    var q = GB.norm($('#ev-search').value), best = null, bestAt = Infinity;
    if (q) scopedEvents().forEach(function (x) {
      var at = GB.norm(x.tournament.replace(/^the /i, '') + ' ' + x.date.slice(0, 4)).indexOf(q);
      if (at >= 0 && at < bestAt) { best = x; bestAt = at; }
    });
    if (best) ui.weekKey = best.key;
    renderWeek();
  });
  $('#event-list').addEventListener('click', function (e) {
    var w = e.target.closest('button[data-week]');
    if (w) { ui.weekKey = w.dataset.week; show('week'); renderWeek(); return; }
    var b = e.target.closest('.ev-head');
    if (!b) return;
    ui.openEvent = ui.openEvent === b.dataset.key ? null : b.dataset.key;
    renderEvents();
  });
  $('#stats-season').addEventListener('change', function (e) { state.settings.statsSeason = e.target.value; save(); renderStats(); });
  $('#view-stats').addEventListener('click', function (e) {
    var b = e.target.closest('th button[data-table]');
    if (!b) return;
    var id = b.dataset.table, k = b.dataset.k, cur = ui.sort[id];
    ui.sort[id] = { k: k, dir: cur && cur.k === k ? -cur.dir : (k === 'key' || k === 'record' ? 1 : -1) };
    renderStats();
  });

  /* ---------- write key (Data tab) ---------- */
  $('#btn-key-save').addEventListener('click', function () {
    var input = $('#write-key'), v = input.value.trim();
    if (!v) { net.error = 'Paste the key first.'; renderSync(); return; }
    try { localStorage.setItem(KEY_STORE, v); } catch (e) { net.error = 'Could not save the key in this browser.'; renderSync(); return; }
    input.value = '';
    net.error = '';
    if (!canSync()) { renderSync(); return; }
    // Check the key without changing anything: an empty write is refused AFTER the key check.
    api('POST', { bets: [] }).then(function (r) {
      if (r.notApi) net.error = 'Key saved. The overlay is not reachable here, so it could not be checked.';
      else if (r.status === 401) net.error = 'Key saved, but the server rejected it. Check it and paste again.';
      else if (r.status === 503) net.error = 'Key saved, but writes are turned off on the server (GREENBOOK_WRITE_KEY is not set in Netlify).';
      else net.error = 'Key accepted.';
    }, function () { net.error = 'Key saved. Offline, so it could not be checked yet.'; })
      .then(function () { renderSync(); return fetchOverlay(true); });
  });
  $('#btn-key-forget').addEventListener('click', function () {
    try { localStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
    $('#write-key').value = '';
    net.error = 'Key forgotten in this browser. Changes now stay here only.';
    renderSync();
  });
  $('#btn-sync').addEventListener('click', function () { fetchOverlay(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') fetchOverlay(false);
  });

  renderAll();
  fetchOverlay(true);
})();
