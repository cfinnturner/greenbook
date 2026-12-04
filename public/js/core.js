/* GreenBook core: pure functions (odds, profit, ROI, CLV, parsing, import).
   No DOM here, so it can be tested with plain node:  node tests/run.js
   Works as a browser global (window.GB) and as a node module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MARKETS = ['Outright', 'Top 5', 'Top 10', 'Top 20', '72-hole matchup', 'First-round leader', 'Other'];
  var RESULTS = ['pending', 'win', 'loss', 'push', 'void'];

  /* ---------- odds ---------- */

  // Parse American odds text: "+2000", "2000", "-118", "EVEN"/"EV" -> number, else null.
  function parseAmerican(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) && Math.abs(v) >= 100 ? v : null;
    var s = String(v).trim().replace(/\s+/g, '').replace(/[−–]/g, '-');
    if (!s) return null;
    if (/^(even|evs?|ev)$/i.test(s)) return 100;
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
    var n = parseFloat(s);
    if (Math.abs(n) < 100) return null; // American odds are always +100 or more / -100 or less
    return n;
  }

  function americanToDecimal(a) {
    if (a === null || a === undefined) return null;
    return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
  }

  function americanToImplied(a) {
    if (a === null || a === undefined) return null;
    return a > 0 ? 100 / (a + 100) : Math.abs(a) / (Math.abs(a) + 100);
  }

  // Decimal (e.g. 126 meaning 125/1, or 1.83) -> American, rounded to whole number.
  function decimalToAmerican(d) {
    if (!(d > 1)) return null;
    var a = d >= 2 ? (d - 1) * 100 : -100 / (d - 1);
    return Math.round(a);
  }

  function formatAmerican(a) {
    if (a === null || a === undefined || !isFinite(a)) return '';
    var r = Math.round(a);
    return r > 0 ? '+' + r : String(r);
  }

  // Display odds in the chosen view: 'american' | 'decimal' | 'implied'
  function formatOdds(a, view) {
    if (a === null || a === undefined) return '';
    if (view === 'decimal') return americanToDecimal(a).toFixed(2);
    if (view === 'implied') return (americanToImplied(a) * 100).toFixed(1) + '%';
    return formatAmerican(a);
  }

  /* ---------- profit / summary ---------- */

  function round(n, dp) {
    var f = Math.pow(10, dp === undefined ? 2 : dp);
    return Math.round((n + Number.EPSILON) * f) / f;
  }

  // Profit in units for one pick.
  // Imported old-sheet rows carry `pl` (the settled +/- from his sheet, which already
  // includes dead heats / each-way); that wins over the odds maths when present.
  function pickProfit(p) {
    if (p.units === null) return 0; // no stake yet (see hasNoStake)
    if (typeof p.pl === 'number' && isFinite(p.pl) && p.result !== 'pending') return p.pl;
    var u = Number(p.units) || 0;
    if (p.result === 'win') return u * (americanToDecimal(p.odds) - 1);
    if (p.result === 'loss') return -u;
    return 0; // push, void, pending
  }

  function isSettled(p) { return p.result === 'win' || p.result === 'loss' || p.result === 'push'; }

  // CLV for one pick: implied(closing) - implied(taken). Positive = you beat the close.
  function pickCLV(p) {
    if (p.closing === null || p.closing === undefined || p.odds === null || p.odds === undefined) return null;
    var t = americanToImplied(p.odds), c = americanToImplied(p.closing);
    return { points: c - t, relative: c / t - 1 };
  }

  // A bot-recorded bet with no stake yet (units null, e.g. an X card with no stake) stays out
  // of every unit and P/L total until Finn adds the units. It still counts as a pick.
  function hasNoStake(p) { return !!p && p.units === null; }

  function summarize(picks) {
    var s = { count: picks.length, pending: 0, settled: 0, wins: 0, losses: 0, pushes: 0, voids: 0,
      staked: 0, profit: 0, roi: null, clvCount: 0, clvPoints: null, clvRelative: null, noStake: 0 };
    var clvP = 0, clvR = 0;
    picks.forEach(function (p) {
      if (p.result === 'pending') s.pending++;
      if (p.result === 'void') s.voids++;
      if (hasNoStake(p)) { s.noStake++; return; }
      if (isSettled(p)) {
        s.settled++;
        s.staked += Number(p.units) || 0;
        s.profit += pickProfit(p);
        if (p.result === 'win') s.wins++;
        if (p.result === 'loss') s.losses++;
        if (p.result === 'push') s.pushes++;
      }
      var c = pickCLV(p);
      if (c) { s.clvCount++; clvP += c.points; clvR += c.relative; }
    });
    if (s.staked > 0) s.roi = s.profit / s.staked;
    if (s.clvCount) { s.clvPoints = clvP / s.clvCount; s.clvRelative = clvR / s.clvCount; }
    return s;
  }

  function byMarket(picks) {
    var groups = {};
    picks.forEach(function (p) { (groups[p.market] = groups[p.market] || []).push(p); });
    return MARKETS.filter(function (m) { return groups[m]; })
      .map(function (m) { return { market: m, summary: summarize(groups[m]) }; });
  }

  // Events: grouped by year + tournament, newest first.
  // rules (optional) = window.GREENBOOK_TOURS: sets e.tour. e.estimates = number of x-estimate picks.
  function events(picks, rules) {
    var map = {};
    picks.forEach(function (p) {
      var key = (p.date || '').slice(0, 4) + '|' + norm(p.tournament);
      if (!map[key]) map[key] = { key: key, tournament: p.tournament, date: p.date, order: p.order || 0, picks: [] };
      var e = map[key];
      e.picks.push(p);
      if ((p.date || '') > (e.date || '')) e.date = p.date;
      if ((p.order || 0) < e.order) e.order = p.order || 0;
    });
    return Object.keys(map).map(function (k) {
      var e = map[k]; e.summary = summarize(e.picks);
      e.tour = pickTour(e.picks[0], rules);
      e.estimates = e.picks.filter(function (p) { return p.source === 'x-estimate'; }).length;
      return e;
    }).sort(function (a, b) {
      if ((a.date || '') !== (b.date || '')) return (a.date || '') < (b.date || '') ? 1 : -1;
      return a.order - b.order;
    });
  }

  /* ---------- picks ---------- */

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  function normalizeMarket(raw) {
    var s = norm(raw);
    if (!s) return 'Other';
    for (var i = 0; i < MARKETS.length; i++) if (norm(MARKETS[i]) === s) return MARKETS[i];
    if (/^(outright|winner|to win)$/.test(s)) return 'Outright';
    if (/top\s*5\b/.test(s)) return 'Top 5';
    if (/top\s*10\b/.test(s)) return 'Top 10';
    if (/top\s*20\b/.test(s)) return 'Top 20';
    if (/match.?up|72.?hole|h2h|head.?to.?head/.test(s)) return '72-hole matchup';
    if (/(first|1st).?round.?leader|^frl$/.test(s)) return 'First-round leader';
    if (/^outright\b/.test(s)) return 'Outright';
    return 'Other';
  }

  function normalizeResult(raw) {
    var s = norm(raw);
    if (!s || s === '-' || s === 'pending' || s === 'open') return 'pending';
    if (/^(w|win|won)$/.test(s)) return 'win';
    if (/^(l|loss|lose|lost)$/.test(s)) return 'loss';
    if (/^(p|push)$/.test(s)) return 'push';
    if (/^(v|void|voided|cancel+ed|dnp)$/.test(s)) return 'void';
    return null;
  }

  // Key used to spot duplicates on re-import. Result and closing odds are NOT part of
  // the key, so re-importing a file with new results updates the pick instead of copying it.
  // Units are rounded to 1 decimal because the old sheet's CSV shows 1.7 where the
  // .xlsx holds 1.6875 - the same bet must match either way.
  function pickKey(p) {
    return [p.date || '', norm(p.tournament), p.market, norm(p.pick), p.odds === null ? '' : Math.round(p.odds),
      round(Number(p.units) || 0, 1)].join('|');
  }

  var idCounter = 0;
  function newId() {
    idCounter++;
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + idCounter;
  }

  function makePick(f) {
    return {
      id: f.id || newId(),
      date: f.date || '',
      tournament: String(f.tournament || '').trim(),
      market: MARKETS.indexOf(f.market) >= 0 ? f.market : normalizeMarket(f.market),
      pick: String(f.pick || '').trim(),
      odds: f.odds === undefined ? null : f.odds,
      book: String(f.book || '').trim(),
      link: String(f.link || '').trim(),
      units: f.units === undefined || f.units === '' || f.units === null ? 1 : Number(f.units),
      result: f.result || 'pending',
      closing: f.closing === undefined ? null : f.closing,
      notes: String(f.notes || '').trim(),
      pl: typeof f.pl === 'number' ? f.pl : undefined,
      order: f.order || 0,
      importKey: f.importKey || '',
      tour: f.tour || undefined,
      source: f.source || undefined,
      finish: f.finish === undefined || f.finish === null ? undefined : f.finish,
      oddsSource: f.oddsSource || undefined,
      impliedDecimal: f.impliedDecimal === undefined ? undefined : f.impliedDecimal,
      marketLabel: f.marketLabel || undefined,
      currency: f.currency || undefined,
      stakeAmount: f.stakeAmount === undefined ? undefined : f.stakeAmount,
      payoutAmount: f.payoutAmount === undefined ? undefined : f.payoutAmount,
      toWinAmount: f.toWinAmount === undefined ? undefined : f.toWinAmount,
      freeBet: f.freeBet || undefined,
      decimalOdds: f.decimalOdds === undefined ? undefined : f.decimalOdds,
      originalPick: f.originalPick || undefined,
      resolvedFrom: f.resolvedFrom || undefined,
      resolvedHow: f.resolvedHow || undefined,
      inferred: f.inferred || undefined,
      sg: f.sg === undefined ? undefined : f.sg,
      sgOtt: f.sgOtt === undefined ? undefined : f.sgOtt,
      sgApp: f.sgApp === undefined ? undefined : f.sgApp,
      sgArg: f.sgArg === undefined ? undefined : f.sgArg,
      sgPut: f.sgPut === undefined ? undefined : f.sgPut
    };
  }

  // Merge incoming picks into existing ones. Same key -> update result/closing (if the
  // incoming row has them) instead of adding. Identical rows inside ONE file are kept
  // apart with an occurrence number (#2, #3...) so a genuine double bet is not lost.
  function mergePicks(existing, incoming) {
    var byKey = {};
    existing.forEach(function (p) { byKey[p.importKey || pickKey(p) + '#1'] = p; });
    var seen = {}, added = 0, updated = 0, unchanged = 0;
    var out = existing.slice();
    incoming.forEach(function (p) {
      var base = pickKey(p);
      seen[base] = (seen[base] || 0) + 1;
      var key = base + '#' + seen[base];
      var cur = byKey[key];
      if (!cur) {
        p.importKey = key;
        byKey[key] = p; out.push(p); added++;
        return;
      }
      var changed = false;
      if (p.result !== 'pending' && cur.result !== p.result) { cur.result = p.result; changed = true; }
      // Ignore tiny P/L differences: a CSV shows -1.7 where the .xlsx holds -1.6875.
      if (typeof p.pl === 'number' && (typeof cur.pl !== 'number' || Math.abs(cur.pl - p.pl) > 0.06)) { cur.pl = p.pl; changed = true; }
      if (p.closing !== null && cur.closing !== p.closing) { cur.closing = p.closing; changed = true; }
      if (changed) updated++; else unchanged++;
    });
    return { picks: out, added: added, updated: updated, unchanged: unchanged };
  }

  /* ---------- text parsing ---------- */

  // RFC 4180-ish CSV parser (quotes, commas and newlines inside quotes).
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    var rows = [], row = [], field = '', i = 0, q = false;
    while (i < text.length) {
      var ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"') { q = true; i++; continue; }
      if (ch === ',') { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += ch; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function csvEscape(v) {
    var s = v === null || v === undefined ? '' : String(v);
    // Guard against spreadsheet formula injection when opened in Excel/Sheets.
    if (/^[=@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  var EXPORT_COLUMNS = ['Date', 'Tournament', 'Market', 'Pick', 'Odds taken', 'Book', 'Link', 'Units', 'Result',
    'Closing odds', 'Profit (units)', 'Notes'];

  function exportCSV(picks) {
    var lines = [EXPORT_COLUMNS.join(',')];
    picks.forEach(function (p) {
      lines.push([p.date, p.tournament, p.market, p.pick, formatAmerican(p.odds), p.book, p.link, p.units,
        p.result === 'pending' ? '' : p.result, formatAmerican(p.closing),
        p.result === 'pending' ? '' : round(pickProfit(p), 2), p.notes].map(csvEscape).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  // Column names the importer tries for the player and the odds, best first. Shown in the import
  // summary so it is clear what was looked at.
  var PICK_COLUMNS = ['Pick', 'Player', 'Selection', 'Runner', 'Description detail', 'Bet'];
  var ODDS_COLUMNS = ['Odds taken', 'Odds', 'American Odds', 'Price', 'Decimal Odds', 'Line'];
  function colKey(h) { return norm(h).replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim(); }

  function headerIndex(header) {
    var idx = {}, pickRank = 99, oddsRank = 99;
    header.forEach(function (h, i) {
      var k = colKey(h);
      var pr = PICK_COLUMNS.map(colKey).indexOf(k), or = ODDS_COLUMNS.map(colKey).indexOf(k);
      if (k === 'date') idx.date = i;
      else if (k === 'tournament' || k === 'event') idx.tournament = i;
      else if (k === 'market' || k === 'bet type') idx.market = i;
      else if (pr >= 0) { if (pr < pickRank) { pickRank = pr; idx.pick = i; idx.pickHeader = String(h).trim(); } }
      else if (or >= 0) {
        if (or < oddsRank) { oddsRank = or; idx.odds = i; idx.oddsHeader = String(h).trim(); idx.oddsKind = k === 'decimal odds' ? 'decimal' : k === 'american odds' || k === 'odds taken' ? 'american' : 'any'; }
      }
      else if (k === 'book' || k === 'sportsbook') idx.book = i;
      else if (k === 'link' || k === 'url') idx.link = i;
      else if (k === 'units' || k === 'stake') idx.units = i;
      else if (k === 'result') idx.result = i;
      else if (k === 'closing odds' || k === 'closing' || k === 'close') idx.closing = i;
      else if (k === 'notes' || k === 'note') idx.notes = i;
      else if (k === 'profit units' || k === 'profit') idx.profit = i;
    });
    return idx;
  }

  function normDate(s) {
    s = String(s || '').trim();
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // M/D/YYYY
    if (m) return m[3] + '-' + pad(m[1]) + '-' + pad(m[2]);
    return s;
  }
  function pad(n) { return ('0' + n).slice(-2); }

  // Odds cell -> whole American odds or null. kind: 'american' | 'decimal' | 'any' (American first, then decimal).
  function importOdds(txt, kind) {
    var s = String(txt === null || txt === undefined ? '' : txt).trim();
    if (!s) return null;
    if (kind !== 'decimal') {
      var a = parseAmerican(s);
      if (a !== null) return Math.round(a);
      if (kind === 'american') return null;
    }
    return /^\d+(\.\d+)?$/.test(s) && parseFloat(s) > 1 ? decimalToAmerican(parseFloat(s)) : null;
  }

  // Rows (array of arrays with a header row first) in picks-log / GreenBook export format, or any
  // sportsbook CSV with a tournament/event column. A row with no player or odds is still imported
  // (pick '' / odds null) so the bet is never lost; flagImportGaps marks it.
  function picksFromTable(rows) {
    var errors = [], picks = [];
    if (!rows.length) return { picks: picks, errors: ['No rows found.'], columns: { pick: null, odds: null } };
    var idx = headerIndex(rows[0]);
    var columns = { pick: idx.pickHeader || null, odds: idx.oddsHeader || null };
    if (idx.tournament === undefined) {
      return { picks: picks, errors: ['Header row needs at least a Tournament (or Event) column.'], columns: columns };
    }
    var get = function (r, k) { return idx[k] === undefined ? '' : String(r[idx[k]] === undefined ? '' : r[idx[k]]).trim(); };
    rows.slice(1).forEach(function (r, n) {
      if (!r.some(function (c) { return String(c).trim(); })) return;
      var line = n + 2;
      var oddsTxt = get(r, 'odds'), closeTxt = get(r, 'closing');
      var odds = importOdds(oddsTxt, idx.oddsKind), closing = parseAmerican(closeTxt);
      if (oddsTxt && odds === null) errors.push('Row ' + line + ': odds "' + oddsTxt + '" not understood, left blank (flagged: missing odds).');
      if (closeTxt && closing === null) errors.push('Row ' + line + ': closing odds "' + closeTxt + '" not understood, left blank.');
      var result = normalizeResult(get(r, 'result'));
      if (result === null) { errors.push('Row ' + line + ': result "' + get(r, 'result') + '" not understood, set to pending.'); result = 'pending'; }
      var unitsTxt = get(r, 'units');
      var units = unitsTxt === '' ? 1 : parseFloat(unitsTxt);
      if (!(units > 0)) { errors.push('Row ' + line + ': units "' + unitsTxt + '" not understood, skipped.'); return; }
      // GreenBook's own export carries "Profit (units)"; keep it so imported old-sheet
      // results (dead heats, each-way) survive an export -> import round trip.
      var profit = num(get(r, 'profit'));
      picks.push(makePick({ date: normDate(get(r, 'date')), tournament: get(r, 'tournament'), market: get(r, 'market'),
        pick: get(r, 'pick'), odds: odds, book: get(r, 'book'), link: get(r, 'link'), units: units,
        result: result, closing: closing, notes: get(r, 'notes'), order: line,
        pl: result !== 'pending' && profit !== null ? profit : undefined }));
    });
    return { picks: picks, errors: errors, columns: columns };
  }

  /* ---------- BET99 / Amelco transaction export ----------
     Columns: ID, Description, Game Provider, Stake Time, Settlement Time, Stake, Payout, Status.
     Description is only the event or match name: there is NO player, market or odds column.
     Every row is imported with an empty pick and flagged, never given a fake "BET99 bet".
     The ID column (ticket number) is never read or stored. */
  var TX_COLUMNS = ['id', 'description', 'game provider', 'stake time', 'settlement time', 'stake', 'payout', 'status'];
  function looksLikeTransactionExport(rows) {
    if (!rows || !rows.length) return false;
    var keys = rows[0].map(colKey);
    var have = TX_COLUMNS.filter(function (c) { return keys.indexOf(c) >= 0; }).length;
    var idx = headerIndex(rows[0]);
    return have >= 6 && keys.indexOf('description') >= 0 && keys.indexOf('stake') >= 0 && keys.indexOf('payout') >= 0 &&
      idx.pick === undefined && idx.odds === undefined;
  }
  // Same unit rule as the rest of GreenBook: 1u = $100 from December 2026, $20 before (no FX).
  function unitMoneyFor(date) { return String(date || '') >= '2026-12-01' ? 100 : 20; }
  function txDate(s) {
    s = String(s || '').trim();
    var m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? m[3] + '-' + pad(m[1]) + '-' + pad(m[2]) : '';
  }
  function picksFromTransactions(rows) {
    var keys = rows[0].map(colKey), errors = [], picks = [];
    var at = function (r, k) { var i = keys.indexOf(k); return i < 0 ? '' : String(r[i] === undefined ? '' : r[i]).trim(); };
    rows.slice(1).forEach(function (r, n) {
      if (!r.some(function (c) { return String(c).trim(); })) return;
      var line = n + 2;
      var stake = num(at(r, 'stake')), payout = num(at(r, 'payout')) || 0;
      if (!(stake > 0)) { errors.push('Row ' + line + ': stake "' + at(r, 'stake') + '" not understood, skipped.'); return; }
      var date = txDate(at(r, 'stake time')) || txDate(at(r, 'settlement time'));
      var st = norm(at(r, 'status')), settled = !!at(r, 'settlement time');
      var result = /^(won|win|winner|w)$/.test(st) ? 'win' : /^(lost|loss|lose|l)$/.test(st) ? 'loss'
        : /^(void|voided|cancel+ed|refund(ed)?)$/.test(st) ? 'void' : /^push(ed)?$/.test(st) ? 'push'
        : /^(open|pending|unsettled|accepted|placed|running)$/.test(st) ? 'pending'
        : !settled ? 'pending' : payout > stake ? 'win' : payout === stake ? 'push' : 'loss';
      var money = unitMoneyFor(date);
      var f = { date: date, tournament: at(r, 'description').replace(/\s+20\d{2}$/, ''), market: 'Other', pick: '',
        odds: null, book: 'BET99', currency: 'CAD', units: round(stake / money, 4), result: result,
        stakeAmount: stake, payoutAmount: payout, marketLabel: 'Unknown (export had no market)', order: line,
        notes: 'BET99 export: CAD$' + stake.toFixed(2) + ' staked. No player or odds in the export.' };
      if (result === 'win' || result === 'loss' || result === 'push') f.pl = round((payout - stake) / money, 4);
      // A winner's payout gives the implied price (payout / stake), labelled "implied" in the app.
      if (result === 'win' && payout > stake) {
        f.impliedDecimal = round(payout / stake, 2); f.odds = decimalToAmerican(payout / stake); f.oddsSource = 'implied';
      }
      picks.push(makePick(f));
    });
    return { picks: picks, errors: errors, columns: { pick: null, odds: null }, transactionExport: true };
  }

  // Mark imported rows that are missing the player and/or odds: needsConfirm + gaps. Returns the counts.
  function flagImportGaps(picks) {
    (picks || []).forEach(function (p) {
      var g = pickGaps(p);
      if (g.length) { p.needsConfirm = true; p.gaps = g; }
    });
    return countGaps(picks);
  }

  // Plain-English lines for the import report. res = importText(...) result (after flagImportGaps).
  function importSummary(res) {
    var c = res.gaps || countGaps(res.picks), n = (res.picks || []).length, out = [];
    out.push(n + ' imported, ' + c.player + ' need' + (c.player === 1 ? 's' : '') + ' a player, ' + c.odds + ' need' + (c.odds === 1 ? 's' : '') + ' odds.');
    if (res.transactionExport) {
      out.push('This looks like a BET99 transaction export (ID, Description, Game Provider, Stake Time, Settlement Time, Stake, Payout, Status). ' +
        'This export has no player or odds, so every row needs filling in. Use the bet slip/history page for selections.');
    } else if (res.columns) {
      out.push(res.columns.pick ? 'Player read from the "' + res.columns.pick + '" column.' : 'No player column found (looked for: ' + PICK_COLUMNS.join(', ') + ').');
      out.push(res.columns.odds ? 'Odds read from the "' + res.columns.odds + '" column.' : 'No odds column found (looked for: ' + ODDS_COLUMNS.join(', ') + ').');
    }
    if (c.any) out.push('Rows missing a player or odds are flagged "Missing ..." and "Needs confirm". Filter Picks by "Missing pick data", tap a row, then Edit.');
    return out;
  }

  // Imported book rows that are the same bet as a row already in the book (same book, date within a day,
  // event, stake money and result) are not added again. Existing rows are never changed by this.
  function matchExistingBookRows(existing, incoming) {
    var pool = (existing || []).filter(function (p) { return typeof p.stakeAmount === 'number' && p.book; });
    var used = {}, remaining = [], already = [];
    function dayGap(a, b) { return Math.abs(Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5; }
    (incoming || []).forEach(function (q) {
      var hit = typeof q.stakeAmount !== 'number' ? null : pool.filter(function (p) {
        return !used[p.id] && norm(p.book) === norm(q.book) && eventSlug(p.tournament) === eventSlug(q.tournament) &&
          Math.abs(p.stakeAmount - q.stakeAmount) < 0.005 && p.result === q.result && p.date && q.date && dayGap(p.date, q.date) <= 1;
      })[0];
      if (hit) { used[hit.id] = 1; already.push({ incoming: q, existing: hit }); } else remaining.push(q);
    });
    return { remaining: remaining, already: already };
  }

  // Markdown table -> rows. Ignores the |---|---| separator line and text outside the table.
  function parseMarkdownTable(text) {
    var rows = [];
    String(text).split(/\r?\n/).forEach(function (line) {
      var t = line.trim();
      if (!/^\|.*\|$/.test(t)) return;
      var cells = t.slice(1, -1).split('|').map(function (c) { return c.trim(); });
      if (cells.every(function (c) { return /^:?-{2,}:?$/.test(c) || c === ''; }) && cells.some(function (c) { return c; })) return;
      rows.push(cells);
    });
    // If the table has no header row (just data rows like the sample), add the standard one.
    if (rows.length && headerIndex(rows[0]).pick === undefined) {
      rows.unshift(['Date', 'Tournament', 'Market', 'Pick', 'Odds taken', 'Book', 'Link', 'Units', 'Result', 'Closing odds']);
    }
    return rows;
  }

  /* ---------- Finn's old season sheets ----------
     Layout (each season sheet, or the sheet saved as CSV):
       title line   "<YEAR> Season +/- :", season $ total, ..., unit size ($20)
       event row    tournament name in column A, rest blank
       header row   Player | Bet Type | Odds | Units | Result | (+/-)   (optional OAD: <name> off to the right)
       bet rows     player, bet type, odds, units staked, units +/- (settled), dollars +/-
       totals row   blank player, totals
     Odds in those sheets are mostly DECIMAL (126 = 125/1 = +12500; 1.83 = -120); some older
     seasons use American with negatives. oddsMode: 'auto' | 'decimal' | 'american'. */

  function num(v) {
    if (typeof v === 'number') return v;
    var s = String(v === undefined || v === null ? '' : v).trim().replace(/[$,\s]/g, '');
    if (!s) return null;
    var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    s = s.replace(/[()+-]/g, '');
    if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
    return neg ? -parseFloat(s) : parseFloat(s);
  }

  function isLegacyHeader(r) {
    return r && norm(r[0]) === 'player' && norm(r[1]) === 'bet type' && norm(r[2]) === 'odds';
  }

  function looksLikeLegacy(rows) {
    return rows.some(isLegacyHeader);
  }

  function legacySeasonYear(rows, fallbackName) {
    for (var i = 0; i < Math.min(rows.length, 5); i++) {
      var m = String(rows[i][0] || '').match(/(20\d{2})\s*season/i);
      if (m) return m[1];
    }
    var f = String(fallbackName || '').match(/(20\d{2})/);
    return f ? f[1] : null;
  }

  // Odds written with a sign, optionally in brackets: "+2000", "-118", "(+2000)", "(+2000".
  var SIGNED_ODDS = /^\s*\(?\s*([+-]\s*\d+(?:\.\d+)?)\s*\)?\s*$/;

  // Decide per sheet by majority: signed/negative prices vote American; decimal-looking
  // prices (between 1 and 2, or with a fraction like 12.5) vote decimal. Ties -> decimal.
  function detectLegacyOddsMode(rows) {
    var am = 0, dec = 0, inBlock = false;
    rows.forEach(function (r) {
      if (isLegacyHeader(r)) { inBlock = true; return; }
      if (!inBlock || !r || !String(r[0] || '').trim()) return;
      var raw = r[2];
      if (typeof raw === 'string' && SIGNED_ODDS.test(raw)) { am++; return; }
      var n = num(raw);
      if (n === null) return;
      if (n < 0) am++;
      else if (n > 1 && (n < 2 || (n < 50 && n !== Math.floor(n)))) dec++;
    });
    return am > dec ? 'american' : 'decimal';
  }

  // Event name from the row above a header: "Name" in column A, or "EVENT:" | "Name".
  function legacyEventName(r) {
    var a = String((r || [])[0] || '').trim();
    if (/^event\s*:?$/i.test(a)) return String(r[1] || '').trim();
    if (/season/i.test(a)) return '';
    return a;
  }

  // mode 'american-auto' = a sheet DETECTED as American (auto mode). There, a bare positive
  // number (no +, no brackets) under 1000 or with a fraction is a decimal price that slipped
  // in (2023: 101 = 100/1 = +10000, 579.5 = +57850). Forcing 'american' keeps 126 = +126.
  function legacyOddsToAmerican(raw, mode) {
    var sm = typeof raw === 'string' && raw.match(SIGNED_ODDS);
    if (sm) return parseAmerican(sm[1].replace(/\s+/g, '')); // explicit sign = American
    var n = num(raw);
    if (n === null) return null;
    if (mode === 'american-auto') {
      if (n < 0) return n <= -100 ? n : null;
      return n >= 1000 && n === Math.floor(n) ? n : decimalToAmerican(n);
    }
    if (mode === 'american') return n < 0 ? (n <= -100 ? n : null) : (n >= 100 ? n : decimalToAmerican(n));
    // decimal
    if (n < 0) return n <= -100 ? n : null;
    return decimalToAmerican(n);
  }

  // Name fixes for the old sheets (same table as tests/bundle-fixes.json; a test keeps them equal).
  var PICK_FIXES = [
    { year: '2024', tournament: '3M Open', pattern: '^Jhonny\\s+"[^"]*"\\s+Vegas$', pick: 'Jhonny Vegas' }
  ];
  function fixPickName(name, year, tournament, fixes) {
    for (var i = 0; i < (fixes || []).length; i++) {
      var f = fixes[i];
      if (f.year && String(f.year) !== String(year)) continue;
      if (f.tournament && norm(f.tournament) !== norm(tournament)) continue;
      if (new RegExp(f.pattern, 'i').test(String(name))) return f.pick;
    }
    return name;
  }

  function picksFromLegacy(rows, opts) {
    opts = opts || {};
    var year = opts.year || legacySeasonYear(rows, opts.name);
    var errors = [], picks = [];
    if (!year) { errors.push('Could not tell the season year; using ' + (opts.defaultYear || new Date().getFullYear()) + '.'); year = String(opts.defaultYear || new Date().getFullYear()); }
    var forced = opts.oddsMode && opts.oddsMode !== 'auto';
    var mode = forced ? opts.oddsMode : detectLegacyOddsMode(rows);
    var oddsMode = !forced && mode === 'american' ? 'american-auto' : mode;
    var event = '', inBlock = false;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || [];
      var a = String(r[0] === undefined ? '' : r[0]).trim();
      if (isLegacyHeader(r)) {
        // event name = closest non-empty column-A row above the header
        for (var j = i - 1; j >= 0; j--) {
          if (String((rows[j] || [])[0] || '').trim()) { event = legacyEventName(rows[j]); break; }
        }
        inBlock = true; continue;
      }
      if (!inBlock || !a) continue;
      // "EVENT:" label rows sometimes carry the previous event's subtotal in Units/Result; not a bet.
      if (/^event\s*:?$/i.test(a)) continue;
      var units = num(r[3]);
      if (units === null || units <= 0) continue; // event name rows / notes, not a bet
      var odds = legacyOddsToAmerican(r[2], oddsMode);
      var resRaw = r[4], plUnits = num(resRaw);
      var result = 'pending';
      if (plUnits !== null) result = plUnits > 0 ? 'win' : plUnits < 0 ? 'loss' : 'push';
      if (odds === null && String(r[2] || '').trim()) errors.push(event + ' / row ' + (i + 1) + ': odds "' + r[2] + '" not understood, left blank.');
      var rawMarket = String(r[1] || '').trim();
      var market = normalizeMarket(rawMarket);
      picks.push(makePick({
        date: year + '-01-01', tournament: event || 'Unknown event', market: market,
        pick: fixPickName(a, year, event, opts.fixes || PICK_FIXES),
        odds: odds, units: units, result: result,
        pl: plUnits === null ? undefined : plUnits,
        notes: 'Imported from ' + year + ' sheet' + (rawMarket && rawMarket !== market ? '; bet type: ' + rawMarket : ''),
        order: i + 1
      }));
    }
    return { picks: picks, errors: errors, year: year, oddsMode: mode };
  }

  /* ---------- top-level text import ---------- */

  // Detects the format of a text file and returns { format, picks, errors }.
  function importText(text, opts) {
    opts = opts || {};
    var trimmed = String(text).replace(/^﻿/, '');
    var name = String(opts.name || '');
    var isMd = /\.(md|markdown|txt)$/i.test(name) ||
      (!/\.csv$/i.test(name) && /^\s*\|.*\|.*\|\s*$/m.test(trimmed) && !/^[^|\n]*,[^|\n]*,/.test(trimmed.split('\n')[0]));
    var res;
    if (isMd) {
      res = picksFromTable(parseMarkdownTable(trimmed));
      res.format = 'picks-log markdown';
    } else {
      var rows = parseCSV(trimmed);
      if (looksLikeLegacy(rows)) {
        res = picksFromLegacy(rows, opts);
        res.format = 'old season sheet (' + res.year + ', odds read as ' + res.oddsMode + ')';
        res.columns = { pick: 'Player', odds: 'Odds' };
      } else if (looksLikeTransactionExport(rows)) {
        res = picksFromTransactions(rows);
        res.format = 'BET99 transaction export';
      } else {
        res = picksFromTable(rows);
        res.format = 'GreenBook CSV';
      }
    }
    // Every imported row is checked with the one shared rule (pickGaps).
    res.gaps = flagImportGaps(res.picks);
    return res;
  }

  /* ---------- weekly card caption ---------- */

  function caption(title, picks, view) {
    var foot = '19+. Gamble responsibly.';
    var head = title + ' card';
    var lines = picks.map(function (p) {
      return p.pick + ' ' + p.market + ' ' + formatOdds(p.odds, view || 'american') + ' (' + fmtUnits(p.units) + ')';
    });
    var out, shown = lines.length;
    do {
      var body = lines.slice(0, shown);
      if (shown < lines.length) body.push('+' + (lines.length - shown) + ' more');
      out = head + '\n\n' + body.join('\n') + '\n\n' + foot;
      shown--;
    } while (out.length > 280 && shown > 0);
    return out;
  }

  function fmtUnits(u) { if (u === null) return '–'; return round(Number(u) || 0, 2) + 'u'; }

  // Fresh, independent copy of the bundled history (window.GREENBOOK_BUNDLED). Never hand out
  // the bundle itself: edits to the copy must not touch it, so Reset always restores the original.
  function bundledCopy(bundle) {
    return Array.isArray(bundle) ? JSON.parse(JSON.stringify(bundle)) : [];
  }

  /* ---------- players / headshots ---------- */

  // Same normalisation as tools/build-player-map.js (keys of window.GREENBOOK_PLAYERS).
  var FOLD = { 'ø': 'o', 'Ø': 'o', 'æ': 'ae', 'Æ': 'ae', 'å': 'a', 'Å': 'a', 'ß': 'ss', 'ð': 'd', 'þ': 'th', 'ł': 'l', 'đ': 'd' };
  function normName(s) {
    return String(s || '').replace(/[øØæÆåÅßðþłđ]/g, function (c) { return FOLD[c]; })
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\b(jr|sr|ii|iii|lll)\b/g, '').replace(/\s+/g, ' ').trim();
  }

  // Player names inside one pick: "A / B", "A + B", "A & B", "A and B"; text in brackets ignored.
  function pickParts(pick) {
    return String(pick || '').replace(/\(.*?\)/g, ' ').replace(/\([^)]*$/, ' ')
      .split(/\s*(?:\+|\/|&|\band\b)\s*/i).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // PGA Tour ids for the players in a pick (in order, no duplicates). map = window.GREENBOOK_PLAYERS.
  function playerIds(pick, map) {
    map = map || (typeof self !== 'undefined' && self.GREENBOOK_PLAYERS) || null;
    if (!map) return [];
    var players = map.players || {}, last = map.lastNames || {}, out = [];
    pickParts(pick).forEach(function (part) {
      var k = normName(part), hit = players[k] && players[k].id;
      if (!hit && k && k.indexOf(' ') < 0) hit = last[k];
      if (hit && out.indexOf(String(hit)) < 0) out.push(String(hit));
    });
    return out;
  }

  function initials(name) {
    var parts = normName(pickParts(name)[0] || name).split(' ').filter(Boolean);
    if (!parts.length) return '?';
    var s = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
    return s.toUpperCase();
  }

  // Deterministic palette slot for an initials tile.
  function nameHue(name, n) {
    var h = 0, s = normName(name);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % (n || 6);
  }

  function headshotUrl(id, size) {
    if (!/^\d+$/.test(String(id || ''))) return '';
    var z = Math.round(Number(size) || 160);
    return 'https://pga-tour-res.cloudinary.com/image/upload/c_thumb,g_face,w_' + z + ',h_' + z +
      ',z_0.7,f_auto,q_auto/headshots_' + id + '.png';
  }

  /* ---------- tours ---------- */

  var TOURS = ['PGA Tour', 'DP World Tour', 'LIV', 'Other'];

  // rules = window.GREENBOOK_TOURS ([{tour, match:[substring | '/regex/']}], .byEvent = {name: tour})
  function tourOf(eventName, rules) {
    var name = norm(eventName).replace(/[’`]/g, "'");
    if (!rules) return 'Other';
    var by = rules.byEvent || {};
    for (var k in by) if (Object.prototype.hasOwnProperty.call(by, k) && norm(k) === name) return by[k];
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i], m = r.match || [];
      for (var j = 0; j < m.length; j++) {
        var pat = String(m[j]), rx = pat.match(/^\/(.*)\/([a-z]*)$/);
        if (rx ? new RegExp(rx[1], rx[2].indexOf('i') < 0 ? rx[2] + 'i' : rx[2]).test(name) : name.indexOf(norm(pat)) >= 0) {
          return TOURS.indexOf(r.tour) >= 0 ? r.tour : 'Other';
        }
      }
    }
    return 'Other';
  }

  // A pick's tour: its own `tour` field (X-card backfill) wins, else the event-name map.
  function pickTour(p, rules) {
    if (p && p.tour && TOURS.indexOf(p.tour) >= 0) return p.tour;
    return tourOf(p && p.tournament, rules);
  }

  /* ---------- current event ---------- */

  // events: GB.events(...) output (already date desc, order asc). thisWeek: {name,start,end} or null.
  // Returns { event, thisWeek, thisWeekHasPicks }.
  function currentEvent(evs, thisWeek, today) {
    today = today || new Date().toISOString().slice(0, 10);
    var tw = thisWeek && thisWeek.name ? thisWeek : null;
    if (tw) {
      var twYear = String(tw.start || today).slice(0, 4);
      var hit = evs.filter(function (e) { return norm(e.tournament) === norm(tw.name) && String(e.date || '').slice(0, 4) === twYear; })[0];
      if (hit) return { event: hit, thisWeek: tw, thisWeekHasPicks: true };
    }
    // an event whose window (date .. date+6 days) contains today
    var live = evs.filter(function (e) {
      if (!e.date || /-01-01$/.test(e.date)) return false;
      var end = new Date(e.date + 'T12:00:00Z'); end.setUTCDate(end.getUTCDate() + 6);
      return e.date <= today && today <= end.toISOString().slice(0, 10);
    })[0];
    return { event: live || evs[0] || null, thisWeek: tw, thisWeekHasPicks: false };
  }

  /* ---------- stats ---------- */

  function groupSummary(picks, keyFn, order) {
    var g = {};
    picks.forEach(function (p) { var k = keyFn(p); (g[k] = g[k] || []).push(p); });
    var keys = Object.keys(g);
    if (order) keys.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
    return keys.map(function (k) { return { key: k, summary: summarize(g[k]) }; });
  }

  var ODDS_BANDS = ['< +1000', '+1000 to +3000', '+3000 to +7500', '+7500 to +15000', '> +15000', 'No odds'];
  function oddsBand(a) {
    if (a === null || a === undefined || !isFinite(a)) return 'No odds';
    if (a < 1000) return ODDS_BANDS[0];
    if (a <= 3000) return ODDS_BANDS[1];
    if (a <= 7500) return ODDS_BANDS[2];
    if (a <= 15000) return ODDS_BANDS[3];
    return ODDS_BANDS[4];
  }

  // Players by profit (settled bets, at least minBets). Multi-player picks count as their own name.
  function playerTable(picks, minBets) {
    var g = {};
    picks.forEach(function (p) {
      // Anonymous book rows (BET99 with no player name, truncated screenshot names)
      // must not appear as a fake player or get mixed into a real player's totals.
      // Same rule as pickGaps 'player' (placeholders like "TBD" / "Unknown" stay out too).
      if (isMissingPlayer(p.pick) || isTruncatedPick(p)) return;
      var k = normName(p.pick); if (!k) return;
      (g[k] = g[k] || { name: p.pick, picks: [] }).picks.push(p);
    });
    return Object.keys(g).map(function (k) { return { key: g[k].name, summary: summarize(g[k].picks) }; })
      .filter(function (r) { return r.summary.settled >= (minBets || 3); });
  }

  // Season header numbers for a set of picks.
  function seasonSummary(picks) {
    var s = summarize(picks), evs = events(picks), best = null;
    evs.forEach(function (e) { if (e.summary.settled && (!best || e.summary.profit > best.summary.profit)) best = e; });
    s.events = evs.length;
    s.best = best ? { tournament: best.tournament, date: best.date, profit: best.summary.profit } : null;
    s.winRate = s.settled ? s.wins / s.settled : null;
    return s;
  }

  /* ---------- merging the shipped data into a saved book ---------- */

  // saved: picks in localStorage. bundle/backfill: shipped arrays. Adds bundled picks with new ids,
  // applies odds corrections to untouched saved copies, and adds/refreshes x-estimate picks
  // (removes them all when includeEstimates is false). Never overwrites a saved edit of a sheet pick.
  // Real book rows (opts.real: BET99, BetOnline, and later Sports Interaction) are always included.
  // An x-estimate is dropped only when a real row matches that pick (same event, and same player
  // when the book shows one; anonymous BET99 rows match by stake/odds closeness). Unmatched
  // estimates are kept. Real bets that were not on the X card are added.
  function eventSlug(name) {
    return norm(String(name || '').replace(/\b20\d{2}\b/g, ' ')).replace(/^(the)\s+/, '');
  }

  function namesLikelySame(a, b) {
    var na = normName(a), nb = normName(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    var pa = na.split(' ').filter(Boolean), pb = nb.split(' ').filter(Boolean);
    if (!pa.length || !pb.length) return false;
    if (pa[pa.length - 1] !== pb[pb.length - 1]) return false;
    var fa = firstNameCanon(pa[0]), fb = firstNameCanon(pb[0]);
    return fa === fb || fa.indexOf(fb) === 0 || fb.indexOf(fa) === 0;
  }
  // Dave is not a prefix of David (unlike Cam/Cameron), so map a few short names.
  function firstNameCanon(n) {
    var map = { dave: 'david', kris: 'kristoffer' };
    return map[n] || n;
  }

  function isTruncatedPick(p) {
    var raw = String((p && p.pick) || '');
    return raw.indexOf('\u2026') >= 0 || /\.\.\.\s*$/.test(raw);
  }
  function isAnonymousPick(p) {
    // normName strips digits, so "BET99 bet" becomes "bet bet".
    var raw = String((p && p.pick) || '').trim();
    if (isTruncatedPick(p)) return true;
    var n = normName(raw);
    if (!n) return true;
    if (/^bet\s*99\s*bet$/i.test(raw) || n === 'bet bet' || n === 'bet99 bet') return true;
    if (/^betonline\s*bet$/i.test(raw) || n === 'betonline bet') return true;
    return false;
  }

  /* ---------- missing pick data (the ONE rule for "no player" / "no odds") ----------
     Used by the app (pills, filter, banner, edit dialog), the importer and the /api/bets
     overlay, so a bet can never silently become "BET99 bet" / OTHER again. */
  var PLACEHOLDER_PLAYERS = ['unknown', 'unknown player', 'tbd', 'tba', 'n/a', 'na', 'none', 'null', 'bet', 'bet99 bet',
    'betonline bet', 'player', 'pick', 'selection', '?'];
  // True when a player name is empty, a placeholder ("Unknown", "TBD", "N/A", "-", "BET99 bet"...),
  // anonymous or truncated ("Tom K…").
  function isMissingPlayer(name) {
    var raw = String(name === null || name === undefined ? '' : name).trim();
    if (!raw || /^[-–—?.\s_]+$/.test(raw)) return true;
    if (PLACEHOLDER_PLAYERS.indexOf(raw.toLowerCase().replace(/\s+/g, ' ')) >= 0) return true;
    return isAnonymousPick({ pick: raw });
  }
  // A usable price: American (+2000, -118, EVEN) or decimal above 1 (3.5, "26.0").
  function oddsValue(o) {
    if (o === null || o === undefined || o === '') return null;
    if (typeof o === 'number') {
      if (!isFinite(o) || o === 0) return null;
      if (Math.abs(o) >= 100) return o;
      return o > 1 ? decimalToAmerican(o) : null;
    }
    var a = parseAmerican(o);
    if (a !== null) return a;
    var s = String(o).trim();
    return /^\d+(\.\d+)?$/.test(s) && parseFloat(s) > 1 ? decimalToAmerican(parseFloat(s)) : null;
  }
  // What is missing on a pick: a subset of ['player', 'odds'] (empty array = nothing missing).
  // Implied odds (BET99 winners: payout / stake) count as present; see oddsAreImplied.
  function pickGaps(p) {
    var g = [];
    if (!p) return ['player', 'odds'];
    if (isMissingPlayer(p.pick) || isTruncatedPick(p)) g.push('player');
    if (oddsValue(p.odds) === null) g.push('odds');
    return g;
  }
  function hasPickGaps(p) { return pickGaps(p).length > 0; }
  function oddsAreImplied(p) { return !!p && p.oddsSource === 'implied' && oddsValue(p.odds) !== null; }
  // "Missing player" / "Missing odds" / "Missing player + odds" (or '' when nothing is missing).
  function gapText(gaps) {
    var g = gaps || [];
    var pl = g.indexOf('player') >= 0, od = g.indexOf('odds') >= 0;
    return pl && od ? 'Missing player + odds' : pl ? 'Missing player' : od ? 'Missing odds' : '';
  }
  // Counts for a list: { player, odds, both, any }.
  function countGaps(picks) {
    var c = { player: 0, odds: 0, both: 0, any: 0 };
    (picks || []).forEach(function (p) {
      var g = pickGaps(p), pl = g.indexOf('player') >= 0, od = g.indexOf('odds') >= 0;
      if (pl) c.player++;
      if (od) c.odds++;
      if (pl && od) c.both++;
      if (pl || od) c.any++;
    });
    return c;
  }

  function marketFamily(p) {
    var m = String((p && (p.marketLabel || p.market)) || '').toLowerCase();
    if (/first-round|1st round|^frl\b/.test(m)) return 'frl';
    if (/top\s*10/.test(m)) return 'top10';
    if (/top\s*5/.test(m)) return 'top5';
    if (/w\/o|without/.test(m)) return 'wo';
    if (/after r|live outright/.test(m)) return 'live';
    return 'outright';
  }

  // Real book row that should replace this x-estimate, or null. `used` is a map of already-matched real ids.
  function matchRealToEstimate(est, reals, used) {
    used = used || {};
    var slug = eventSlug(est.tournament);
    var fam = marketFamily(est);
    var cands = (reals || []).filter(function (r) {
      return r && !used[r.id] && eventSlug(r.tournament) === slug && marketFamily(r) === fam;
    });
    if (!cands.length) return null;
    var named = cands.filter(function (r) { return !isAnonymousPick(r) && namesLikelySame(est.pick, r.pick); });
    if (!named.length) return null;
    var same = named.filter(function (r) { return r.result === est.result; });
    var pool = same.length ? same : named;
    pool.sort(function (a, b) { return Math.abs((a.units || 0) - (est.units || 0)) - Math.abs((b.units || 0) - (est.units || 0)); });
    return pool[0];
  }

  function asAmericanOdds(o) {
    var n = Number(o);
    if (!n || !isFinite(n)) return 0;
    // BET99 winners store implied American; a raw decimal under 100 is converted.
    if (Math.abs(n) < 100) return decimalToAmerican(n) || 0;
    return n;
  }
  function oddsClose(a, b, loose) {
    if (!a || !b) return false;
    var da = Math.abs(asAmericanOdds(a)), db = Math.abs(asAmericanOdds(b));
    if (!da || !db) return false;
    var ratio = Math.max(da, db) / Math.min(da, db);
    return ratio <= (loose ? 1.15 : 1.03);
  }
  function unitsClose(a, b, loose) {
    var ea = Number(a) || 0, eb = Number(b) || 0;
    if (ea <= 0 || eb <= 0) return false;
    var abs = Math.abs(ea - eb);
    var ratio = Math.max(ea, eb) / Math.min(ea, eb);
    // Loose: both a modest absolute gap and a close ratio, so 0.1u vs 0.2u is not a match.
    if (loose) return abs <= 0.15 && ratio <= 1.25;
    return abs <= 0.05 && ratio <= 1.10;
  }

  // Unique 1-1 matches of anonymous BET99 rows to leftover X-card estimates.
  // Winners (implied odds): odds must be close; units are a tie-break only.
  // Losers (no odds): units must be close. Assign only when a row has a single
  // candidate and that estimate is not also a candidate for another row.
  function inferAnonymousPlayers(estimates, reals, usedReal) {
    usedReal = usedReal || {};
    var anons = (reals || []).filter(function (r) {
      return r && !usedReal[r.id] && isAnonymousPick(r) && !isTruncatedPick(r);
    });
    var ests = estimates || [];
    function candidates(row) {
      var slug = eventSlug(row.tournament);
      return ests.filter(function (e) {
        if (eventSlug(e.tournament) !== slug) return false;
        if (e.result !== row.result) return false;
        if (marketFamily(e) !== 'outright') return false;
        if (row.odds) return oddsClose(row.odds, e.odds, true);
        return unitsClose(row.units, e.units, true);
      });
    }
    var unique = [];
    anons.forEach(function (row) {
      var c = candidates(row);
      if (c.length === 1) unique.push({ row: row, est: c[0] });
    });
    var estCount = {};
    unique.forEach(function (x) { estCount[x.est.id] = (estCount[x.est.id] || 0) + 1; });
    var assigned = {};
    unique.forEach(function (x) {
      if (estCount[x.est.id] !== 1) return; // two BET99 rows claimed the same estimate
      var exact = x.row.odds
        ? oddsClose(x.row.odds, x.est.odds, false)
        : unitsClose(x.row.units, x.est.units, false);
      assigned[x.row.id] = {
        pick: x.est.pick,
        from: x.est.id,
        quality: exact ? 'exact' : 'inferred'
      };
    });
    return assigned;
  }

  var REAL_SOURCES = { bet99: 1, betonline: 1, 'sports-interaction': 1 };

  function mergeShipped(saved, bundle, backfill, opts) {
    opts = opts || {};
    var real = opts.real || [];
    var out = [], ids = {}, added = 0, corrected = 0, estimates = 0, realsAdded = 0, estimatesReplaced = 0;
    var corr = {};
    (opts.corrections || []).forEach(function (c) { corr[c.id] = c.odds; });
    (saved || []).forEach(function (p) {
      if (p.source === 'x-estimate') return; // re-added fresh below
      if (REAL_SOURCES[p.source]) return; // re-added fresh below
      if (p.fromEstimate) ids[p.fromEstimate] = 1;
      var c = corr[p.id];
      if (c && p.odds === c[0]) { p.odds = c[1]; corrected++; }
      ids[p.id] = 1; out.push(p);
    });
    (bundle || []).forEach(function (p) {
      if (ids[p.id]) return;
      ids[p.id] = 1; out.push(JSON.parse(JSON.stringify(p))); added++;
    });
    real.forEach(function (p) {
      if (ids[p.id]) return;
      ids[p.id] = 1; out.push(JSON.parse(JSON.stringify(p))); realsAdded++;
    });
    var used = {}, usedEst = {}, exactResolved = 0, inferredResolved = 0;
    (backfill || []).forEach(function (p) {
      var hit = matchRealToEstimate(p, real, used);
      if (hit && !isAnonymousPick(hit)) {
        used[hit.id] = 1;
        usedEst[p.id] = 1;
        if (opts.includeEstimates !== false) estimatesReplaced++;
      }
    });
    var inferred = inferAnonymousPlayers((backfill || []).filter(function (p) { return !usedEst[p.id]; }), real, used);
    out.forEach(function (row) {
      var inf = inferred[row.id];
      if (!inf) return;
      used[row.id] = 1;
      usedEst[inf.from] = 1;
      row.originalPick = row.originalPick || row.pick;
      row.pick = inf.pick;
      row.resolvedFrom = inf.from;
      row.resolvedHow = inf.quality; // 'exact' or 'inferred'
      row.inferred = true;
      if (inf.quality === 'exact') exactResolved++;
      else inferredResolved++;
      if (opts.includeEstimates !== false) estimatesReplaced++;
    });
    if (opts.includeEstimates !== false) {
      (backfill || []).forEach(function (p) {
        if (ids[p.id] || usedEst[p.id]) return;
        ids[p.id] = 1; out.push(JSON.parse(JSON.stringify(p))); estimates++;
      });
    }
    return { picks: out, added: added, corrected: corrected, estimates: estimates, real: realsAdded, estimatesReplaced: estimatesReplaced, exactResolved: exactResolved, inferredResolved: inferredResolved };
  }

  function resultsEventKey(p) {
    return (p.date || '').slice(0, 4) + '|' + norm(p.tournament);
  }
  function lookupResult(p, results) {
    results = results || (typeof self !== 'undefined' && self.GREENBOOK_RESULTS) || null;
    if (!p || !results || !results.events) return null;
    var ev = results.events[resultsEventKey(p)];
    if (!ev || !ev.players) return null;
    var names = pickParts(p.pick);
    if (!names.length) names = [p.pick];
    var hits = [];
    names.forEach(function (n) {
      var k = normName(n);
      var rec = ev.players[k];
      if (rec) { hits.push(rec); return; }
      var keys = Object.keys(ev.players);
      var found = keys.filter(function (pk) { return namesLikelySame(n, pk) || namesLikelySame(k, pk); });
      if (found.length === 1) hits.push(ev.players[found[0]]);
    });
    if (!hits.length) return null;
    return hits.length === 1 ? hits[0] : { finish: hits.map(function (h) { return h.finish; }).join(' / '), multi: hits };
  }
  function attachResults(picks, results) {
    (picks || []).forEach(function (p) {
      if (isAnonymousPick(p) || isTruncatedPick(p)) return;
      var rec = lookupResult(p, results);
      if (!rec) return;
      if (rec.finish && (p.finish === undefined || p.finish === null || p.finish === '')) p.finish = rec.finish;
      if (rec.sg !== undefined && rec.sg !== null && p.sg === undefined) p.sg = rec.sg;
      if (rec.sgOtt !== undefined && rec.sgOtt !== null && p.sgOtt === undefined) p.sgOtt = rec.sgOtt;
      if (rec.sgApp !== undefined && rec.sgApp !== null && p.sgApp === undefined) p.sgApp = rec.sgApp;
      if (rec.sgArg !== undefined && rec.sgArg !== null && p.sgArg === undefined) p.sgArg = rec.sgArg;
      if (rec.sgPut !== undefined && rec.sgPut !== null && p.sgPut === undefined) p.sgPut = rec.sgPut;
      p.resultMeta = rec;
    });
    return picks;
  }
  function formatSg(n) {
    if (n === undefined || n === null || n === '') return '';
    var x = Number(n);
    if (!isFinite(x)) return '';
    var s = (x >= 0 ? '+' : '') + x.toFixed(2);
    return s.replace(/(\.\d)0$/, '$1').replace(/\.00$/, '');
  }
  function formatSgLine(p) {
    if (!p) return '';
    var total = formatSg(p.sg);
    if (!total) return '';
    var bits = [];
    if (p.sgOtt !== undefined && p.sgOtt !== null) bits.push('OTT ' + formatSg(p.sgOtt));
    if (p.sgApp !== undefined && p.sgApp !== null) bits.push('APP ' + formatSg(p.sgApp));
    if (p.sgArg !== undefined && p.sgArg !== null) bits.push('ARG ' + formatSg(p.sgArg));
    if (p.sgPut !== undefined && p.sgPut !== null) bits.push('PUT ' + formatSg(p.sgPut));
    return bits.length ? total + ' (' + bits.join(' · ') + ')' : total;
  }

  return {
    TOURS: TOURS, ODDS_BANDS: ODDS_BANDS, PICK_FIXES: PICK_FIXES,
    normName: normName, pickParts: pickParts, playerIds: playerIds, initials: initials, nameHue: nameHue,
    headshotUrl: headshotUrl, tourOf: tourOf, pickTour: pickTour, currentEvent: currentEvent,
    groupSummary: groupSummary, oddsBand: oddsBand, playerTable: playerTable, seasonSummary: seasonSummary,
    mergeShipped: mergeShipped, eventSlug: eventSlug, namesLikelySame: namesLikelySame,
    isAnonymousPick: isAnonymousPick, isTruncatedPick: isTruncatedPick,
    isMissingPlayer: isMissingPlayer, oddsValue: oddsValue, pickGaps: pickGaps, hasPickGaps: hasPickGaps,
    oddsAreImplied: oddsAreImplied, gapText: gapText, countGaps: countGaps, marketFamily: marketFamily, matchRealToEstimate: matchRealToEstimate, inferAnonymousPlayers: inferAnonymousPlayers,
    fixPickName: fixPickName,
    MARKETS: MARKETS, RESULTS: RESULTS, EXPORT_COLUMNS: EXPORT_COLUMNS,
    parseAmerican: parseAmerican, americanToDecimal: americanToDecimal, americanToImplied: americanToImplied,
    decimalToAmerican: decimalToAmerican, formatAmerican: formatAmerican, formatOdds: formatOdds,
    pickProfit: pickProfit, hasNoStake: hasNoStake, pickCLV: pickCLV, summarize: summarize, byMarket: byMarket, events: events,
    normalizeMarket: normalizeMarket, normalizeResult: normalizeResult, pickKey: pickKey, makePick: makePick,
    mergePicks: mergePicks, parseCSV: parseCSV, exportCSV: exportCSV, parseMarkdownTable: parseMarkdownTable,
    picksFromTable: picksFromTable, picksFromLegacy: picksFromLegacy, looksLikeLegacy: looksLikeLegacy,
    detectLegacyOddsMode: detectLegacyOddsMode, legacyOddsToAmerican: legacyOddsToAmerican,
    importText: importText, importOdds: importOdds, looksLikeTransactionExport: looksLikeTransactionExport,
    picksFromTransactions: picksFromTransactions, flagImportGaps: flagImportGaps, importSummary: importSummary,
    matchExistingBookRows: matchExistingBookRows, PICK_COLUMNS: PICK_COLUMNS, ODDS_COLUMNS: ODDS_COLUMNS, caption: caption, fmtUnits: fmtUnits, round: round, norm: norm, num: num,

    bundledCopy: bundledCopy,
    resultsEventKey: resultsEventKey, lookupResult: lookupResult, attachResults: attachResults,
    formatSg: formatSg, formatSgLine: formatSgLine
  };
});
