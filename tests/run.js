// Plain-node tests for GreenBook's logic. No network, no packages.
// Run from the repo folder:  node tests/run.js
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const GB = require('../public/js/core.js');
const X = require('../public/js/xlsx.js');

const S = (f) => path.join(__dirname, '..', 'samples', f);
let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: got ${a}, want ${b}`);

/* ---------- odds ---------- */
test('American odds parse (with and without +, EVEN, junk)', () => {
  assert.strictEqual(GB.parseAmerican('+2000'), 2000);
  assert.strictEqual(GB.parseAmerican('2000'), 2000);
  assert.strictEqual(GB.parseAmerican('-118'), -118);
  assert.strictEqual(GB.parseAmerican('EVEN'), 100);
  assert.strictEqual(GB.parseAmerican('50'), null);
  assert.strictEqual(GB.parseAmerican('abc'), null);
  assert.strictEqual(GB.parseAmerican(''), null);
});
test('odds conversions', () => {
  near(GB.americanToDecimal(2000), 21, 'dec +2000');
  near(GB.americanToDecimal(-118), 1 + 100 / 118, 'dec -118');
  near(GB.americanToImplied(2000), 100 / 2100, 'imp +2000');
  near(GB.americanToImplied(-118), 118 / 218, 'imp -118');
  assert.strictEqual(GB.decimalToAmerican(126), 12500);
  assert.strictEqual(GB.decimalToAmerican(1.83), -120);
  assert.strictEqual(GB.decimalToAmerican(2.5), 150);
  assert.strictEqual(GB.formatOdds(2000, 'decimal'), '21.00');
  assert.strictEqual(GB.formatOdds(-118, 'implied'), '54.1%');
  assert.strictEqual(GB.formatOdds(2000, 'american'), '+2000');
});

/* ---------- profit / ROI ---------- */
test('profit per result: win, loss, push, void, pending', () => {
  const p = (result, odds, units) => GB.makePick({ tournament: 't', pick: 'x', odds, units, result });
  near(GB.pickProfit(p('win', 2000, 1)), 20, 'win +2000 1u');
  near(GB.pickProfit(p('win', -118, 2)), 200 / 118, 'win -118 2u');
  near(GB.pickProfit(p('loss', 2000, 0.5)), -0.5, 'loss');
  near(GB.pickProfit(p('push', 105, 2)), 0, 'push');
  near(GB.pickProfit(p('void', 105, 2)), 0, 'void');
  near(GB.pickProfit(p('pending', 105, 2)), 0, 'pending');
});

/* ---------- picks-log import ---------- */
const md = fs.readFileSync(S('picks-log.md'), 'utf8');
test('picks-log.md: all 6 rows import, second import adds nothing', () => {
  const r = GB.importText(md);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.picks.length, 6);
  let m = GB.mergePicks([], r.picks);
  assert.strictEqual(m.added, 6);
  m = GB.mergePicks(m.picks, GB.importText(md).picks);
  assert.strictEqual(m.added, 0);
  assert.strictEqual(m.unchanged, 6);
  assert.strictEqual(m.picks.length, 6);
  const mk = r.picks.map((p) => p.market);
  assert.deepStrictEqual(mk, ['Outright', 'Top 10', '72-hole matchup', 'Top 20', 'Outright', 'Top 10']);
});
test('hand check: ROI on sample (win, loss, push, loss)', () => {
  // win +2500 1u = +25 ; loss -118 1u = -1 ; push 2u = 0 ; loss 1u = -1  => +23 on 5u staked
  const s = GB.summarize(GB.importText(md).picks);
  near(s.profit, 23, 'profit');
  near(s.staked, 5, 'staked');
  near(s.roi, 4.6, 'roi (460%)');
  assert.strictEqual(s.wins + '-' + s.losses + '-' + s.pushes, '1-2-1');
  assert.strictEqual(s.pending, 2);
});
test('hand check: CLV on two examples', () => {
  const picks = GB.importText(md).picks;
  // +2500 taken, +2000 close: 1/21 - 1/26 = 0.0091575 pts ; relative 26/21 - 1 = 23.81%
  const a = GB.pickCLV(picks[0]);
  near(a.points, 1 / 21 - 1 / 26, 'clv pts A'); near(a.points, 0.0091575, 'clv pts A ~', 1e-6);
  near(a.relative, 0.238095, 'clv rel A', 1e-6);
  // -118 taken, -140 close: 140/240 - 118/218 = 0.042049 pts ; relative 7.77%
  const b = GB.pickCLV(picks[1]);
  near(b.points, 0.042049, 'clv pts B', 1e-6);
  near(b.relative, 0.077684, 'clv rel B', 1e-6);
  assert.strictEqual(GB.pickCLV(picks[2]), null, 'no closing odds -> n/a');
  const s = GB.summarize(picks);
  assert.strictEqual(s.clvCount, 2);
  near(s.clvPoints, (0.0091575 + 0.042049) / 2, 'avg pts', 1e-6);
});
test('markdown rows without a header row (prompt sample) still import', () => {
  const t = '| 2026-12-01 | Hero World Challenge | Outright | Example Player A | +2000 | ExampleBook | https://example.com | 1 | | |\n' +
    '| 2026-12-01 | Hero World Challenge | Top 10 (incl. ties) | Example Player B | -118 | ExampleBook | https://example.com | 1 | | |';
  const r = GB.importText(t);
  assert.strictEqual(r.picks.length, 2);
  assert.strictEqual(r.picks[1].odds, -118);
  assert.strictEqual(r.picks[0].result, 'pending');
});
test('event history: Example Classic shows its picks and +23u', () => {
  const ev = GB.events(GB.importText(md).picks);
  assert.strictEqual(ev[0].tournament, 'Hero World Challenge'); // newest first
  const ec = ev.find((e) => e.tournament === 'Example Classic');
  assert.strictEqual(ec.picks.length, 4);
  near(ec.summary.profit, 23, 'event profit');
});

/* ---------- GreenBook CSV ---------- */
test('GreenBook CSV import (quotes, commas, void) and export round trip', () => {
  const r = GB.importText(fs.readFileSync(S('greenbook-export.csv'), 'utf8'));
  assert.strictEqual(r.format, 'GreenBook CSV');
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.picks.length, 3);
  assert.strictEqual(r.picks[1].notes, 'MADE-UP, with a comma');
  assert.strictEqual(r.picks[1].market, 'First-round leader');
  assert.strictEqual(r.picks[2].result, 'void');
  const all = GB.mergePicks(GB.importText(md).picks, r.picks).picks;
  const csv = GB.exportCSV(all);
  const again = GB.mergePicks(all, GB.importText(csv).picks);
  assert.strictEqual(again.added, 0, 'export -> re-import adds nothing');
  assert.strictEqual(again.picks.length, all.length);
});
test('re-import with a new result updates instead of duplicating', () => {
  const first = GB.mergePicks([], GB.importText(md).picks);
  const settled = md.replace('| Example Player A | +2000 | ExampleBook | https://example.com | 1 | | |',
    '| Example Player A | +2000 | ExampleBook | https://example.com | 1 | win | +1800 |');
  const m = GB.mergePicks(first.picks, GB.importText(settled).picks);
  assert.strictEqual(m.added, 0); assert.strictEqual(m.updated, 1);
  const a = m.picks.find((p) => p.pick === 'Example Player A');
  assert.strictEqual(a.result, 'win'); assert.strictEqual(a.closing, 1800);
});
test('CSV export escapes formula-looking cells', () => {
  const csv = GB.exportCSV([GB.makePick({ tournament: 't', pick: '=HYPERLINK("x")', odds: 200, result: 'pending' })]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});

/* ---------- old GOLF BETS layout ---------- */
const legacyCsv = fs.readFileSync(S('old-format-season.csv'), 'utf8');
test('old season CSV layout: events, decimal odds, units +/- kept', () => {
  const r = GB.importText(legacyCsv);
  assert.ok(r.format.startsWith('old season sheet (2026'), r.format);
  assert.strictEqual(r.oddsMode, 'decimal');
  assert.strictEqual(r.picks.length, 7);
  const [alpha, bravo, charlie, delta, echo] = r.picks;
  assert.strictEqual(alpha.tournament, 'Made-up Open');
  assert.strictEqual(alpha.odds, 4000); assert.strictEqual(alpha.result, 'win'); near(GB.pickProfit(alpha), 40, 'sheet P/L');
  assert.strictEqual(bravo.odds, 12500); assert.strictEqual(bravo.result, 'loss');
  assert.strictEqual(charlie.market, 'First-round leader');
  assert.strictEqual(delta.odds, -120); assert.strictEqual(delta.market, 'Top 10'); near(GB.pickProfit(delta), 1.66, 'sheet P/L delta');
  assert.strictEqual(echo.tournament, 'Made-up Championship');
  assert.strictEqual(echo.market, 'Outright'); assert.ok(echo.notes.includes('Outright e/w 5'));
  assert.strictEqual(r.picks[5].result, 'pending');
  assert.ok(r.picks.every((p) => p.date === '2026-01-01'));
  const s = GB.summarize(r.picks);
  near(s.profit, 40 - 0.5 - 0.25 + 1.66 - 1.2, 'season P/L in units');
});
test('old season CSV: re-import adds nothing, the genuine double bet stays as two', () => {
  let m = GB.mergePicks([], GB.importText(legacyCsv).picks);
  assert.strictEqual(m.added, 7);
  m = GB.mergePicks(m.picks, GB.importText(legacyCsv).picks);
  assert.strictEqual(m.added, 0);
  assert.strictEqual(m.picks.filter((p) => p.pick === 'Fake Golfer Foxtrot').length, 2);
});
test('old layout odds override: American mode reads 126 as +126', () => {
  const r = GB.importText(legacyCsv, { oddsMode: 'american' });
  assert.strictEqual(r.picks[1].odds, 126);
  assert.strictEqual(r.picks[3].odds, -120); // 1.83 can only be decimal
});

test('xlsx reader + old workbook: season sheets read, planning sheet skipped', async () => {
  const sheets = await X.readXlsx(fs.readFileSync(S('old-format.xlsx')));
  assert.deepStrictEqual(sheets.map((s) => s.name), ['2025', 'Outright', '2023']);
  assert.strictEqual(GB.looksLikeLegacy(sheets[1].rows), false);
  const s25 = GB.picksFromLegacy(sheets[0].rows, { year: '2025' });
  assert.strictEqual(s25.oddsMode, 'decimal');
  assert.strictEqual(s25.picks.length, 5);
  assert.deepStrictEqual(s25.picks.map((p) => p.odds), [5000, 150, 15000, 3300, 850]);
  assert.deepStrictEqual(s25.picks.map((p) => p.result), ['loss', 'win', 'loss', 'push', 'pending']);
  assert.strictEqual(s25.picks[3].tournament, 'Pretend Masters & Co');
  near(s25.picks[0].units, 1.6875, 'units kept, not dollars');
  const s23 = GB.picksFromLegacy(sheets[2].rows, { year: '2023' });
  assert.strictEqual(s23.oddsMode, 'american');
  assert.deepStrictEqual(s23.picks.map((p) => p.odds), [-125, 3000, 450], 'bracketed (+odds) are American, not negative');
  assert.deepStrictEqual(s23.picks.map((p) => p.tournament), ['Pretend Shootout', 'Pretend Shootout', 'Pretend Finale'], 'EVENT: label rows');
  assert.strictEqual(s23.picks[0].market, '72-hole matchup');
  // same bet shown as 1.7 units in a CSV export of the sheet matches the xlsx 1.6875
  const fromCsv = GB.makePick(Object.assign({}, s25.picks[0], { id: undefined, units: 1.7 }));
  assert.strictEqual(GB.pickKey(fromCsv), GB.pickKey(s25.picks[0]));
  let m = GB.mergePicks([], s25.picks.concat(s23.picks));
  m = GB.mergePicks(m.picks, GB.picksFromLegacy(sheets[0].rows, { year: '2025' }).picks);
  assert.strictEqual(m.added, 0);
});

test('odds auto-detect is a majority vote (one stray negative does not flip a decimal sheet)', () => {
  const rows = [['Event'], ['Player', 'Bet Type', 'Odds', 'Units', 'Result'],
    ['A', 'Outright', 51, 1, -1], ['B', 'Top 20', 1.8, 1, 0.8], ['C', 'Top 10', 2.75, 1, -1], ['D', 'Matchup', -110, 1, -1]];
  const r = GB.picksFromLegacy(rows, { year: '2024' });
  assert.strictEqual(r.oddsMode, 'decimal');
  assert.deepStrictEqual(r.picks.map((p) => p.odds), [5000, -125, 175, -110]);
});
test('CSV re-import after xlsx ignores rounding-only P/L differences', () => {
  const a = GB.makePick({ date: '2025-01-01', tournament: 'E', market: 'Outright', pick: 'X', odds: 5000, units: 1.6875, result: 'loss', pl: -1.6875 });
  const b = GB.makePick({ date: '2025-01-01', tournament: 'E', market: 'Outright', pick: 'X', odds: 5000, units: 1.7, result: 'loss', pl: -1.7 });
  const m = GB.mergePicks(GB.mergePicks([], [a]).picks, [b]);
  assert.strictEqual(m.added, 0); assert.strictEqual(m.updated, 0);
  assert.strictEqual(m.picks[0].pl, -1.6875);
});

test('old layout: an "EVENT:" label row carrying a subtotal is not imported as a bet', () => {
  const rows = [['EVENT:', 'First Event'], ['Player', 'Bet Type', 'Odds', 'Units', 'Result'],
    ['A', 'Outright', '(+2000)', 1, -1], ['B', 'Outright', '(+3000)', 1, -1],
    ['EVENT:', 'Second Event', '', 2, -2], ['Player', 'Bet Type', 'Odds', 'Units', 'Result'], ['C', 'Outright', '(+4000)', 1, -1]];
  const r = GB.picksFromLegacy(rows, { year: '2022' });
  assert.deepStrictEqual(r.picks.map((p) => p.pick), ['A', 'B', 'C']);
  assert.strictEqual(r.picks[2].tournament, 'Second Event');
  near(GB.summarize(r.picks).profit, -3, 'subtotal not double counted');
});

/* ---------- bundled 2022-2026 history ---------- */
const BUNDLED_COUNT = 1949;
const loadBundle = () => {
  const vm = require('vm');
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'bundled-picks.js'), 'utf8'), { window: win });
  return win;
};
test('bundled-picks.js parses and holds the full history', () => {
  const win = loadBundle();
  assert.ok(Array.isArray(win.GREENBOOK_BUNDLED));
  assert.strictEqual(win.GREENBOOK_BUNDLED.length, BUNDLED_COUNT);
  assert.strictEqual(win.GREENBOOK_BUNDLED_META.count, BUNDLED_COUNT);
  const years = new Set(win.GREENBOOK_BUNDLED.map((p) => p.date.slice(0, 4)));
  assert.deepStrictEqual([...years].sort(), ['2022', '2023', '2024', '2025', '2026']);
  assert.strictEqual(new Set(win.GREENBOOK_BUNDLED.map((p) => p.id)).size, BUNDLED_COUNT, 'ids unique');
});
test('bundled summary is finite and sane', () => {
  const s = GB.summarize(loadBundle().GREENBOOK_BUNDLED);
  for (const k of ['staked', 'profit', 'wins', 'losses', 'pushes', 'pending', 'roi']) {
    assert.ok(typeof s[k] === 'number' && Number.isFinite(s[k]), k + ' is a finite number');
  }
  assert.ok(s.staked > 0);
  assert.ok(s.roi > -1 && s.roi < 5, 'ROI is a reasonable percentage: ' + s.roi);
  assert.strictEqual(s.wins + s.losses + s.pushes + s.pending + s.voids, BUNDLED_COUNT);
});
test('reset helper returns an independent copy of the bundle', () => {
  const bundle = loadBundle().GREENBOOK_BUNDLED;
  const before = JSON.stringify(bundle);
  const copy = GB.bundledCopy(bundle);
  assert.strictEqual(copy.length, bundle.length);
  assert.notStrictEqual(copy, bundle);
  copy[0].pick = 'CHANGED'; copy[0].result = 'void'; copy.pop(); copy.push(GB.makePick({ tournament: 't', pick: 'x', odds: 100 }));
  assert.strictEqual(JSON.stringify(bundle), before, 'bundle untouched');
  assert.strictEqual(GB.bundledCopy(bundle).length, BUNDLED_COUNT);
  assert.deepStrictEqual(GB.bundledCopy(undefined), []);
});

/* ---------- round 3: shipped data, tours, headshots, current event ---------- */
const loadShipped = () => {
  const vm = require('vm');
  const win = {};
  for (const f of ['bundled-picks', 'backfill-x', 'bets-bet99', 'bets-betonline', 'bets-si', 'tour-map', 'player-ids', 'current-event']) {
    const fp = path.join(__dirname, '..', 'public', 'js', f + '.js');
    if (f === 'bets-si' && !fs.existsSync(fp)) continue; // later batches can start from an empty file, but batch 1 ships
    vm.runInNewContext(fs.readFileSync(fp, 'utf8'), { window: win });
  }
  return win;
};
const W3 = loadShipped();
const BUNDLE = W3.GREENBOOK_BUNDLED, BACKFILL = W3.GREENBOOK_BACKFILL, BET99 = W3.GREENBOOK_BET99, BETONLINE = W3.GREENBOOK_BETONLINE;
const SI = W3.GREENBOOK_SPORTS_INTERACTION || [];
const TOURS = W3.GREENBOOK_TOURS, PLAYERS = W3.GREENBOOK_PLAYERS;
const REAL = [].concat(BET99 || [], BETONLINE || [], SI);

test('tour map: sample event names land on the right tour', () => {
  const cases = {
    'LIV Golf Andalucia': 'LIV', 'LIV MIAMI': 'LIV',
    'Hero Dubai': 'DP World Tour', 'BMW PGA Championship': 'DP World Tour', 'Alfred Dunhill Links Championship': 'DP World Tour',
    'Husqvarna British Masters': 'DP World Tour', 'Nedbank Golf Challenge': 'DP World Tour',
    'The Masters': 'PGA Tour', 'Masters': 'PGA Tour', 'PGA Championship': 'PGA Tour', 'US Open': 'PGA Tour', 'U.S. Open': 'PGA Tour', 'The Open Championship': 'PGA Tour',
    'Nexo Championship': 'DP World Tour', 'Danish Golf Championship': 'DP World Tour', 'Australian Open': 'DP World Tour', 'Nedbank Golf Challenge': 'DP World Tour',
    'LIV Golf New York': 'LIV', 'LIV Golf United Kingdom': 'LIV', 'LIV Golf Indianapolis': 'LIV',
    'Butterfield Bermuda Championship': 'PGA Tour', 'Travelers Championship': 'PGA Tour', 'Genesis Scottish Open': 'PGA Tour',
    'Catalunya Championship': 'DP World Tour', "AIG Women's Open": 'Other', "U.S. Women's Open": 'Other',
    'Visit Knoxville Open': 'Other', 'ISCO Championship': 'Other', 'Soudal Open': 'DP World Tour',
    'The Scottish Open': 'PGA Tour', 'BMW Championship': 'PGA Tour', 'RSM Classic': 'PGA Tour', 'VidantaWorld Mexico Open': 'PGA Tour',
    "Women's PGA Championship": 'Other', 'Ryder Cup': 'Other', 'International Series Macau': 'Other', 'Some Made-Up Classic': 'Other'
  };
  for (const [name, tour] of Object.entries(cases)) assert.strictEqual(GB.tourOf(name, TOURS), tour, name);
  assert.strictEqual(GB.tourOf('anything', undefined), 'Other');
  assert.strictEqual(GB.pickTour({ tournament: 'Some Made-Up Classic', tour: 'DP World Tour' }, TOURS), 'DP World Tour', 'own tour field wins');
});
test('tour map: every bundle + backfill event gets a tour (counts printed)', () => {
  const evs = GB.events(BUNDLE.concat(BACKFILL), TOURS);
  const counts = {};
  for (const e of evs) {
    assert.ok(GB.TOURS.includes(e.tour), e.tournament + ' -> ' + e.tour);
    counts[e.tour] = counts[e.tour] || { events: 0, picks: 0 };
    counts[e.tour].events++; counts[e.tour].picks += e.picks.length;
  }
  console.log('       tours:', GB.TOURS.map((t) => `${t} ${counts[t] ? counts[t].events : 0} events / ${counts[t] ? counts[t].picks : 0} picks`).join('; '));
  assert.ok(counts.LIV && counts['DP World Tour'] && counts['PGA Tour'] && counts.Other);
});

test('2023 decimal prices on an American sheet are converted; sheet totals unchanged', () => {
  assert.strictEqual(GB.legacyOddsToAmerican(101, 'american-auto'), 10000);
  assert.strictEqual(GB.legacyOddsToAmerican('579.5', 'american-auto'), 57850);
  assert.strictEqual(GB.legacyOddsToAmerican('+101', 'american-auto'), 101, 'explicit + stays American');
  assert.strictEqual(GB.legacyOddsToAmerican(2500, 'american-auto'), 2500, 'whole number >= 1000 stays American');
  assert.strictEqual(GB.legacyOddsToAmerican(126, 'american'), 126, 'forced American keeps 126');
  const meta = W3.GREENBOOK_BUNDLED_META;
  assert.strictEqual(meta.corrections.length, 9);
  const byId = new Map(BUNDLE.map((p) => [p.id, p]));
  for (const c of meta.corrections) {
    assert.ok(c.id.startsWith('b2023-'), c.id);
    assert.strictEqual(byId.get(c.id).odds, c.odds[1], c.id);
    assert.strictEqual(c.odds[1], GB.decimalToAmerican(c.odds[0]), c.id + ' = (x-1)*100');
  }
  const s = GB.summarize(BUNDLE);
  assert.strictEqual(BUNDLE.length, 1949);
  near(s.profit, 263.91, 'sheet profit', 0.005);
  near(s.staked, 1570.98, 'sheet staked', 0.005);
  assert.deepStrictEqual([s.wins, s.losses, s.pushes], [106, 1826, 15]);
});
test('pick-name fixes: bundler table equals the app table; no profanity in the bundle', () => {
  const fixes = JSON.parse(fs.readFileSync(path.join(__dirname, 'bundle-fixes.json'), 'utf8')).pickFixes;
  assert.deepStrictEqual(fixes, GB.PICK_FIXES);
  const bad = new RegExp(['f', 'u', 'c', 'k'].join(''), 'i');
  assert.ok(!BUNDLE.some((p) => bad.test(p.pick) || bad.test(p.notes)), 'bundle clean');
  assert.ok(!BACKFILL.some((p) => bad.test(p.pick)), 'backfill clean');
  const vegas = BUNDLE.filter((p) => p.date.startsWith('2024') && p.tournament === '3M Open' && /vegas/i.test(p.pick));
  assert.ok(vegas.length >= 1 && vegas.every((p) => p.pick === 'Jhonny Vegas'));
  assert.strictEqual(GB.fixPickName('Jhonny "X" Vegas', '2024', '3M Open', fixes), 'Jhonny Vegas');
});

test('backfill: 145 estimated rows, unique ids, no bundle duplicates, 3 wins, P/L consistent', () => {
  assert.strictEqual(BACKFILL.length, 145);
  assert.strictEqual(new Set(BACKFILL.map((p) => p.id)).size, 145);
  const bundleIds = new Set(BUNDLE.map((p) => p.id)), bundleKeys = new Set(BUNDLE.map((p) => p.importKey));
  for (const p of BACKFILL) {
    assert.strictEqual(p.source, 'x-estimate');
    assert.ok(!bundleIds.has(p.id) && !bundleKeys.has(p.importKey), p.id);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.tour, p.id);
    const want = p.result === 'win' ? p.units * p.odds / 100 : -p.units;
    near(p.pl, want, p.id + ' pl', 0.01);
  }
  const wins = BACKFILL.filter((p) => p.result === 'win').map((p) => p.tournament + ' / ' + p.pick).sort();
  assert.strictEqual(wins.length, 3);
  assert.ok(wins.some((w) => /Rocket Classic/.test(w) && /Thorbjornsen/.test(w)), wins.join());
  assert.ok(wins.some((w) => /^BMW Championship/.test(w) && /Clark/.test(w)), wins.join());
  assert.ok(wins.some((w) => /World Wide Technology/.test(w) && /Brown/.test(w)), wins.join());
});

test('headshots: player ids, splitting, last-name fallback, initials, URL', () => {
  assert.deepStrictEqual(GB.playerIds('Scottie Scheffler', PLAYERS), ['46046']);
  assert.strictEqual(GB.playerIds('Cameron Smith/Scottie Scheffler', PLAYERS).length, 2);
  assert.strictEqual(GB.playerIds('Cameron Smith + Scottie Scheffler', PLAYERS).length, 2);
  assert.deepStrictEqual(GB.playerIds('Scottie Scheffler (dead heat)', PLAYERS), ['46046']);
  assert.deepStrictEqual(GB.playerIds('Scheffler', PLAYERS), ['46046']);
  assert.deepStrictEqual(GB.playerIds('Nobody Atall', PLAYERS), []);
  assert.deepStrictEqual(GB.playerIds('Scottie Scheffler', null), []);
  assert.deepStrictEqual(GB.pickParts('A and B & C'), ['A', 'B', 'C']);
  assert.strictEqual(GB.initials('Scottie Scheffler'), 'SS');
  assert.strictEqual(GB.initials('Ludvig Åberg'), 'LA');
  assert.strictEqual(GB.initials('Scheffler'), 'SC');
  assert.strictEqual(GB.initials(''), '?');
  assert.strictEqual(GB.nameHue('Tony Finau'), GB.nameHue('Tony Finau'));
  assert.strictEqual(GB.headshotUrl('46046', 320),
    'https://pga-tour-res.cloudinary.com/image/upload/c_thumb,g_face,w_320,h_320,z_0.7,f_auto,q_auto/headshots_46046.png');
  assert.strictEqual(GB.headshotUrl('x"><script>', 160), '');
  assert.strictEqual(GB.normName('Nicolai Højgaard Jr.'), 'nicolai hojgaard');
});

test('current event: RSM Classic with estimates; CJ Cup Byron Nelson without', () => {
  const tw = W3.GREENBOOK_THIS_WEEK;
  assert.strictEqual(tw.name, 'Hero World Challenge');
  const withEst = GB.currentEvent(GB.events(BUNDLE.concat(BACKFILL), TOURS), tw, '2026-12-01');
  assert.strictEqual(withEst.event.tournament, 'RSM Classic');
  assert.strictEqual(withEst.event.date, '2026-11-23');
  assert.strictEqual(withEst.thisWeekHasPicks, false);
  const noEst = GB.currentEvent(GB.events(BUNDLE, TOURS), tw, '2026-12-01');
  assert.strictEqual(noEst.event.tournament, 'The CJ Cup Byron Nelson');
  // picks for this week's event make it the home event
  const mine = GB.makePick({ date: '2026-12-02', tournament: 'Hero World Challenge', pick: 'Scottie Scheffler', odds: 300 });
  const hw = GB.currentEvent(GB.events(BUNDLE.concat(BACKFILL, [mine]), TOURS), tw, '2026-12-01');
  assert.ok(hw.thisWeekHasPicks && hw.event.tournament === 'Hero World Challenge');
  // an event whose week contains today wins over the latest one
  const live = GB.currentEvent(GB.events(BUNDLE.concat(BACKFILL), TOURS), null, '2026-11-10');
  assert.strictEqual(live.event.tournament, 'World Wide Technology Championship');
});

test('merge on load: keeps saved edits, adds new bundle ids, applies odds fixes, refreshes estimates', () => {
  const meta = W3.GREENBOOK_BUNDLED_META;
  const saved = GB.bundledCopy(BUNDLE).slice(0, 1500);
  saved[0].pick = 'EDITED';
  const fix = meta.corrections[0];
  const old = saved.find((p) => p.id === fix.id); old.odds = fix.odds[0];
  saved.push(GB.makePick({ tournament: 'Mine', pick: 'Me', odds: 500 }));
  saved.push(Object.assign({}, BACKFILL[0], { pick: 'stale estimate' }));
  const m = GB.mergeShipped(saved, BUNDLE, BACKFILL, { corrections: meta.corrections, includeEstimates: true });
  assert.strictEqual(m.picks.length, 1949 + 1 + 145);
  assert.strictEqual(m.added, 449);
  assert.strictEqual(m.corrected, 1);
  assert.strictEqual(m.picks.find((p) => p.id === saved[0].id).pick, 'EDITED');
  assert.strictEqual(m.picks.find((p) => p.id === fix.id).odds, fix.odds[1]);
  assert.strictEqual(m.picks.find((p) => p.id === BACKFILL[0].id).pick, BACKFILL[0].pick, 'estimate refreshed');
  const off = GB.mergeShipped(m.picks, BUNDLE, BACKFILL, { includeEstimates: false });
  assert.strictEqual(off.picks.length, 1950);
  assert.ok(!off.picks.some((p) => p.source === 'x-estimate'));
  const none = GB.mergeShipped(m.picks, BUNDLE, undefined, {});
  assert.strictEqual(none.picks.length, 1950, 'works with backfill-x.js deleted');
});

test('stats helpers: odds bands, season summary, player table', () => {
  assert.strictEqual(GB.oddsBand(900), '< +1000');
  assert.strictEqual(GB.oddsBand(3000), '+1000 to +3000');
  assert.strictEqual(GB.oddsBand(7500), '+3000 to +7500');
  assert.strictEqual(GB.oddsBand(15000), '+7500 to +15000');
  assert.strictEqual(GB.oddsBand(20000), '> +15000');
  assert.strictEqual(GB.oddsBand(null), 'No odds');
  const s = GB.seasonSummary(BUNDLE);
  assert.ok(s.events > 200 && s.best && s.best.profit > 0 && s.winRate > 0 && s.winRate < 1);
  const rows = GB.playerTable(BUNDLE, 3);
  assert.ok(rows.length > 20 && rows.every((r) => r.summary.settled >= 3));
  const total = GB.groupSummary(BUNDLE, (p) => GB.oddsBand(p.odds), GB.ODDS_BANDS).reduce((t, r) => t + r.summary.count, 0);
  assert.strictEqual(total, 1949);
});

/* ---------- real books: BET99 + BetOnline (round 4) ---------- */
test('BET99 file: 102 golf bets, unique ids, no ticket IDs, source bet99, CAD', () => {
  const meta = W3.GREENBOOK_BET99_META;
  assert.strictEqual(BET99.length, 102);
  assert.strictEqual(meta.count, 102);
  assert.strictEqual(meta.unitUsd, 20);
  assert.strictEqual(meta.usdCad, 1.4265);
  assert.strictEqual(new Set(BET99.map((p) => p.id)).size, 102);
  assert.ok(BET99.every((p) => p.source === 'bet99' && p.book === 'BET99' && p.currency === 'CAD' && p.pick === 'BET99 bet'));
  assert.ok(BET99.every((p) => /^b99-2026-\d{3}$/.test(p.id)));
  const blob = JSON.stringify(BET99);
  assert.ok(!/26\d{10,}/.test(blob), 'no long sportsbook ticket ids');
  assert.ok(!/account|ssn|sin\b|password/i.test(blob));
  assert.strictEqual(BET99.filter((p) => p.result === 'win').length, 8);
  assert.strictEqual(BET99.filter((p) => p.result === 'pending').length, 1);
});

test('BetOnline file: 152 golf bets kept, 17 sheet overlaps skipped, USD, unique ids', () => {
  const meta = W3.GREENBOOK_BETONLINE_META;
  assert.strictEqual(BETONLINE.length, 152);
  assert.strictEqual(meta.count, 152);
  assert.strictEqual(meta.skippedSheet.length, 17);
  assert.strictEqual(new Set(BETONLINE.map((p) => p.id)).size, 152);
  assert.ok(BETONLINE.every((p) => p.source === 'betonline' && p.book === 'BetOnline' && p.currency === 'USD'));
  assert.strictEqual(BETONLINE.filter((p) => p.result === 'win').length, 1);
  assert.strictEqual(BETONLINE.filter((p) => p.result === 'pending').length, 8);
  assert.strictEqual(BETONLINE.filter((p) => p.result === 'void').length, 1);
  const penge = BETONLINE.find((p) => p.pick === 'Marco Penge' && p.result === 'win');
  assert.strictEqual(penge.tournament, 'RSM Classic');
  assert.strictEqual(penge.units, 0.5);
  assert.strictEqual(penge.pl, 20); // USD$400 / $20
  assert.ok(BETONLINE.some((p) => p.pick === 'Michael La Sasso'));
  assert.ok(BETONLINE.some((p) => p.pick === 'Caleb Surratt'));
  assert.ok(BETONLINE.some((p) => p.pick === 'Jose Luis Ballester'));
  assert.ok(BETONLINE.some((p) => p.pick === 'Yanhan Zhou'));
  // unit rule vs sheet: $12.50 = 0.625u
  assert.strictEqual(Math.round((12.5 / 20) * 10000) / 10000, 0.625);
});

test('BET99 event names merge yearless aliases; British Masters mapped', () => {
  const ev = new Map();
  BET99.forEach((p) => ev.set(p.tournament, (ev.get(p.tournament) || 0) + 1));
  assert.strictEqual(ev.get('BMW PGA Championship'), 6);
  assert.strictEqual(ev.get('Nexo Championship'), 3);
  assert.strictEqual(ev.get('Husqvarna British Masters'), 2);
  assert.strictEqual(ev.get('U.S. Open'), 1);
  assert.ok(![...ev.keys()].some((k) => /2026/.test(k)));
  assert.strictEqual(GB.eventSlug('The Memorial Tournament 2026'), GB.eventSlug('Memorial Tournament'));
});

test('BET99 winners carry implied decimal odds; losers have none; 1u = CAD$20', () => {
  const rocket = BET99.find((p) => p.tournament === 'Rocket Classic' && p.result === 'win');
  assert.strictEqual(rocket.oddsSource, 'implied');
  assert.strictEqual(rocket.impliedDecimal, 53);
  assert.strictEqual(rocket.odds, 5200);
  assert.strictEqual(rocket.units, 1.5); // CAD$30 / 20
  const losses = BET99.filter((p) => p.result === 'loss' || p.result === 'pending');
  losses.forEach((p) => { assert.ok(p.odds == null || p.odds === null, p.id); });
});

test('namesLikelySame and pick-level estimate matching (do not wipe a whole event)', () => {
  assert.ok(GB.namesLikelySame('Jose Ballester', 'Jose Luis Ballester'));
  assert.ok(GB.namesLikelySame('Cam Smith', 'Cameron Smith'));
  assert.ok(GB.namesLikelySame('Johnny Keefer', 'John Keefer'));
  assert.ok(!GB.namesLikelySame('Tom Kim', 'Si Woo Kim'));
  assert.strictEqual(GB.marketFamily({ marketLabel: 'After R3' }), 'live');
  assert.strictEqual(GB.marketFamily({ market: 'First-round leader' }), 'frl');
  assert.strictEqual(GB.marketFamily({ market: 'Outright' }), 'outright');
  const kim = { id: 'e1', tournament: 'Memorial Tournament', pick: 'Si Woo Kim', market: 'Outright', units: 2.273, result: 'loss' };
  const hit = GB.matchRealToEstimate(kim, BETONLINE, {});
  assert.ok(hit && hit.pick === 'Si Woo Kim' && hit.source === 'betonline');
  // After R3 should not replace a pre-tournament outright estimate
  const nico = { id: 'e2', tournament: 'Charles Schwab Challenge', pick: 'Nico Echavarria', market: 'Outright', units: 0.25, result: 'loss' };
  const nicoHit = GB.matchRealToEstimate(nico, BETONLINE, {});
  assert.ok(nicoHit && nicoHit.marketLabel !== 'After R3');
});

test('mergeShipped: real bets always in; estimates replaced only when the pick matches', () => {
  const m = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL });
  const n99 = m.picks.filter((p) => p.source === 'bet99').length;
  const nBol = m.picks.filter((p) => p.source === 'betonline').length;
  const nEst = m.picks.filter((p) => p.source === 'x-estimate').length;
  assert.strictEqual(n99, 102);
  assert.strictEqual(nBol, 152);
  assert.ok(nEst > 0 && nEst < 145, 'some estimates kept, some replaced: ' + nEst);
  assert.ok(m.estimatesReplaced > 0 && m.estimatesReplaced === 145 - nEst);
  // WWT: real rows have truncated names, so the 7 estimates (including the Brown win) stay
  const wwtEst = m.picks.filter((p) => p.tournament === 'World Wide Technology Championship' && p.source === 'x-estimate');
  const wwtBol = m.picks.filter((p) => p.tournament === 'World Wide Technology Championship' && p.source === 'betonline');
  const wwtSi = m.picks.filter((p) => p.tournament === 'World Wide Technology Championship' && p.source === 'sports-interaction');
  assert.strictEqual(wwtEst.length, 4);
  assert.strictEqual(wwtBol.length, 2);
  assert.strictEqual(wwtSi.length, 3);
  assert.ok(wwtEst.some((p) => /Brown/.test(p.pick) && p.result === 'win'));
  // Memorial outrights Si Woo Kim and Tony Finau are replaced; BET99 $2 rows may remain as extras
  assert.ok(!m.picks.some((p) => p.source === 'x-estimate' && p.tournament === 'Memorial Tournament' && /Si Woo|Finau/.test(p.pick)));
  assert.ok(m.picks.some((p) => p.source === 'betonline' && p.pick === 'Si Woo Kim'));
  // no sheet 2026 double-count of the skipped Truist/PGA rows
  const wood = m.picks.filter((p) => p.tournament === 'Truist Championship' && /Woodland/.test(p.pick));
  assert.ok(wood.every((p) => p.source !== 'betonline'));
  const off = GB.mergeShipped(m.picks, BUNDLE, BACKFILL, { includeEstimates: false, real: REAL });
  assert.ok(!off.picks.some((p) => p.source === 'x-estimate'));
  assert.strictEqual(off.picks.filter((p) => p.source === 'bet99').length, 102);
  assert.strictEqual(off.picks.filter((p) => p.source === 'betonline').length, 152);
  // missing real files still works
  const none = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true });
  assert.strictEqual(none.picks.filter((p) => p.source === 'x-estimate').length, 145);
  const saved = GB.bundledCopy(BUNDLE).slice(0, 1500);
  saved.push(GB.makePick({ tournament: 'Mine', pick: 'Me', odds: 500 }));
  const classic = GB.mergeShipped(saved, BUNDLE, BACKFILL, { includeEstimates: true });
  assert.strictEqual(classic.picks.length, 1949 + 1 + 145);
});

test('current event with real books: Hero World Challenge (Tom Kim pending)', () => {
  const tw = W3.GREENBOOK_THIS_WEEK;
  assert.strictEqual(tw.name, 'Hero World Challenge');
  const withAll = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL }).picks;
  const ev = GB.currentEvent(GB.events(withAll, TOURS), tw, '2026-12-01');
  assert.strictEqual(ev.event.tournament, 'Hero World Challenge');
  assert.ok(ev.thisWeekHasPicks);
  assert.ok(ev.event.picks.some((p) => p.pick === 'Tom Kim' && p.result === 'pending' && p.source === 'betonline'));
});

test('tour map: every bundle + backfill + real-book event still gets a tour', () => {
  const evs = GB.events(BUNDLE.concat(BACKFILL, REAL), TOURS);
  evs.forEach((e) => assert.ok(GB.TOURS.includes(e.tour), e.tournament + ' -> ' + e.tour));
});

test('Sports Interaction batches 1-2 + Potgieter Nedbank (pending): 65 kept, 9 sheet skips, wins, free bets, void, parlay', () => {
  const meta = W3.GREENBOOK_SPORTS_INTERACTION_META;
  assert.strictEqual(SI.length, 65);
  assert.strictEqual(meta.count, 65);
  const pot = SI.find((p) => p.pick === 'Aldrich Potgieter' && p.tournament === 'Nedbank Golf Challenge');
  assert.ok(pot && pot.result === 'pending' && pot.odds === 10000 && pot.stakeAmount === 10 && pot.units === 0.5 && pot.pl === 0);
  assert.strictEqual(meta.pending, 1);
  assert.strictEqual(meta.skippedSheet.length, 9);
  assert.strictEqual(meta.unparsed.length, 1);
  assert.strictEqual(meta.unparsed[0].player, 'Jesper Svensson');
  assert.ok(SI.every((p) => p.source === 'sports-interaction' && p.book === 'Sports Interaction' && p.currency === 'CAD'));
  assert.strictEqual(new Set(SI.map((p) => p.id)).size, 65);
  const kim = SI.find((p) => p.pick === 'Tom Kim' && p.result === 'win');
  assert.strictEqual(kim.tournament, 'Genesis Scottish Open');
  assert.strictEqual(kim.units, 1);
  assert.strictEqual(kim.pl, 66); // (1340 - 20) / 20
  assert.strictEqual(kim.decimalOdds, 67);
  const penge = SI.find((p) => p.pick === 'Marco Penge' && p.result === 'win');
  assert.strictEqual(penge.tournament, 'RSM Classic');
  assert.strictEqual(penge.units, 1);
  assert.strictEqual(penge.pl, 55); // (1120 - 20) / 20
  assert.strictEqual(penge.odds, 5500);
  const voidPenge = SI.find((p) => p.pick === 'Marco Penge' && p.result === 'void');
  assert.strictEqual(voidPenge.tournament, 'Myrtle Beach Classic');
  assert.strictEqual(voidPenge.units, 1.35); // CAD$27 / 20
  assert.strictEqual(voidPenge.pl, 0);
  const parlay = SI.find((p) => p.marketLabel === '2-leg parlay');
  assert.strictEqual(parlay.pick, 'Yanhan Zhou / Zecheng Dou');
  assert.strictEqual(parlay.tournament, 'Parlay');
  assert.strictEqual(parlay.market, 'Other');
  assert.strictEqual(parlay.units, 0.25);
  assert.strictEqual(parlay.pl, -0.25);
  assert.strictEqual(parlay.odds, 18850000);
  const frees = SI.filter((p) => p.freeBet);
  assert.strictEqual(frees.length, 2);
  assert.ok(frees.every((p) => p.units === 0 && p.pl === 0 && p.result === 'loss'));
  assert.ok(frees.some((p) => p.pick === 'Eric Cole' && p.tournament === 'Memorial Tournament'));
  assert.ok(frees.some((p) => p.pick === 'James Nicholas' && p.market === 'First-round leader'));
  // sheet skips are not in the shipped array
  assert.ok(!SI.some((p) => p.tournament === 'The CJ Cup Byron Nelson' && p.pick === 'Tom Kim'));
  assert.ok(!SI.some((p) => p.pick === 'Davis Riley' && p.tournament === 'Myrtle Beach Classic'));
  assert.ok(!SI.some((p) => p.pick === 'Xander Schauffele'));
  assert.ok(!SI.some((p) => /Neergaard|Neegaard/.test(p.pick) && p.tournament === 'Myrtle Beach Classic'));
  // Bermuda Davis Riley is a new event, kept
  assert.ok(SI.some((p) => p.pick === 'Davis Riley' && p.tournament === 'Butterfield Bermuda Championship'));
  // Zecheng Dou CAD$20 kept (sheet had 0.5u / $10 at the same odds)
  assert.ok(SI.some((p) => p.pick === 'Zecheng Dou' && p.units === 1 && p.tournament === 'The CJ Cup Byron Nelson'));
  const blob = JSON.stringify(SI);
  assert.ok(!/26\d{10,}/.test(blob), 'no long sportsbook ticket ids');
});

test('mergeShipped includes Sports Interaction and replaces matching Schwab / Deere estimates', () => {
  const m = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL });
  assert.strictEqual(m.picks.filter((p) => p.source === 'sports-interaction').length, 65);
  assert.strictEqual(m.picks.filter((p) => p.source === 'bet99').length, 102);
  assert.strictEqual(m.picks.filter((p) => p.source === 'betonline').length, 152);
  // Charles Schwab outrights on the X card are all replaced (SI + BetOnline)
  const schwabEst = m.picks.filter((p) => p.tournament === 'Charles Schwab Challenge' && p.source === 'x-estimate' && p.market === 'Outright');
  assert.strictEqual(schwabEst.length, 0);
  const deereEst = m.picks.filter((p) => p.tournament === 'John Deere Classic' && p.source === 'x-estimate');
  assert.strictEqual(deereEst.length, 0);
  // Batch 2 named SI rows replace Clanton, Dumont and Dou; the other 4 WWT estimates stay
  // (including the Blades Brown win, plus Greyserman, Shipley, Tosti)
  const wwtEst = m.picks.filter((p) => p.tournament === 'World Wide Technology Championship' && p.source === 'x-estimate');
  assert.strictEqual(wwtEst.length, 4);
  assert.ok(wwtEst.some((p) => /Brown/.test(p.pick) && p.result === 'win'));
  assert.ok(!m.picks.some((p) => p.source === 'x-estimate' && p.tournament === 'RSM Classic' && /Koivun|Ford/.test(p.pick)));
  assert.ok(m.picks.some((p) => p.source === 'sports-interaction' && p.pick === 'Marco Penge' && p.result === 'win'));
  // Hero still the current event
  const ev = GB.currentEvent(GB.events(m.picks, TOURS), W3.GREENBOOK_THIS_WEEK, '2026-12-01');
  assert.strictEqual(ev.event.tournament, 'Hero World Challenge');
  assert.ok(ev.thisWeekHasPicks);
});


test('isAnonymousPick: BET99 bet stays anonymous after digit-stripping normName', () => {
  assert.strictEqual(GB.normName('BET99 bet'), 'bet bet');
  assert.ok(GB.isAnonymousPick({ pick: 'BET99 bet' }));
  assert.ok(GB.isAnonymousPick({ pick: 'bet99 bet' }));
  assert.ok(GB.isAnonymousPick({ pick: 'BetOnline bet' }));
  assert.ok(!GB.isAnonymousPick({ pick: 'Sam Burns' }));
  assert.ok(!GB.isAnonymousPick({ pick: 'Michael Thorbjornsen' }));
});

test('inferAnonymousPlayers: unique exact/inferred only; ties stay unknown', () => {
  const ev = 'Inference Test Open';
  const ests = [
    GB.makePick({ id: 'e1', tournament: ev, pick: 'Alice Able', market: 'Outright', units: 1, odds: 5000, result: 'loss', source: 'x-estimate' }),
    GB.makePick({ id: 'e2', tournament: ev, pick: 'Bob Best', market: 'Outright', units: 2, odds: 2000, result: 'win', source: 'x-estimate' }),
    GB.makePick({ id: 'e3', tournament: ev, pick: 'Cara Close', market: 'Outright', units: 0.5, odds: 10000, result: 'loss', source: 'x-estimate' }),
    GB.makePick({ id: 'e4', tournament: ev, pick: 'Dana Dual', market: 'Outright', units: 0.8, odds: 8000, result: 'loss', source: 'x-estimate' }),
    GB.makePick({ id: 'e5', tournament: ev, pick: 'Evan Equal', market: 'Outright', units: 0.8, odds: 8000, result: 'loss', source: 'x-estimate' })
  ];
  const reals = [
    GB.makePick({ id: 'r1', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 1, result: 'loss', source: 'bet99' }),
    GB.makePick({ id: 'r2', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 2.5, odds: 2000, result: 'win', source: 'bet99' }),
    GB.makePick({ id: 'r3', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 0.42, result: 'loss', source: 'bet99' }),
    GB.makePick({ id: 'r4', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 0.8, result: 'loss', source: 'bet99' }),
    GB.makePick({ id: 'r5', tournament: ev, pick: 'Named Guy', market: 'Outright', units: 1, result: 'loss', source: 'betonline' })
  ];
  const map = GB.inferAnonymousPlayers(ests, reals, {});
  assert.strictEqual(map.r1.pick, 'Alice Able');
  assert.strictEqual(map.r1.quality, 'exact');
  assert.strictEqual(map.r2.pick, 'Bob Best');
  assert.strictEqual(map.r2.quality, 'exact');
  assert.strictEqual(map.r3.pick, 'Cara Close');
  assert.strictEqual(map.r3.quality, 'inferred');
  assert.ok(!map.r4, 'two equal unit candidates stay unknown');
  assert.ok(!map.r5, 'named rows are not inferred');
  const split = GB.inferAnonymousPlayers(
    [GB.makePick({ id: 'e6', tournament: ev, pick: 'Fay Fair', market: 'Outright', units: 1, result: 'loss', source: 'x-estimate' })],
    [
      GB.makePick({ id: 'a1', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 1, result: 'loss', source: 'bet99' }),
      GB.makePick({ id: 'a2', tournament: ev, pick: 'BET99 bet', market: 'Other', units: 1, result: 'loss', source: 'bet99' })
    ],
    {}
  );
  assert.ok(!split.a1 && !split.a2, 'one estimate claimed by two rows is not assigned');
});

test('player table: resolved BET99 names count as that player; unresolved BET99 left out', () => {
  const m = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL });
  const b99 = m.picks.filter((p) => p.source === 'bet99');
  const exact = b99.filter((p) => p.resolvedHow === 'exact');
  const inferred = b99.filter((p) => p.resolvedHow === 'inferred');
  const unknown = b99.filter((p) => GB.isAnonymousPick(p));
  const resolved = exact.concat(inferred);
  console.log('       BET99 assignment: exact ' + exact.length + ', inferred ' + inferred.length + ', unknown ' + unknown.length);
  assert.strictEqual(exact.length + inferred.length + unknown.length, 102);
  assert.ok(resolved.length > 0, 'at least some BET99 rows get a player from a matching estimate');
  assert.ok(unknown.length > 0, 'some BET99 rows stay unnamed');
  resolved.forEach((p) => {
    assert.strictEqual(p.originalPick, 'BET99 bet');
    assert.ok(p.pick && p.pick !== 'BET99 bet');
    assert.ok(p.inferred);
    assert.ok(!GB.isAnonymousPick(p));
  });
  unknown.forEach((p) => { assert.ok(GB.isAnonymousPick(p)); });
  const table = GB.playerTable(m.picks, 1);
  assert.ok(!table.some((r) => /bet99/i.test(r.key) || r.key === 'bet bet'), 'no fake BET99 player row');
  resolved.forEach((p) => {
    const row = table.find((r) => GB.namesLikelySame(r.key, p.pick));
    assert.ok(row, 'resolved player should be in the table at minBets 1: ' + p.pick);
  });
  const off = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: false, real: REAL });
  assert.ok(!off.picks.some((p) => p.source === 'x-estimate'));
  assert.strictEqual(off.picks.filter((p) => p.source === 'bet99' && (p.resolvedHow === 'exact' || p.resolvedHow === 'inferred')).length, resolved.length);
});

test('Wrapped 2026 uses the real ledger only and ships as a page', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..', 'public');
  assert.ok(fs.existsSync(path.join(root, 'wrapped.html')));
  assert.ok(fs.existsSync(path.join(root, 'css', 'wrapped.css')));
  assert.ok(fs.existsSync(path.join(root, 'js', 'wrapped.js')));
  const html = fs.readFileSync(path.join(root, 'wrapped.html'), 'utf8');
  assert.ok(html.includes('GreenBook Wrapped 2026'));
  const js = fs.readFileSync(path.join(root, 'js', 'wrapped.js'), 'utf8');
  assert.ok(js.includes('includeEstimates: false'));
  const off = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: false, real: REAL });
  const y = off.picks.filter((p) => String(p.date || '').slice(0, 4) === '2026' && p.source !== 'x-estimate');
  const s = GB.summarize(y);
  assert.ok(y.length > 0 && Number.isFinite(s.staked) && Number.isFinite(s.profit));
  assert.ok(!y.some((p) => p.source === 'x-estimate'));
});


test('attachResults fills finish (T12, MC, WD) and SG when present', () => {
  const evKey = '2026|rocket classic';
  const results = { events: { [evKey]: { tournament: 'Rocket Classic', completed: true, players: {
    'michael thorbjornsen': { finish: '1', pos: 1, score: '-18', toPar: -18, rounds: 4, status: 'FIN', sg: 2.1, sgOtt: 0.4, sgApp: 0.8, sgArg: 0.2, sgPut: 0.7 },
    'cam davis': { finish: 'MC', pos: null, score: '-2', toPar: -2, rounds: 2, status: 'MC', sg: null },
    'patrick rodgers': { finish: 'WD', pos: null, score: '', toPar: null, rounds: 0, status: 'DNS' }
  } } } };
  const picks = [
    GB.makePick({ date: '2026-07-29', tournament: 'Rocket Classic', pick: 'Michael Thorbjornsen', result: 'win', units: 1, odds: 5200 }),
    GB.makePick({ date: '2026-07-29', tournament: 'Rocket Classic', pick: 'Cam Davis', result: 'loss', units: 0.2 }),
    GB.makePick({ date: '2026-07-29', tournament: 'Rocket Classic', pick: 'Patrick Rodgers', result: 'loss', units: 0.1 }),
    GB.makePick({ date: '2026-07-29', tournament: 'Rocket Classic', pick: 'BET99 bet', result: 'loss', units: 1, source: 'bet99' })
  ];
  GB.attachResults(picks, results);
  assert.strictEqual(picks[0].finish, '1');
  assert.strictEqual(picks[0].sg, 2.1);
  assert.strictEqual(GB.formatSg(picks[0].sg), '+2.1');
  assert.ok(GB.formatSgLine(picks[0]).indexOf('OTT') !== -1);
  assert.strictEqual(picks[1].finish, 'MC');
  assert.strictEqual(picks[2].finish, 'WD');
  assert.ok(!picks[3].finish, 'anonymous BET99 rows are not attached');
});

test('shipped results.js is ESPN finishes for ledger events, no SG yet', () => {
  const vm = require('vm');
  const fp = path.join(__dirname, '..', 'public', 'js', 'results.js');
  assert.ok(fs.existsSync(fp), 'public/js/results.js should be generated');
  const win = {};
  vm.runInNewContext(fs.readFileSync(fp, 'utf8'), { window: win });
  const R = win.GREENBOOK_RESULTS;
  assert.ok(R && R.events && R.source === 'espn-site-api');
  const n = Object.keys(R.events).length;
  assert.ok(n > 200, 'enough events: ' + n);
  const rocket = Object.keys(R.events).find((k) => /rocket classic/.test(k));
  assert.ok(rocket, 'Rocket Classic is present');
  const mt = R.events[rocket].players['michael thorbjornsen'];
  assert.ok(mt && mt.finish, 'Thorbjornsen has a finish at Rocket');
  assert.strictEqual(mt.sg, null);
});

/* ---------- weekly card caption ---------- */
test('caption is short, has the 19+ line, no posting', () => {
  const picks = GB.importText(md).picks.filter((p) => p.tournament === 'Hero World Challenge');
  const c = GB.caption('Hero World Challenge', picks, 'american');
  assert.ok(c.includes('19+. Gamble responsibly.'));
  assert.ok(c.includes('Example Player A Outright +2000 (1u)'));
  assert.ok(c.length <= 280);
  const many = Array.from({ length: 30 }, (_, i) => GB.makePick({ tournament: 't', pick: 'Example Player ' + i, odds: 5000, units: 0.5 }));
  const c2 = GB.caption('A long week', many);
  assert.ok(c2.length <= 280 && c2.includes('more') && c2.includes('19+'));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} passed`);
})();
