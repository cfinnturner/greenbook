/* GreenBook overlay: the small server-side list of bets that bots (and Finn, in the app) add or
   change, on top of the baked history files. Pure functions only (no DOM, no network), shared by
   the browser app (window.GBOverlay), the Netlify Function (netlify/lib/bets-api.mjs) and the
   tests (node tests/run.js).

   Odds rule (one row stores odds as whole-number AMERICAN odds):
     odds         American: +2000, "2000", -118, "EVEN". A plain number counts only if it is
                  +100 or more / -100 or less.
     oddsDecimal  Real decimal odds: 3.01 or "3.01" -> +201. Must be above 1.
     oddsRaw      Finn's X-card text. With a sign ("+2000", "-118") it is American. With a dot
                  ("3.01") it is decimal. Digits only ("301") is decimal WITHOUT the dot: the last
                  two digits are the cents, so 301 = 3.01 = +201, 2501 = 25.01 = +2401.
     The first one given wins (odds, then oddsDecimal, then oddsRaw).

   Who and what: every row has `bettor` (default "Finn") and `sport` (lowercase code, default
   "golf"). Rows missing them count as Finn / golf. The GreenBook app shows and totals ONLY
   Finn's golf rows (inDefaultScope); other bettors and sports are stored but not shown, so the
   same document can later hold other tracked bettors (e.g. public X tipsters) and other sports.
   The top-level `bettors` map holds tracked bettor profiles (see sanitizeBettor / upsertBettor):
   { "pat-mayo": { id, name, handle, profileUrl, imageUrl, unitNote, defaultStakeMode, active,
   createdAt, updatedAt } }. A tracked bettor's bets store the profile id in `bettor`.

   Stakes: `units` is always UNITS RISKED. `stakeMode` is "risk" (default) or "to-win". For a
   to-win bet, send `toWin` (units to win); units risked is then worked out from the odds:
   risk = toWin / (decimal - 1). See public/js/bettors-core.js for the shared stake maths.
   `sourceType` ("x" | "newsletter" | "other", default "x") and `sourceLabel` (short text shown
   when there is no link) describe where a pick came from.

   Dedupe key: week (Monday of the bet date's week, any sport) + sport + bettor + event + player +
   market + American odds. Units are left out on purpose: X cards often have no stake. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GBOverlay = factory(root.GB);
})(typeof self !== 'undefined' ? self : this, function (GB) {
  'use strict';

  var SOURCES = ['bot-chat', 'bot-x', 'app'];
  var CURRENCIES = ['USD', 'CAD'];
  var LIMITS = { bodyBytes: 64 * 1024, betsPerRequest: 200, rows: 5000 };
  var STR = { id: 64, event: 120, player: 120, market: 40, marketText: 120, book: 40, note: 500, link: 300, sourceUrl: 500,
    bettor: 60, oddsText: 20, sourceLabel: 40, name: 60, unitNote: 200 };
  var STAKE_MODES = ['risk', 'to-win'];
  var SOURCE_TYPES = ['x', 'newsletter', 'other'];
  var BETTOR_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
  var HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
  var DEFAULT_BETTOR = 'Finn', DEFAULT_SPORT = 'golf';
  var SPORT_RE = /^[a-z][a-z0-9-]{1,19}$/; // short lowercase codes: golf, nfl, nba, mlb, soccer, ...
  var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  // Sportsbook ticket / transaction ids are long digit runs; nothing GreenBook stores needs one.
  var TICKET_RE = /\d{10,}/;
  var BOOK_CURRENCY = { betonline: 'USD', bet99: 'CAD', 'sports interaction': 'CAD', si: 'CAD' };
  // 1u = $100 of the bet's own currency, no FX conversion: USD at BetOnline, CAD at BET99 and
  // Sports Interaction are each 100 of that currency per unit.
  var UNIT_MONEY = 100;

  /* ---------- odds ---------- */

  function oddsFromRaw(raw) {
    if (raw === null || raw === undefined) return null;
    var s = String(raw).trim().replace(/\s+/g, '').replace(/[−–]/g, '-');
    if (!s || s.length > STR.oddsText) return null;
    if (/^[+-]/.test(s) || /^(even|evs?|ev)$/i.test(s)) return GB.parseAmerican(s);
    if (/^\d+\.\d+$/.test(s)) return decToAm(parseFloat(s));
    if (/^\d+$/.test(s)) return decToAm(parseInt(s, 10) / 100);
    return null;
  }
  function decToAm(d) {
    if (typeof d === 'string') d = /^\s*\d+(\.\d+)?\s*$/.test(d) ? parseFloat(d) : NaN;
    if (!(typeof d === 'number' && isFinite(d) && d > 1 && d < 100000)) return null;
    return GB.decimalToAmerican(d);
  }
  // Returns whole-number American odds or null. `b` may carry odds, oddsDecimal and/or oddsRaw.
  function normalizeOdds(b) {
    b = b || {};
    if (b.odds !== undefined && b.odds !== null && b.odds !== '') {
      var a = GB.parseAmerican(b.odds);
      return a === null ? null : Math.round(a);
    }
    if (b.oddsDecimal !== undefined && b.oddsDecimal !== null && b.oddsDecimal !== '') return decToAm(b.oddsDecimal);
    if (b.oddsRaw !== undefined && b.oddsRaw !== null && b.oddsRaw !== '') return oddsFromRaw(b.oddsRaw);
    return null;
  }
  function hasOddsInput(b) {
    return ['odds', 'oddsDecimal', 'oddsRaw'].some(function (k) { return b[k] !== undefined && b[k] !== null && b[k] !== ''; });
  }

  /* ---------- dates / keys ---------- */

  function isoDate(s) {
    var m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return isNaN(d) || d.getUTCDate() !== +m[3] ? '' : m[1] + '-' + m[2] + '-' + m[3];
  }
  // Monday (UTC) of the week that holds `date` (YYYY-MM-DD). Tournament weeks run Mon..Sun here,
  // so a Tuesday bet and the Thursday X card for the same event land in the same week.
  function weekOf(date) {
    var d = isoDate(date);
    if (!d) return '';
    var dt = new Date(d + 'T00:00:00Z');
    var back = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - back);
    return dt.toISOString().slice(0, 10);
  }
  // Missing bettor = Finn, missing sport = golf (case-insensitive).
  function bettorKey(r) { return GB.norm(r && r.bettor) || GB.norm(DEFAULT_BETTOR); }
  function sportKey(r) { return GB.norm(r && r.sport) || DEFAULT_SPORT; }
  // What the GreenBook app shows and totals today: Finn's golf bets only.
  function inDefaultScope(r) { return bettorKey(r) === GB.norm(DEFAULT_BETTOR) && sportKey(r) === DEFAULT_SPORT; }

  function dedupeKey(r) {
    return [weekOf(r.date) || r.week || '', sportKey(r), bettorKey(r), GB.eventSlug(r.event), GB.normName(r.player),
      GB.norm(r.market), r.odds === null || r.odds === undefined ? '' : Math.round(r.odds)].join('|');
  }
  // Same key, from an app pick (tournament / pick names). App picks are Finn's golf bets.
  function pickDedupeKey(p) {
    return dedupeKey({ date: p.date, event: p.tournament, player: p.pick, market: p.market, odds: p.odds, bettor: p.bettor, sport: p.sport });
  }
  // Source post URL (e.g. an X post). X status ids are long digit runs, so no ticket check here.
  function cleanUrl(v, field, errs) {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string') { errs.push(field + ' must be text'); return null; }
    var s = v.trim();
    if (s.length > STR.sourceUrl) { errs.push(field + ' is longer than ' + STR.sourceUrl + ' characters'); return null; }
    if (!/^https?:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?([/?#][^\s"'<>\\]*)?$/i.test(s)) {
      errs.push(field + ' must be an http:// or https:// URL'); return null;
    }
    // Picks link only to public pages: never a private mailbox link.
    if (/^https?:\/\/(mail\.google\.com|outlook\.(live|office)\.com)([:/?#]|$)/i.test(s)) {
      errs.push(field + ' must be a public page, not an email inbox link'); return null;
    }
    return s;
  }
  function urlHost(s) {
    var m = String(s || '').match(/^https:\/\/([^/?#:]+)(?::\d+)?(?:[/?#]|$)/i);
    return m ? m[1].toLowerCase() : '';
  }

  /* ---------- validation ---------- */

  function cleanStr(v, max, field, errs) {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' && typeof v !== 'number') { errs.push(field + ' must be text'); return null; }
    var s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > max) { errs.push(field + ' is longer than ' + max + ' characters'); return null; }
    if (TICKET_RE.test(s)) { errs.push(field + ' looks like it holds a ticket or account number; not stored'); return null; }
    return s || null;
  }
  function cleanNum(v, field, errs, min, max) {
    if (v === undefined || v === null || v === '') return null;
    var n = typeof v === 'number' ? v : (/^\s*-?\d+(\.\d+)?\s*$/.test(String(v)) ? parseFloat(v) : NaN);
    if (!isFinite(n) || n < min || n > max) { errs.push(field + ' must be a number from ' + min + ' to ' + max); return null; }
    return Math.round(n * 10000) / 10000;
  }
  function currencyFor(book) {
    return BOOK_CURRENCY[GB.norm(book)] || null;
  }

  // Whitelist + validate one incoming bet. Unknown fields are dropped. Returns
  // { fields, errors, present } where `present` lists the fields the caller actually sent
  // (so an update only touches those). `opts.requireCore` = a new bet: event and odds required,
  // plus player for golf, or market for other sports (an NFL prop's market can name the player).
  // `opts.sport` = the existing row's sport when updating by id.
  // Missing-data rule (same as the app, GB.pickGaps): golf rows need a real player and odds; other
  // sports need odds (their market names the selection). Returns a subset of ['player', 'odds'].
  function rowGaps(r) {
    var g = [];
    if (sportKey(r) === DEFAULT_SPORT && GB.isMissingPlayer(r.player)) g.push('player');
    if (GB.oddsValue(r.odds) === null) g.push('odds');
    return g;
  }
  var PLAYER_MSG = 'player is required: send the real player name (not "BET99 bet", "Unknown", "TBD", "N/A", "-" or empty)';

  function sanitize(b, opts) {
    opts = opts || {};
    var errs = [], f = {}, present = {}, code = null;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { fields: f, errors: ['bet must be an object'], present: present };
    var has = function (k) { return Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined; };
    if (has('id')) {
      if (typeof b.id !== 'string' || !ID_RE.test(b.id) || TICKET_RE.test(b.id)) errs.push('id must be 1-64 letters, digits, - or _ (no ticket numbers)');
      else { f.id = b.id; present.id = 1; }
    }
    if (has('replaces')) {
      if (b.replaces === null) { f.replaces = null; present.replaces = 1; }
      else if (typeof b.replaces !== 'string' || !ID_RE.test(b.replaces) || TICKET_RE.test(b.replaces)) errs.push('replaces must be an id');
      else { f.replaces = b.replaces; present.replaces = 1; }
    }
    if (has('bettor')) { f.bettor = cleanStr(b.bettor, STR.bettor, 'bettor', errs) || DEFAULT_BETTOR; present.bettor = 1; }
    if (has('sport')) {
      var sp = b.sport === null || b.sport === '' ? DEFAULT_SPORT : String(b.sport).trim().toLowerCase();
      if (!SPORT_RE.test(sp)) errs.push('sport must be a short lowercase code like golf or nfl');
      else { f.sport = sp; present.sport = 1; }
    }
    var golf = (f.sport || opts.sport || DEFAULT_SPORT) === DEFAULT_SPORT;
    if (has('sourceUrl')) { f.sourceUrl = cleanUrl(b.sourceUrl, 'sourceUrl', errs); present.sourceUrl = 1; }
    var ev = has('event') ? b.event : has('tournament') ? b.tournament : undefined;
    if (ev !== undefined) { f.event = cleanStr(ev, STR.event, 'event', errs); present.event = 1; }
    var pl = has('player') ? b.player : has('pick') ? b.pick : undefined;
    if (pl !== undefined) { f.player = cleanStr(pl, STR.player, 'player', errs); present.player = 1; }
    if (has('date') || has('week')) {
      var d = isoDate(has('date') ? b.date : b.week);
      if (!d) errs.push('date must be YYYY-MM-DD'); else { f.date = d; present.date = 1; }
    }
    if (has('market')) {
      // Golf markets map to GreenBook's list; other sports keep the market text as written.
      var m = cleanStr(b.market, golf ? STR.market : STR.marketText, 'market', errs);
      f.market = golf ? GB.normalizeMarket(m || '') : m; present.market = 1;
    }
    if (hasOddsInput(b)) {
      var o = normalizeOdds(b);
      if (o === null) { errs.push('odds not understood (use odds for American, oddsDecimal for 3.01, oddsRaw for X-card "301")'); code = code || 'odds_invalid'; }
      else { f.odds = o; present.odds = 1; }
    } else if (has('odds') && b.odds === null) { f.odds = null; present.odds = 1; }
    if (has('closing')) {
      if (b.closing === null || b.closing === '') { f.closing = null; present.closing = 1; }
      else { var c = GB.parseAmerican(b.closing); if (c === null) errs.push('closing must be American odds'); else { f.closing = Math.round(c); present.closing = 1; } }
    }
    if (has('units')) { f.units = cleanNum(b.units, 'units', errs, 0, 1000); present.units = 1; }
    if (has('stake')) { f.stake = cleanNum(b.stake, 'stake', errs, 0, 100000); present.stake = 1; }
    if (has('pl')) { f.pl = cleanNum(b.pl, 'pl', errs, -100000, 1000000); present.pl = 1; }
    if (has('currency')) {
      if (b.currency === null || b.currency === '') f.currency = null;
      else if (CURRENCIES.indexOf(String(b.currency).toUpperCase()) < 0) errs.push('currency must be USD or CAD');
      else f.currency = String(b.currency).toUpperCase();
      present.currency = 1;
    }
    if (has('book')) { f.book = cleanStr(b.book, STR.book, 'book', errs); present.book = 1; }
    if (has('link')) {
      var l = cleanStr(b.link, STR.link, 'link', errs);
      if (l && !/^https:\/\//i.test(l)) errs.push('link must start with https://');
      else { f.link = l; present.link = 1; }
    }
    if (has('note') || has('notes')) { f.note = cleanStr(has('note') ? b.note : b.notes, STR.note, 'note', errs); present.note = 1; }
    if (has('result')) {
      var r = b.result === null || b.result === '' ? 'pending' : GB.normalizeResult(b.result);
      if (r === null) errs.push('result must be pending, win, loss, push or void'); else { f.result = r; present.result = 1; }
    }
    if (has('stakeMode')) {
      var sm = b.stakeMode === null || b.stakeMode === '' ? 'risk' : String(b.stakeMode).trim().toLowerCase();
      if (STAKE_MODES.indexOf(sm) < 0) errs.push('stakeMode must be risk or to-win'); else { f.stakeMode = sm; present.stakeMode = 1; }
    }
    if (has('toWin')) {
      if (b.toWin === null || b.toWin === '') { f.toWin = null; present.toWin = 1; }
      else {
        var tw = cleanNum(b.toWin, 'toWin', errs, 0, 1000);
        if (tw !== null && !(tw > 0)) errs.push('toWin must be more than 0');
        else if (tw !== null) { f.toWin = tw; present.toWin = 1; }
      }
    }
    // toWin means a to-win bet: it sets the mode when the mode is not sent, and cannot go with "risk".
    if (typeof f.toWin === 'number') {
      if (!present.stakeMode) { f.stakeMode = 'to-win'; present.stakeMode = 1; }
      else if (f.stakeMode !== 'to-win') errs.push('toWin goes with stakeMode "to-win" (send units for a risk bet)');
    }
    if (has('sourceType')) {
      var st = b.sourceType === null || b.sourceType === '' ? 'x' : String(b.sourceType).trim().toLowerCase();
      if (SOURCE_TYPES.indexOf(st) < 0) errs.push('sourceType must be x, newsletter or other'); else { f.sourceType = st; present.sourceType = 1; }
    }
    if (has('sourceLabel')) { f.sourceLabel = cleanStr(b.sourceLabel, STR.sourceLabel, 'sourceLabel', errs); present.sourceLabel = 1; }
    if (has('needsConfirm')) { f.needsConfirm = !!b.needsConfirm; present.needsConfirm = 1; }
    if (has('matchedImport')) { f.matchedImport = !!b.matchedImport; present.matchedImport = 1; }
    // Explicit no-units (opt out of the 1u-to-win default). `assume: false` means the same.
    if (has('noUnits') || has('assume')) {
      var nu = has('noUnits') ? !!b.noUnits : b.assume === false;
      f.noUnits = nu; present.noUnits = 1;
    }
    // A placeholder name ("BET99 bet", "Unknown", "TBD", "N/A", "-") counts as no player (GB.isMissingPlayer).
    var noPlayer = golf && present.player && GB.isMissingPlayer(f.player);
    if (present.event && !f.event && !opts.requireCore) errs.push('event cannot be blank');
    if (noPlayer && !opts.requireCore) { errs.push(f.player ? PLAYER_MSG : 'player cannot be blank'); code = code || 'player_required'; }
    if (!golf && present.market && !f.market && !opts.requireCore) errs.push('market cannot be blank');
    if (opts.requireCore) {
      if (!f.event) errs.push('event is required');
      if (golf && (!f.player || noPlayer)) { errs.push(PLAYER_MSG); code = code || 'player_required'; }
      if (!golf && !f.market) errs.push('market is required (it can name the player, e.g. "Example Player over 49.5 rec yds")');
      if ((f.odds === undefined || f.odds === null) && !opts.oddsOptional) errs.push('odds are required (odds, oddsDecimal or oddsRaw)');
    }
    // Stake given but no units: 1u = $100 of the bet's own currency (no FX conversion).
    if ((f.units === undefined || f.units === null) && typeof f.stake === 'number' && present.stake) {
      f.units = Math.round(f.stake / UNIT_MONEY * 10000) / 10000; present.units = 1;
    }
    if (f.book && !f.currency && present.book && !present.currency) {
      var cur = currencyFor(f.book);
      if (cur) { f.currency = cur; present.currency = 1; }
    }
    return { fields: f, errors: errs, present: present, code: code };
  }

  /* ---------- overlay document ---------- */

  /* ---------- tracked bettor profiles ---------- */

  // Whitelist + validate a bettor profile. `existing` = the stored profile when updating (then
  // only the sent fields change). Returns { profile, errors }.
  function sanitizeBettor(b, existing, now) {
    var errs = [];
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { profile: null, errors: ['bettor must be an object'] };
    var has = function (k) { return Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined; };
    var p = existing ? JSON.parse(JSON.stringify(existing)) : { id: null, name: null, handle: null, profileUrl: null, imageUrl: null,
      unitNote: null, defaultStakeMode: 'to-win', assumeToWin: 1, active: true, createdAt: now, updatedAt: now };
    var id = typeof b.id === 'string' ? b.id.trim() : b.id;
    if (typeof id !== 'string' || !BETTOR_ID_RE.test(id)) errs.push('bettor id must be a short slug: lowercase letters, digits and - (like pat-mayo)');
    else if (id === GB.norm(DEFAULT_BETTOR)) errs.push('"finn" is reserved for Finn\'s own bets');
    else p.id = id;
    if (has('name')) p.name = cleanStr(b.name, STR.name, 'name', errs);
    if (has('handle')) {
      var h = b.handle === null ? '' : String(b.handle).trim().replace(/^@/, '');
      if (!HANDLE_RE.test(h)) errs.push('handle must be an X handle: 1-15 letters, digits or _');
      else p.handle = h;
    }
    var url = function (k, hosts, what) {
      if (!has(k)) return;
      if (b[k] === null || b[k] === '') { p[k] = null; return; }
      var s = cleanUrl(b[k], k, errs);
      if (s === null) return;
      if (hosts.indexOf(urlHost(s)) < 0) { errs.push(k + ' must be an https:// link on ' + what); return; }
      p[k] = s;
    };
    url('profileUrl', ['x.com', 'www.x.com'], 'x.com');
    url('imageUrl', ['pbs.twimg.com'], 'pbs.twimg.com');
    if (has('unitNote')) {
      if (b.unitNote === null || b.unitNote === '') p.unitNote = null;
      else {
        var n = cleanStr(b.unitNote, STR.unitNote, 'unitNote', errs);
        if (n && n.indexOf('$') >= 0) errs.push('unitNote must not mention dollars ($): units only');
        else p.unitNote = n;
      }
    }
    if (has('defaultStakeMode')) {
      var m = b.defaultStakeMode === null || b.defaultStakeMode === '' ? 'to-win' : String(b.defaultStakeMode).trim().toLowerCase();
      if (STAKE_MODES.indexOf(m) < 0) errs.push('defaultStakeMode must be risk or to-win'); else p.defaultStakeMode = m;
    }
    if (has('assumeToWin')) {
      if (b.assumeToWin === null || b.assumeToWin === '' || b.assumeToWin === 'none') p.assumeToWin = null;
      else {
        var atw = cleanNum(b.assumeToWin, 'assumeToWin', errs, 0, 1000);
        if (atw !== null && !(atw > 0)) errs.push('assumeToWin must be more than 0, or blank to opt out');
        else if (atw !== null) p.assumeToWin = atw;
      }
    }
    if (has('active')) p.active = !!b.active;
    if (p.name && p.name.indexOf('$') >= 0) errs.push('name must not contain $');
    if (!p.name) errs.push('name is required');
    if (!p.handle) errs.push('handle is required');
    if (!errs.length) p.updatedAt = now;
    return { profile: errs.length ? null : p, errors: errs };
  }

  // Add or update one profile in doc.bettors (mutates doc). Returns { status, bettor } or { error }.
  function upsertBettor(doc, b, now) {
    if (!doc.bettors || typeof doc.bettors !== 'object') doc.bettors = {};
    var id = b && typeof b.id === 'string' ? b.id.trim() : '';
    var existing = id && Object.prototype.hasOwnProperty.call(doc.bettors, id) ? doc.bettors[id] : null;
    if (!existing && Object.keys(doc.bettors).length >= 200) return { error: 'too many bettor profiles (200)' };
    var s = sanitizeBettor(b, existing, now);
    if (s.errors.length) return { error: s.errors.join('; ') };
    doc.bettors[s.profile.id] = s.profile;
    return { status: existing ? 'updated' : 'created', bettor: s.profile };
  }

  // A bet's `bettor` text -> the profile id when it names a tracked bettor (by id, name or
  // @handle, any case). Anything else is kept as written.
  function resolveBettor(value, profiles) {
    var v = GB.norm(value).replace(/^@/, '');
    if (!v || !profiles) return value;
    for (var id in profiles) {
      if (!Object.prototype.hasOwnProperty.call(profiles, id)) continue;
      var p = profiles[id] || {};
      if (v === id || v === GB.norm(p.name) || v === GB.norm(p.handle)) return id;
    }
    return value;
  }
  function profileFor(row, profiles) {
    var k = bettorKey(row);
    return profiles && Object.prototype.hasOwnProperty.call(profiles, k) ? profiles[k] : null;
  }

  // How many units to win to assume for a tracked golf bettor when none are stated.
  // Missing field -> 1 (Finn's default). Explicit null / "none" -> no assumption (No units).
  function assumedToWinOf(prof) {
    if (!prof) return null;
    if (Object.prototype.hasOwnProperty.call(prof, 'assumeToWin') && prof.assumeToWin === null) return null;
    if (typeof prof.assumeToWin === 'number' && prof.assumeToWin > 0) return prof.assumeToWin;
    return 1;
  }
  // If the row still has no stake, apply the assumed to-win default (mutates row).
  function applyAssumedStake(row, prof) {
    if (!row || row.noUnits) return row;
    if (typeof row.units === 'number' && row.units > 0) return row;
    if (typeof row.toWin === 'number' && row.toWin > 0) return row;
    if (sportKey(row) !== DEFAULT_SPORT) return row;
    if (bettorKey(row) === GB.norm(DEFAULT_BETTOR)) return row;
    var amt = assumedToWinOf(prof);
    if (amt === null) return row;
    row.stakeMode = 'to-win';
    row.toWin = amt;
    row.unitsAssumed = true;
    row.noUnits = false;
    applyStake(row);
    return row;
  }

  // Keep units (risk) in step with toWin for a to-win bet: risk = toWin / (decimal - 1). A risk
  // bet keeps no toWin (it is worked out for display).
  function applyStake(row) {
    if (row.stakeMode === 'to-win') {
      if (typeof row.toWin === 'number' && row.toWin > 0 && row.odds !== null && row.odds !== undefined) {
        var d = GB.americanToDecimal(row.odds);
        if (d > 1) row.units = Math.round(row.toWin / (d - 1) * 10000) / 10000;
      }
    } else if (row.stakeMode === 'risk') {
      row.toWin = null;
    }
  }

  // { version, updatedAt, bettors: {...profiles}, bets: [...] }.
  function emptyDoc() { return { version: 1, updatedAt: null, bettors: {}, bets: [] }; }
  // Older rows get the defaults filled in, so readers always see bettor and sport.
  function normalizeDoc(doc) {
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.bets)) return emptyDoc();
    if (!doc.bettors || typeof doc.bettors !== 'object' || Array.isArray(doc.bettors)) doc.bettors = {};
    doc.bets.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      if (blank(r.bettor)) r.bettor = DEFAULT_BETTOR;
      if (blank(r.sport)) r.sport = DEFAULT_SPORT;
      if (r.sourceUrl === undefined) r.sourceUrl = null;
    });
    return doc;
  }

  var idSeq = 0;
  function newId(now) {
    idSeq++;
    return 'ov' + Date.parse(now).toString(36) + Math.random().toString(36).slice(2, 7) + idSeq;
  }

  function blank(v) { return v === undefined || v === null || v === ''; }
  // bettor and sport are set when a row is created and never change (they are part of its identity).
  var FILLABLE = ['date', 'market', 'odds', 'closing', 'units', 'stake', 'pl', 'currency', 'book', 'link', 'sourceUrl', 'note', 'replaces',
    'stakeMode', 'toWin', 'sourceType', 'sourceLabel', 'unitsAssumed', 'noUnits'];
  var EDITABLE = ['event', 'player'].concat(FILLABLE, ['result', 'matchedImport']);

  function addSource(row, source) {
    if (source && row.sources.indexOf(source) < 0) row.sources.push(source);
  }
  // Copy sent fields into a row. overwrite=false only fills blanks (and a pending result).
  function applyFields(row, f, present, overwrite) {
    EDITABLE.forEach(function (k) {
      if (!present[k]) return;
      if (k === 'result') {
        if (overwrite || row.result === 'pending' || blank(row.result)) row.result = f.result;
        return;
      }
      if (k === 'matchedImport') { if (f.matchedImport) row.matchedImport = true; else if (overwrite) row.matchedImport = false; return; }
      // An update can never blank out a player or odds that the row already has.
      if ((k === 'player' || k === 'odds') && blank(f[k])) return;
      if (overwrite ? f[k] !== undefined : blank(row[k]) && !blank(f[k])) row[k] = f[k];
    });
    if (!row.date) row.date = row.createdAt.slice(0, 10);
    row.week = weekOf(row.date);
    if (present.noUnits && f.noUnits) {
      row.noUnits = true; row.unitsAssumed = false; row.units = null; row.toWin = null;
    } else {
      if (present.noUnits && f.noUnits === false) row.noUnits = false;
      if ((present.units && typeof f.units === 'number' && f.units > 0) ||
          (present.toWin && typeof f.toWin === 'number' && f.toWin > 0)) {
        row.unitsAssumed = false; row.noUnits = false;
      }
    }
    applyStake(row);
  }

  function newRow(f, present, source, now) {
    var sport = f.sport || DEFAULT_SPORT;
    var row = { id: f.id || newId(now), bettor: f.bettor || DEFAULT_BETTOR, sport: sport,
      event: f.event || null, date: f.date || now.slice(0, 10), week: '', player: f.player || null,
      market: f.market || (sport === DEFAULT_SPORT ? 'Outright' : null), odds: f.odds === undefined ? null : f.odds, closing: null,
      units: null, stake: null, pl: null, currency: null, book: null, link: null, sourceUrl: null,
      stakeMode: 'risk', toWin: null, unitsAssumed: false, noUnits: false, sourceType: 'x', sourceLabel: null,
      result: 'pending', sources: [], needsConfirm: source !== 'app',
      confirmedAt: null, deleted: false, matchedImport: false, replaces: null, createdAt: now, updatedAt: now, note: null };
    applyFields(row, f, present, true);
    if (present.needsConfirm) row.needsConfirm = f.needsConfirm;
    addSource(row, source);
    return row;
  }

  function findById(bets, id) {
    for (var i = 0; i < bets.length; i++) if (bets[i].id === id) return bets[i];
    return null;
  }
  function findByKey(bets, key, exceptId) {
    for (var i = 0; i < bets.length; i++) {
      var b = bets[i];
      if (b.id !== exceptId && b.odds !== null && b.odds !== undefined && dedupeKey(b) === key) return b;
    }
    return null;
  }

  // Record what is missing on a row. A row with gaps always needs confirm, whatever the caller sent.
  // Returns warnings for the API response.
  function markGaps(row) {
    row.gaps = rowGaps(row);
    if (row.gaps.length && !row.deleted) row.needsConfirm = true;
    return row.gaps.indexOf('odds') >= 0
      ? ['odds missing for "' + (row.player || row.market || row.event) + '": saved with needsConfirm until odds are added (send odds, oddsDecimal or oddsRaw)']
      : [];
  }
  function withWarnings(out, row) {
    var w = markGaps(row);
    if (w.length) out.warnings = w;
    return out;
  }

  // Add or update one bet in the overlay doc (mutates doc). Returns { status, row [, warnings] } or { error [, code] }.
  // opts.allowMissingOdds (the /api/bets function sets it): a new bet with no odds is kept, not
  // refused, but it is forced to needsConfirm with gaps ['odds'] and a warning is returned.
  //   - same id already there: update it. Finn ("app") overwrites; a bot overwrites only rows that
  //     are still unconfirmed, otherwise it can just fill blanks.
  //   - else same dedupe key (week + sport + bettor + event + player + market + odds): merge into that row, union
  //     the sources, fill blanks only (never overwrite confirmed values). A deleted row stays
  //     deleted unless Finn re-adds it from the app.
  //   - else a new row. Bot rows start as needsConfirm; app rows do not.
  //   opts.profiles: known tracked bettor profiles (default doc.bettors). A bet naming one (by id,
  //   name or handle) is stored under the profile id, a new one takes the profile's
  //   defaultStakeMode, and a new X pick for a tracked bettor needs its sourceUrl.
  function upsert(doc, bet, source, now, opts) {
    opts = opts || {};
    if (SOURCES.indexOf(source) < 0) return { error: 'source must be one of ' + SOURCES.join(', ') };
    var profiles = (opts && opts.profiles) || doc.bettors || {};
    var existingById = bet && typeof bet.id === 'string' ? findById(doc.bets, bet.id) : null;
    var s = sanitize(bet, { requireCore: !existingById, oddsOptional: source === 'app' || !!opts.allowMissingOdds, sport: existingById ? sportKey(existingById) : null });
    if (s.errors.length) return s.code ? { error: s.errors.join('; '), code: s.code } : { error: s.errors.join('; ') };
    var f = s.fields, present = s.present, isApp = source === 'app';
    if (present.bettor) f.bettor = resolveBettor(f.bettor, profiles);
    if (!existingById) {
      var prof = profileFor({ bettor: f.bettor }, profiles);
      if (prof && !present.stakeMode) { f.stakeMode = prof.defaultStakeMode === 'to-win' ? 'to-win' : 'risk'; present.stakeMode = 1; }
      if (prof && (f.sourceType || 'x') === 'x' && !f.sourceUrl) return { error: 'sourceUrl (the X post) is required for a tracked bettor\'s pick' };
    }
    var row = existingById;
    if (row) {
      if ((present.bettor && bettorKey(f) !== bettorKey(row)) || (present.sport && f.sport !== sportKey(row))) {
        return { error: 'bettor and sport cannot change on an existing bet; delete it and add a new one' };
      }
      var overwrite = isApp || !row.confirmedAt;
      applyFields(row, f, present, overwrite);
      applyAssumedStake(row, profileFor(row, profiles));
      if (isApp) {
        if (present.needsConfirm) row.needsConfirm = f.needsConfirm;
        if (row.deleted) row.deleted = false;
      }
      addSource(row, source);
      row.updatedAt = now;
      return withWarnings({ status: row.deleted ? 'deleted' : 'updated', row: row }, row);
    }
    var probe = { date: f.date || now.slice(0, 10), event: f.event, player: f.player, odds: f.odds, bettor: f.bettor, sport: f.sport,
      market: f.market || ((f.sport || DEFAULT_SPORT) === DEFAULT_SPORT ? 'Outright' : '') };
    var hit = f.odds === null || f.odds === undefined ? null : findByKey(doc.bets, dedupeKey(probe), f.id);
    if (hit) {
      applyFields(hit, f, present, false);
      applyAssumedStake(hit, profileFor(hit, profiles));
      addSource(hit, source);
      if (isApp && hit.deleted) hit.deleted = false;
      hit.updatedAt = now;
      return withWarnings({ status: hit.deleted ? 'deleted' : 'merged', row: hit }, hit);
    }
    if (doc.bets.length >= LIMITS.rows) return { error: 'overlay is full (' + LIMITS.rows + ' rows)' };
    row = newRow(f, present, source, now);
    applyAssumedStake(row, profileFor(row, profiles));
    doc.bets.push(row);
    return withWarnings({ status: 'created', row: row }, row);
  }

  // Confirm (needsConfirm -> false). `bet` (optional) is applied first, like an app edit.
  // Refused (code 'still_missing', HTTP 409) while the row still has no player or odds; the row is left as it was.
  function confirm(doc, id, bet, source, now, opts) {
    var row = findById(doc.bets, id);
    if (!row) return { error: 'no bet with id ' + id, notFound: true };
    var snap = JSON.parse(JSON.stringify(row));
    if (bet) {
      var b = Object.assign({}, bet, { id: id });
      var u = upsert(doc, b, source || 'app', now, opts);
      if (u.error) return u;
    }
    var gaps = rowGaps(row);
    if (gaps.length) {
      Object.keys(row).forEach(function (k) { delete row[k]; });
      Object.assign(row, snap);
      return { error: 'cannot confirm: still missing ' + gaps.join(' and ') + '. Send them in "bet" with the confirm.', code: 'still_missing', status: 409, gaps: gaps };
    }
    row.gaps = [];
    row.needsConfirm = false;
    row.confirmedAt = now;
    row.deleted = false;
    addSource(row, source || 'app');
    row.updatedAt = now;
    return { status: 'confirmed', row: row };
  }

  // Soft delete: the row stays as a tombstone (deleted: true) so every client can drop it.
  // If the id is not in the overlay yet (a baked pick deleted in the app), `bet` describes it.
  function remove(doc, id, bet, source, now) {
    var row = findById(doc.bets, id);
    if (!row) {
      if (!bet) return { error: 'no bet with id ' + id, notFound: true };
      var s = sanitize(Object.assign({}, bet, { id: id }), {});
      if (s.errors.length) return { error: s.errors.join('; ') };
      if (doc.bets.length >= LIMITS.rows) return { error: 'overlay is full (' + LIMITS.rows + ' rows)' };
      row = newRow(s.fields, s.present, source || 'app', now);
      row.needsConfirm = false;
      doc.bets.push(row);
    }
    row.deleted = true;
    addSource(row, source || 'app');
    row.updatedAt = now;
    return { status: 'deleted', row: row };
  }

  /* ---------- app side ---------- */

  // Overlay row -> app pick.
  function rowToPick(r) {
    var p = GB.makePick({ id: r.id, date: r.date, tournament: r.event, market: r.market, pick: r.player,
      odds: r.odds, book: r.book || '', link: r.link || '', result: r.result || 'pending', closing: r.closing,
      notes: r.note || '', currency: r.currency || undefined, stakeAmount: r.stake === null ? undefined : r.stake,
      pl: typeof r.pl === 'number' ? r.pl : undefined, units: 1 });
    p.units = r.units === null || r.units === undefined ? null : r.units;
    p.overlay = true;
    p.sources = (r.sources || []).slice();
    p.needsConfirm = !!r.needsConfirm;
    p.confirmedAt = r.confirmedAt || null;
    p.matchedImport = !!r.matchedImport;
    p.overlayUpdatedAt = r.updatedAt;
    p.bettor = r.bettor || DEFAULT_BETTOR;
    p.sport = r.sport || DEFAULT_SPORT;
    if (r.sourceUrl) p.sourceUrl = r.sourceUrl;
    if (r.replaces) p.replaces = r.replaces;
    if (Array.isArray(r.gaps) && r.gaps.length) p.gaps = r.gaps.slice();
    return p;
  }

  // App pick -> bet payload for POST /api/bets (source "app"). Finn's app only writes Finn's golf bets.
  function pickToBet(p) {
    var b = { id: p.id, bettor: DEFAULT_BETTOR, sport: DEFAULT_SPORT, event: p.tournament, player: p.pick, date: isoDate(p.date) || undefined, market: p.market,
      odds: p.odds === null || p.odds === undefined ? null : p.odds, closing: p.closing === undefined ? null : p.closing,
      units: p.units === undefined ? null : p.units, book: p.book || null, link: /^https:\/\//i.test(p.link || '') ? p.link : null,
      result: p.result, note: p.notes || null, matchedImport: !!p.matchedImport };
    if (typeof p.stakeAmount === 'number') b.stake = p.stakeAmount;
    if (p.currency && CURRENCIES.indexOf(p.currency) >= 0) b.currency = p.currency;
    if (typeof p.pl === 'number') b.pl = p.pl;
    var rep = p.replaces || p.fromEstimate || p.fromBook;
    if (rep) b.replaces = rep;
    if (p.sourceUrl) b.sourceUrl = p.sourceUrl;
    return b;
  }

  var REAL_SOURCES = { bet99: 1, betonline: 1, 'sports-interaction': 1 };
  var CARRIED = ['date', 'tournament', 'market', 'pick', 'odds', 'book', 'link', 'units', 'result', 'closing', 'notes',
    'currency', 'stakeAmount', 'pl', 'overlay', 'sources', 'needsConfirm', 'confirmedAt', 'matchedImport', 'overlayUpdatedAt', 'replaces', 'bettor', 'sport', 'sourceUrl', 'gaps'];

  // Merge fetched overlay rows into the app's picks (returns a new array; inputs untouched except
  // that kept picks are the same objects). opts.localEdits {id: iso} / opts.localDeletes {id: iso}
  // are changes made in this browser that the server has not seen yet; they win over older rows.
  // A row that matches a baked real-book row (same dedupe key) is left out so it is not counted
  // twice; it is listed in `matched` so the app can tell the server. Rows for other bettors or
  // sports are skipped entirely (counted in `otherScope`): stored on the server, not shown here.
  function applyOverlay(picks, rows, opts) {
    opts = opts || {};
    var localEdits = opts.localEdits || {}, localDeletes = opts.localDeletes || {};
    var out = picks.slice(), index = {};
    out.forEach(function (p, i) { index[p.id] = i; });
    var realKeys = {};
    out.forEach(function (p) { if (REAL_SOURCES[p.source] && p.odds !== null && p.odds !== undefined) realKeys[pickDedupeKey(p)] = p; });
    var drop = {}, matched = [], added = 0, updated = 0, removed = 0, needsConfirm = 0, otherScope = 0;
    (rows || []).forEach(function (r) {
      if (!r || typeof r.id !== 'string') return;
      if (!inDefaultScope(r)) { if (!r.deleted) otherScope++; return; }
      if (localDeletes[r.id] && localDeletes[r.id] >= (r.updatedAt || '')) { drop[r.id] = 1; return; }
      var cur = index[r.id] === undefined ? null : out[index[r.id]];
      if (r.deleted) {
        if (cur) { drop[r.id] = 1; removed++; }
        if (r.replaces && index[r.replaces] !== undefined) drop[r.replaces] = 1;
        return;
      }
      if (cur && localEdits[r.id] && localEdits[r.id] >= (r.updatedAt || '')) return; // keep the newer local edit
      var real = r.odds === null || r.odds === undefined ? null : realKeys[dedupeKey(r)];
      if (real && real.id !== r.id && real.id !== r.replaces) {
        if (cur) drop[r.id] = 1;
        matched.push({ row: r, real: real });
        return;
      }
      var p = rowToPick(r);
      if (r.replaces && index[r.replaces] !== undefined) drop[r.replaces] = 1;
      if (cur) {
        // copy only what the overlay carries; keep finish, SG, tour, order, importKey...
        CARRIED.forEach(function (k) { if (p[k] === undefined) delete cur[k]; else cur[k] = p[k]; });
        delete cur.localUpdatedAt;
        updated++;
      } else {
        index[r.id] = out.length; out.push(p); added++;
      }
      if (p.needsConfirm) needsConfirm++;
    });
    return {
      picks: out.filter(function (p) { return !drop[p.id]; }),
      matched: matched, added: added, updated: updated, removed: removed, needsConfirm: needsConfirm, otherScope: otherScope
    };
  }

  // Book file import: incoming picks that match an overlay pick (same dedupe key) are folded into
  // that overlay pick instead of being added again. The overlay pick gets matchedImport, its blank
  // book / units / stake filled, and a settled result from the import.
  function matchImports(picks, incoming) {
    var byKey = {};
    picks.forEach(function (p) {
      if (p.overlay && p.odds !== null && p.odds !== undefined) byKey[pickDedupeKey(p)] = byKey[pickDedupeKey(p)] || p;
    });
    var remaining = [], matched = [];
    (incoming || []).forEach(function (q) {
      var p = q.odds === null || q.odds === undefined ? null : byKey[pickDedupeKey(q)];
      if (!p) { remaining.push(q); return; }
      if (blank(p.book) && !blank(q.book)) p.book = q.book;
      if (p.units === null && typeof q.units === 'number' && q.units > 0) p.units = q.units;
      if (p.stakeAmount === undefined && typeof q.stakeAmount === 'number') p.stakeAmount = q.stakeAmount;
      if (!p.currency && q.currency) p.currency = q.currency;
      if (q.result && q.result !== 'pending') p.result = q.result;
      if (typeof q.pl === 'number') p.pl = q.pl;
      p.matchedImport = true;
      matched.push(p);
      delete byKey[pickDedupeKey(p)]; // one import row per overlay row; a genuine second bet is added
    });
    return { remaining: remaining, matched: matched };
  }

  return {
    SOURCES: SOURCES, LIMITS: LIMITS, DEFAULT_BETTOR: DEFAULT_BETTOR, DEFAULT_SPORT: DEFAULT_SPORT, inDefaultScope: inDefaultScope,
    normalizeOdds: normalizeOdds, oddsFromRaw: oddsFromRaw, weekOf: weekOf, dedupeKey: dedupeKey,
    pickDedupeKey: pickDedupeKey, sanitize: sanitize, rowGaps: rowGaps, emptyDoc: emptyDoc, normalizeDoc: normalizeDoc,
    upsert: upsert, confirm: confirm, remove: remove, bettorKey: bettorKey, sportKey: sportKey,
    STAKE_MODES: STAKE_MODES, SOURCE_TYPES: SOURCE_TYPES, sanitizeBettor: sanitizeBettor, upsertBettor: upsertBettor,
    resolveBettor: resolveBettor, isoDate: isoDate, assumedToWinOf: assumedToWinOf, applyAssumedStake: applyAssumedStake,
    rowToPick: rowToPick, pickToBet: pickToBet, applyOverlay: applyOverlay, matchImports: matchImports
  };
});
