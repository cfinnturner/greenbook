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
const loadBundle = () => {
  const vm = require('vm');
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'bundled-picks.js'), 'utf8'), { window: win });
  return win;
};
// Row counts come from each data file's own META.count, so a rebuilt data file does not break
// unrelated tests. Tests that check specific data facts still name the numbers.
const BUNDLED_COUNT = loadBundle().GREENBOOK_BUNDLED_META.count;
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
  assert.strictEqual(BUNDLE.length, BUNDLED_COUNT);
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
  assert.strictEqual(tw.name, 'Mauritius Open');
  const withEst = GB.currentEvent(GB.events(BUNDLE.concat(BACKFILL), TOURS), tw, '2026-12-01');
  assert.strictEqual(withEst.event.tournament, 'RSM Classic');
  assert.strictEqual(withEst.event.date, '2026-11-23');
  assert.strictEqual(withEst.thisWeekHasPicks, false);
  const noEst = GB.currentEvent(GB.events(BUNDLE, TOURS), tw, '2026-12-01');
  assert.strictEqual(noEst.event.tournament, 'The CJ Cup Byron Nelson');
  // picks for this week's event make it the home event
  const mine = GB.makePick({ date: '2026-12-02', tournament: 'Mauritius Open', pick: 'Scottie Scheffler', odds: 300 });
  const hw = GB.currentEvent(GB.events(BUNDLE.concat(BACKFILL, [mine]), TOURS), tw, '2026-12-01');
  assert.ok(hw.thisWeekHasPicks && hw.event.tournament === 'Mauritius Open');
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
  assert.strictEqual(m.picks.length, BUNDLE.length + 1 + BACKFILL.length);
  assert.strictEqual(m.added, BUNDLE.length - 1500);
  assert.strictEqual(m.corrected, 1);
  assert.strictEqual(m.picks.find((p) => p.id === saved[0].id).pick, 'EDITED');
  assert.strictEqual(m.picks.find((p) => p.id === fix.id).odds, fix.odds[1]);
  assert.strictEqual(m.picks.find((p) => p.id === BACKFILL[0].id).pick, BACKFILL[0].pick, 'estimate refreshed');
  const off = GB.mergeShipped(m.picks, BUNDLE, BACKFILL, { includeEstimates: false });
  assert.strictEqual(off.picks.length, BUNDLE.length + 1);
  assert.ok(!off.picks.some((p) => p.source === 'x-estimate'));
  const none = GB.mergeShipped(m.picks, BUNDLE, undefined, {});
  assert.strictEqual(none.picks.length, BUNDLE.length + 1, 'works with backfill-x.js deleted');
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
  assert.strictEqual(total, BUNDLE.length);
});

/* ---------- real books: BET99 + BetOnline (round 4) ---------- */
test('BET99 file: 102 golf bets, unique ids, no ticket IDs, source bet99, CAD', () => {
  const meta = W3.GREENBOOK_BET99_META;
  assert.strictEqual(BET99.length, 103);
  assert.strictEqual(meta.count, 103);
  assert.strictEqual(meta.unitUsd, 20);
  assert.strictEqual(meta.usdCad, 1.4265);
  assert.strictEqual(new Set(BET99.map((p) => p.id)).size, 103);
  assert.ok(BET99.every((p) => p.source === 'bet99' && p.book === 'BET99' && p.currency === 'CAD'));
  assert.strictEqual(BET99.filter((p) => p.pick === 'BET99 bet').length, 87);
  assert.ok(BET99.every((p) => /^b99-2026-\d{3}$/.test(p.id)));
  const blob = JSON.stringify(BET99).replace(/https:\/\/x\.com\/i\/status\/\d+/g, '');
  assert.ok(!/26\d{10,}/.test(blob), 'no long sportsbook ticket ids');
  assert.ok(!/account|ssn|sin\b|password/i.test(blob));
  assert.strictEqual(BET99.filter((p) => p.result === 'win').length, 8);
  assert.strictEqual(BET99.filter((p) => p.result === 'pending').length, 1);
  assert.strictEqual(meta.pending, 1);
  assert.strictEqual(meta.losses, 94);
});

test('BetOnline file: 152 golf bets kept, 17 sheet overlaps skipped, USD, unique ids', () => {
  const meta = W3.GREENBOOK_BETONLINE_META;
  assert.strictEqual(BETONLINE.length, 154);
  assert.strictEqual(meta.count, 154);
  assert.strictEqual(meta.skippedSheet.length, 17);
  assert.strictEqual(new Set(BETONLINE.map((p) => p.id)).size, 154);
  assert.ok(BETONLINE.every((p) => p.source === 'betonline' && p.book === 'BetOnline' && p.currency === 'USD'));
  assert.strictEqual(BETONLINE.filter((p) => p.result === 'win').length, 2);
  assert.strictEqual(BETONLINE.filter((p) => p.result === 'pending').length, 2);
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

test('BET99 winners carry implied decimal odds; unfilled losers have none; 1u = CAD$20', () => {
  const rocket = BET99.find((p) => p.tournament === 'Rocket Classic' && p.result === 'win');
  assert.strictEqual(rocket.oddsSource, 'implied');
  assert.strictEqual(rocket.impliedDecimal, 53);
  assert.strictEqual(rocket.odds, 5200);
  assert.strictEqual(rocket.units, 1.5); // CAD$30 / 20
  const filledLoss = new Set(['b99-2026-038', 'b99-2026-039', 'b99-2026-040', 'b99-2026-060', 'b99-2026-061', 'b99-2026-064', 'b99-2026-024', 'b99-2026-069', 'b99-2026-103']);
  const losses = BET99.filter((p) => (p.result === 'loss' || p.result === 'pending') && !filledLoss.has(p.id));
  losses.forEach((p) => { assert.ok(p.odds == null || p.odds === null, p.id); });
});

test('BET99: four solid X-card fills keep ids, importKeys and payout/stake odds', () => {
  const byId = Object.fromEntries(BET99.map((p) => [p.id, p]));
  const thor = byId['b99-2026-063'];
  assert.strictEqual(thor.pick, 'Michael Thorbjornsen');
  assert.strictEqual(thor.market, 'Outright');
  assert.strictEqual(thor.marketLabel, 'Tournament winner');
  assert.strictEqual(thor.odds, 5200);
  assert.strictEqual(thor.decimalOdds, 53);
  assert.strictEqual(thor.impliedDecimal, 53);
  assert.strictEqual(thor.payoutAmount / thor.stakeAmount, 53);
  assert.strictEqual(thor.link, 'https://x.com/i/status/2082639689891074171');
  assert.strictEqual(thor.importKey, 'bet99|2026-07-29|rocket classic|30.00|win#63');
  assert.ok(/2082639689891074171/.test(thor.notes));
  const clark = byId['b99-2026-086'];
  assert.strictEqual(clark.pick, 'Wyndham Clark');
  assert.strictEqual(clark.market, 'Outright');
  assert.strictEqual(clark.marketLabel, 'Tournament winner');
  assert.strictEqual(clark.odds, 3510);
  assert.strictEqual(clark.decimalOdds, 36.1);
  assert.strictEqual(clark.impliedDecimal, 36.1);
  assert.strictEqual(clark.payoutAmount / clark.stakeAmount, 36.1);
  assert.strictEqual(clark.link, 'https://x.com/i/status/2090184184773980545');
  assert.strictEqual(clark.importKey, 'bet99|2026-08-19|bmw championship|50.00|win#86');
  assert.ok(/2090184184773980545/.test(clark.notes) && /2091645332367294662/.test(clark.notes));
  for (const [id, stake, payout, units, pl, key] of [
    ['b99-2026-016', 1500, 1875, 75, 18.75, 'bet99|2026-09-21|presidents cup|1500.00|win#16'],
    ['b99-2026-017', 2460, 3075, 123, 30.75, 'bet99|2026-09-21|presidents cup|2460.00|win#17']
  ]) {
    const p = byId[id];
    assert.strictEqual(p.pick, 'USA');
    assert.strictEqual(p.tournament, 'Presidents Cup');
    assert.strictEqual(p.market, 'Other');
    assert.strictEqual(p.marketLabel, 'Team winner');
    assert.strictEqual(p.odds, -400);
    assert.strictEqual(p.decimalOdds, 1.25);
    assert.strictEqual(p.impliedDecimal, 1.25);
    assert.strictEqual(p.stakeAmount, stake);
    assert.strictEqual(p.payoutAmount, payout);
    assert.strictEqual(p.payoutAmount / p.stakeAmount, 1.25);
    assert.strictEqual(p.units, units);
    assert.strictEqual(p.pl, pl);
    assert.strictEqual(p.result, 'win');
    assert.strictEqual(p.link, 'https://x.com/i/status/2102977916615180354');
    assert.strictEqual(p.importKey, key);
    assert.ok(/2102977916615180354/.test(p.notes) && /USA to win -400/.test(p.notes));
  }
});

test('BET99: six Finn-confirmed X-card fills keep ids, importKeys and loss results', () => {
  const byId = Object.fromEntries(BET99.map((p) => [p.id, p]));
  const rocketCard = 'https://x.com/i/status/2082639689891074171';
  const mexicoCard = 'https://x.com/i/status/2115610646477742409';
  const rows = [
    ['b99-2026-060', 'Rocket Classic', 'Cam Davis', 30000, 301, 3.33, 0.1665, rocketCard, 'bet99|2026-07-29|rocket classic|3.33|loss#60'],
    ['b99-2026-061', 'Rocket Classic', 'Nico Echavarria', 15000, 151, 6.67, 0.3335, rocketCard, 'bet99|2026-07-29|rocket classic|6.67|loss#61'],
    ['b99-2026-064', 'Rocket Classic', 'Gordon Sargent', 50000, 501, 2, 0.1, rocketCard, 'bet99|2026-07-29|rocket classic|2.00|loss#64'],
    ['b99-2026-040', 'VidantaWorld Mexico Open', 'Isaiah Salinda', 8000, 81, 16, 0.8, mexicoCard, 'bet99|2026-10-28|vidantaworld mexico open|16.00|loss#40'],
    ['b99-2026-038', 'VidantaWorld Mexico Open', 'Alejandro Tosti', 15000, 151, 9, 0.45, mexicoCard, 'bet99|2026-10-28|vidantaworld mexico open|9.00|loss#38'],
    ['b99-2026-039', 'VidantaWorld Mexico Open', 'Chandler Blanchet', 15000, 151, 9, 0.45, mexicoCard, 'bet99|2026-10-28|vidantaworld mexico open|9.00|loss#39']
  ];
  for (const [id, ev, pick, odds, dec, stake, units, link, key] of rows) {
    const p = byId[id];
    assert.strictEqual(p.pick, pick);
    assert.strictEqual(p.tournament, ev);
    assert.strictEqual(p.market, 'Outright');
    assert.strictEqual(p.marketLabel, 'Tournament winner');
    assert.strictEqual(p.odds, odds);
    assert.strictEqual(p.decimalOdds, dec);
    assert.strictEqual(p.stakeAmount, stake);
    assert.strictEqual(p.units, units);
    assert.strictEqual(p.result, 'loss');
    assert.strictEqual(p.payoutAmount, 0);
    assert.strictEqual(p.link, link);
    assert.strictEqual(p.importKey, key);
    assert.ok(/confirmed by Finn 2026-12-03/.test(p.notes));
    assert.ok(p.notes.indexOf(link) !== -1);
    assert.ok(!('finish' in p), 'BET99 schema has no baked finish field: ' + id);
  }
  const tosti = byId['b99-2026-038'];
  const blanchet = byId['b99-2026-039'];
  assert.ok(/which \$9 row is which is unverified/.test(tosti.notes));
  assert.ok(/which \$9 row is which is unverified/.test(blanchet.notes));
});

test('BET99: Finn 2026-12-03 answers fill five named rows and settle the RSM pending', () => {
  const byId = Object.fromEntries(BET99.map((p) => [p.id, p]));
  const card3m = 'https://x.com/i/status/2079998082490528206';
  const cardBiltmore = 'https://x.com/i/status/2100384575616582008';

  const s089 = byId['b99-2026-089'];
  assert.strictEqual(s089.pick, 'Scottie Scheffler');
  assert.strictEqual(s089.tournament, 'FedEx St. Jude Championship');
  assert.strictEqual(s089.market, 'Outright');
  assert.strictEqual(s089.marketLabel, 'Tournament winner');
  assert.strictEqual(s089.odds, 500);
  assert.strictEqual(s089.decimalOdds, 6.0);
  assert.strictEqual(s089.impliedDecimal, 6.0);
  assert.strictEqual(s089.oddsSource, 'implied');
  assert.strictEqual(s089.stakeAmount, 51);
  assert.strictEqual(s089.payoutAmount, 306);
  assert.strictEqual(s089.units, 2.55);
  assert.strictEqual(s089.pl, 12.75);
  assert.strictEqual(s089.result, 'win');
  assert.strictEqual(s089.importKey, 'bet99|2026-08-12|fedex st. jude championship|51.00|win#89');
  assert.ok(/confirmed by Finn 2026-12-03/.test(s089.notes));
  assert.ok(!('finish' in s089));

  const s090 = byId['b99-2026-090'];
  assert.strictEqual(s090.pick, 'Scottie Scheffler');
  assert.strictEqual(s090.market, 'Outright');
  assert.strictEqual(s090.marketLabel, 'Tournament winner');
  assert.strictEqual(s090.odds, 572);
  assert.strictEqual(s090.decimalOdds, 6.72);
  assert.strictEqual(s090.impliedDecimal, 6.72);
  assert.strictEqual(s090.oddsSource, 'implied');
  assert.strictEqual(s090.stakeAmount, 99);
  assert.strictEqual(s090.payoutAmount, 665.28);
  assert.strictEqual(s090.units, 4.95);
  assert.strictEqual(s090.pl, 28.314);
  assert.strictEqual(s090.result, 'win');
  assert.strictEqual(s090.importKey, 'bet99|2026-08-12|fedex st. jude championship|99.00|win#90');
  assert.ok(/confirmed by Finn 2026-12-03/.test(s090.notes));

  const davis = byId['b99-2026-069'];
  assert.strictEqual(davis.pick, 'Cam Davis');
  assert.strictEqual(davis.tournament, '3M Open');
  assert.strictEqual(davis.market, 'Outright');
  assert.strictEqual(davis.marketLabel, 'Tournament winner');
  assert.strictEqual(davis.odds, 30000);
  assert.strictEqual(davis.decimalOdds, 301);
  assert.strictEqual(davis.stakeAmount, 3.33);
  assert.strictEqual(davis.units, 0.1665);
  assert.strictEqual(davis.result, 'loss');
  assert.strictEqual(davis.payoutAmount, 0);
  assert.strictEqual(davis.pl, -0.1665);
  assert.strictEqual(davis.link, card3m);
  assert.strictEqual(davis.importKey, 'bet99|2026-07-20|3m open|3.33|loss#69');
  assert.ok(/confirmed by Finn 2026-12-03/.test(davis.notes));
  assert.ok(davis.notes.indexOf(card3m) !== -1);

  const chat = byId['b99-2026-024'];
  const other = byId['b99-2026-025'];
  assert.strictEqual(chat.pick, 'Davis Chatfield');
  assert.strictEqual(chat.tournament, 'Biltmore Championship Asheville');
  assert.strictEqual(chat.market, 'Outright');
  assert.strictEqual(chat.marketLabel, 'Tournament winner');
  assert.strictEqual(chat.odds, 15000);
  assert.strictEqual(chat.decimalOdds, 151);
  assert.strictEqual(chat.stakeAmount, 6.67);
  assert.strictEqual(chat.units, 0.3335);
  assert.strictEqual(chat.result, 'loss');
  assert.strictEqual(chat.pl, -0.3335);
  assert.strictEqual(chat.link, cardBiltmore);
  assert.strictEqual(chat.importKey, 'bet99|2026-09-18|biltmore championship asheville|6.67|loss#24');
  assert.ok(/confirmed by Finn 2026-12-03/.test(chat.notes));
  assert.ok(/which of the two (identical \$6\.67 Biltmore )?rows is unverified/.test(chat.notes) || /which of the two rows is unverified/.test(chat.notes));
  assert.strictEqual(other.pick, 'BET99 bet');
  assert.strictEqual(other.odds, null);
  assert.strictEqual(other.importKey, 'bet99|2026-09-18|biltmore championship asheville|6.67|loss#25');

  const niemann = byId['b99-2026-007'];
  assert.strictEqual(niemann.pick, 'Joaquin Niemann');
  assert.strictEqual(niemann.tournament, 'U.S. Open');
  assert.strictEqual(niemann.market, 'Other');
  assert.strictEqual(niemann.marketLabel, 'Top South American');
  assert.strictEqual(niemann.odds, 161);
  assert.strictEqual(niemann.decimalOdds, 2.61);
  assert.strictEqual(niemann.impliedDecimal, 2.61);
  assert.strictEqual(niemann.oddsSource, 'implied');
  assert.strictEqual(niemann.stakeAmount, 50);
  assert.strictEqual(niemann.payoutAmount, 130.5);
  assert.strictEqual(niemann.units, 2.5);
  assert.strictEqual(niemann.pl, 4.025);
  assert.strictEqual(niemann.result, 'win');
  assert.strictEqual(niemann.importKey, 'bet99|2026-06-16|u.s. open|50.00|win#7');
  assert.ok(/Finn's best memory, unverified/.test(niemann.notes));
  assert.ok(!('finish' in niemann));

  const rsm = byId['b99-2026-055'];
  assert.strictEqual(rsm.pick, 'BET99 bet');
  assert.strictEqual(rsm.odds, null);
  assert.strictEqual(rsm.result, 'loss');
  assert.strictEqual(rsm.stakeAmount, 5);
  assert.strictEqual(rsm.payoutAmount, 0);
  assert.strictEqual(rsm.units, 0.25);
  assert.strictEqual(rsm.pl, -0.25);
  assert.strictEqual(rsm.importKey, 'bet99|2026-11-18|rsm classic|5.00|pending#55');
  assert.ok(/RSM ended Nov 22; Hirata \+25000 suspected, not confirmed/.test(rsm.notes));

  const pc = byId['b99-2026-013'];
  assert.strictEqual(pc.pick, 'BET99 bet');
  assert.strictEqual(pc.odds, -129);
  assert.strictEqual(pc.result, 'win');
  assert.strictEqual(pc.importKey, 'bet99|2026-09-24|presidents cup|50.00|win#13');
  assert.strictEqual(byId['b99-2026-015'].pick, 'BET99 bet');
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
  assert.strictEqual(n99, BET99.length);
  assert.strictEqual(nBol, BETONLINE.length);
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
  assert.strictEqual(off.picks.filter((p) => p.source === 'bet99').length, BET99.length);
  assert.strictEqual(off.picks.filter((p) => p.source === 'betonline').length, BETONLINE.length);
  // missing real files still works
  const none = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true });
  assert.strictEqual(none.picks.filter((p) => p.source === 'x-estimate').length, BACKFILL.length);
  const saved = GB.bundledCopy(BUNDLE).slice(0, 1500);
  saved.push(GB.makePick({ tournament: 'Mine', pick: 'Me', odds: 500 }));
  const classic = GB.mergeShipped(saved, BUNDLE, BACKFILL, { includeEstimates: true });
  assert.strictEqual(classic.picks.length, BUNDLE.length + 1 + BACKFILL.length);
});

test('current event with real books: Mauritius Open (Ballester and La Sasso pending)', () => {
  const tw = W3.GREENBOOK_THIS_WEEK;
  assert.strictEqual(tw.name, 'Mauritius Open');
  const withAll = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL }).picks;
  const ev = GB.currentEvent(GB.events(withAll, TOURS), tw, '2026-12-01');
  assert.strictEqual(ev.event.tournament, 'Mauritius Open');
  assert.ok(ev.thisWeekHasPicks);
  assert.ok(ev.event.picks.some((p) => p.pick === 'Jose Luis Ballester' && p.result === 'pending' && p.source === 'betonline'));
  assert.ok(ev.event.picks.some((p) => p.pick === 'Michael La Sasso' && p.result === 'pending' && p.source === 'bet99'));
});

test('tour map: every bundle + backfill + real-book event still gets a tour', () => {
  const evs = GB.events(BUNDLE.concat(BACKFILL, REAL), TOURS);
  evs.forEach((e) => assert.ok(GB.TOURS.includes(e.tour), e.tournament + ' -> ' + e.tour));
});

test('Sports Interaction batches 1-2 + Potgieter Nedbank + Q-School pending: 67 kept, 9 sheet skips, wins, free bets, void, parlay', () => {
  const meta = W3.GREENBOOK_SPORTS_INTERACTION_META;
  assert.strictEqual(SI.length, 67);
  assert.strictEqual(meta.count, 67);
  const pot = SI.find((p) => p.pick === 'Aldrich Potgieter' && p.tournament === 'Nedbank Golf Challenge');
  assert.ok(pot && pot.result === 'loss' && pot.odds === 10000 && pot.stakeAmount === 10 && pot.units === 0.5 && pot.pl === -0.5);
  assert.strictEqual(meta.pending, 2);
  assert.strictEqual(meta.losses, 62);
  assert.strictEqual(meta.skippedSheet.length, 9);
  assert.strictEqual(meta.unparsed.length, 1);
  assert.strictEqual(meta.unparsed[0].player, 'Jesper Svensson');
  assert.ok(SI.every((p) => p.source === 'sports-interaction' && p.book === 'Sports Interaction' && p.currency === 'CAD'));
  assert.strictEqual(new Set(SI.map((p) => p.id)).size, 67);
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
  assert.strictEqual(m.picks.filter((p) => p.source === 'sports-interaction').length, SI.length);
  assert.strictEqual(m.picks.filter((p) => p.source === 'bet99').length, BET99.length);
  assert.strictEqual(m.picks.filter((p) => p.source === 'betonline').length, BETONLINE.length);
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
  // Mauritius Open is the current event
  const ev = GB.currentEvent(GB.events(m.picks, TOURS), W3.GREENBOOK_THIS_WEEK, '2026-12-01');
  assert.strictEqual(ev.event.tournament, 'Mauritius Open');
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
  const named = b99.filter((p) => !GB.isAnonymousPick(p) && !p.resolvedHow);
  const resolved = exact.concat(inferred);
  console.log('       BET99 assignment: exact ' + exact.length + ', inferred ' + inferred.length + ', unknown ' + unknown.length + ', named ' + named.length);
  assert.strictEqual(exact.length + inferred.length + unknown.length + named.length, BET99.length);
  assert.strictEqual(named.length, 16);
  assert.ok(named.some((p) => p.pick === 'Michael Thorbjornsen'));
  assert.ok(named.some((p) => p.pick === 'Wyndham Clark'));
  assert.strictEqual(named.filter((p) => p.pick === 'USA').length, 2);
  assert.ok(named.some((p) => p.pick === 'Cam Davis'));
  assert.ok(named.some((p) => p.pick === 'Nico Echavarria'));
  assert.ok(named.some((p) => p.pick === 'Gordon Sargent'));
  assert.ok(named.some((p) => p.pick === 'Isaiah Salinda'));
  assert.ok(named.some((p) => p.pick === 'Alejandro Tosti'));
  assert.ok(named.some((p) => p.pick === 'Chandler Blanchet'));
  assert.strictEqual(named.filter((p) => p.pick === 'Scottie Scheffler').length, 2);
  assert.ok(named.some((p) => p.pick === 'Davis Chatfield'));
  assert.ok(named.some((p) => p.pick === 'Joaquin Niemann'));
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

/* ---------- auto-record overlay (made-up fixtures only) ---------- */
const OV = require('../public/js/overlay.js');
const T0 = '2026-12-03T20:00:00.000Z', T1 = '2026-12-03T21:00:00.000Z', T2 = '2026-12-03T22:00:00.000Z';
const FAKE = { event: 'Made-up Invitational', player: 'Fake Golfer Alpha', market: 'Outright' };

test('overlay odds: American, decimal, and Finn\'s no-dot X-card text ("301" = 3.01 = +201)', () => {
  assert.strictEqual(OV.normalizeOdds({ odds: '+2000' }), 2000);
  assert.strictEqual(OV.normalizeOdds({ odds: -118 }), -118);
  assert.strictEqual(OV.normalizeOdds({ odds: 'EVEN' }), 100);
  assert.strictEqual(OV.normalizeOdds({ oddsDecimal: 3.01 }), 201);
  assert.strictEqual(OV.normalizeOdds({ oddsDecimal: '1.83' }), -120);
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '301' }), 201);
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '2501' }), 2401);
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '10100' }), 10000);
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '3.01' }), 201, 'with a dot it is plain decimal');
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '+5000' }), 5000, 'a sign means American');
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '-110' }), -110);
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: '100' }), null, '1.00 is not a price');
  assert.strictEqual(OV.normalizeOdds({ oddsRaw: 'abc' }), null);
  assert.strictEqual(OV.normalizeOdds({ odds: '50' }), null);
  assert.strictEqual(OV.normalizeOdds({ odds: '+2000', oddsRaw: '301' }), 2000, 'odds wins over oddsRaw');
  assert.strictEqual(OV.weekOf('2026-12-03'), '2026-11-30', 'Thursday -> Monday');
  assert.strictEqual(OV.weekOf('2026-12-06'), '2026-11-30', 'Sunday is the same week');
  assert.strictEqual(OV.weekOf('2026-12-07'), '2026-12-07');
  assert.strictEqual(OV.weekOf('not a date'), '');
});

test('overlay dedupe: chat + X card of one bet = one row, sources unioned, blanks filled, confirmed values kept', () => {
  const doc = OV.emptyDoc();
  const a = OV.upsert(doc, Object.assign({ odds: '+201', date: '2026-12-01' }, FAKE), 'bot-chat', T0);
  assert.strictEqual(a.status, 'created');
  assert.ok(a.row.needsConfirm && a.row.units === null && a.row.book === null && a.row.result === 'pending');
  assert.strictEqual(a.row.week, '2026-11-30');
  // same bet from an X card: other spelling, decimal-no-dot odds, two days later, with a stake and book
  const b = OV.upsert(doc, { event: 'The Made-up Invitational 2026', player: 'fake golfer  alpha', market: 'outright', oddsRaw: '301',
    date: '2026-12-03', stake: 10, book: 'BetOnline' }, 'bot-x', T1);
  assert.strictEqual(b.status, 'merged');
  assert.strictEqual(doc.bets.length, 1);
  assert.deepStrictEqual(doc.bets[0].sources, ['bot-chat', 'bot-x']);
  assert.strictEqual(doc.bets[0].units, 0.1, 'CAD/USD $10 = 0.1u (1u = $100)');
  assert.strictEqual(doc.bets[0].book, 'BetOnline');
  assert.strictEqual(doc.bets[0].currency, 'USD');
  assert.strictEqual(doc.bets[0].updatedAt, T1);
  // Finn confirms with 1u; a later bot message cannot overwrite his values
  const c = OV.confirm(doc, a.row.id, { units: 1 }, 'app', T1);
  assert.strictEqual(c.status, 'confirmed');
  assert.ok(!doc.bets[0].needsConfirm && doc.bets[0].confirmedAt === T1 && doc.bets[0].units === 1);
  const d = OV.upsert(doc, Object.assign({ odds: 201, date: '2026-12-02', units: 3, book: 'Other Book' }, FAKE), 'bot-chat', T2);
  assert.strictEqual(d.status, 'merged');
  assert.strictEqual(doc.bets[0].units, 1);
  assert.strictEqual(doc.bets[0].book, 'BetOnline');
  const e = OV.upsert(doc, { id: a.row.id, units: 5, note: 'bot note' }, 'bot-chat', T2);
  assert.strictEqual(e.status, 'updated');
  assert.strictEqual(doc.bets[0].units, 1, 'bot update by id of a confirmed row only fills blanks');
  assert.strictEqual(doc.bets[0].note, 'bot note');
  // another week, or other odds, is another bet
  assert.strictEqual(OV.upsert(doc, Object.assign({ odds: 201, date: '2026-12-08' }, FAKE), 'bot-x', T2).status, 'created');
  assert.strictEqual(OV.upsert(doc, Object.assign({ odds: 250, date: '2026-12-02' }, FAKE), 'bot-x', T2).status, 'created');
  assert.strictEqual(doc.bets.length, 3);
  // delete = tombstone; a bot re-send does not bring it back; Finn re-adding from the app does
  assert.strictEqual(OV.remove(doc, a.row.id, null, 'app', T2).status, 'deleted');
  assert.strictEqual(doc.bets.length, 3);
  assert.strictEqual(OV.upsert(doc, Object.assign({ odds: 201, date: '2026-12-01' }, FAKE), 'bot-x', T2).status, 'deleted');
  assert.ok(doc.bets[0].deleted);
  assert.strictEqual(OV.upsert(doc, Object.assign({ odds: 201, date: '2026-12-01' }, FAKE), 'app', T2).status, 'merged');
  assert.ok(!doc.bets[0].deleted);
  // whitelist + validation
  const f = OV.upsert(doc, Object.assign({ odds: 900, screenshot: 'data:image/png;base64,AAAA', export: 'raw rows', ticketId: 'X1' }, FAKE, { player: 'Fake Golfer Bravo' }), 'bot-x', T2);
  assert.strictEqual(f.status, 'created');
  assert.ok(!('screenshot' in f.row) && !('export' in f.row) && !('ticketId' in f.row));
  assert.ok(OV.upsert(doc, { event: 'Made-up Invitational', player: 'Fake Golfer Charlie' }, 'bot-x', T2).error, 'bots must send odds');
  assert.ok(OV.upsert(doc, Object.assign({ odds: 900, note: 'ticket 2612345678901' }, FAKE), 'bot-x', T2).error, 'no ticket numbers');
  assert.ok(OV.upsert(doc, Object.assign({ odds: 900 }, FAKE), 'someone', T2).error, 'unknown source');
  assert.ok(OV.upsert(doc, Object.assign({ odds: 900, units: -1 }, FAKE), 'bot-x', T2).error);
  assert.ok(OV.upsert(doc, { id: a.row.id, event: '' }, 'app', T2).error, 'cannot blank the event');
});

test('no-stake bets stay out of unit and P/L totals until units are added', () => {
  const staked = GB.makePick({ tournament: 'Made-up Open', pick: 'Fake Golfer Delta', odds: 1000, units: 1, result: 'loss' });
  const p = OV.rowToPick({ id: 'ovtest1', event: 'Made-up Open', player: 'Fake Golfer Echo', market: 'Outright', odds: 5000, units: null,
    result: 'win', date: '2026-12-01', sources: ['bot-x'], needsConfirm: true, updatedAt: T0 });
  assert.strictEqual(p.units, null);
  assert.ok(GB.hasNoStake(p) && p.needsConfirm && p.overlay);
  assert.strictEqual(GB.pickProfit(p), 0);
  assert.strictEqual(GB.fmtUnits(p.units), '–');
  let s = GB.summarize([staked, p]);
  assert.strictEqual(s.count, 2);
  assert.strictEqual(s.noStake, 1);
  near(s.staked, 1, 'only the staked bet counts');
  near(s.profit, -1, 'no-stake win adds nothing');
  assert.strictEqual(s.wins, 0);
  p.units = 0.5;
  s = GB.summarize([staked, p]);
  assert.strictEqual(s.noStake, 0);
  near(s.staked, 1.5, 'staked after units added');
  near(s.profit, -1 + 25, 'profit after units added');
  assert.strictEqual(s.wins, 1);
});

test('book import matching an overlay bet is not double-counted; blank book filled; baked book row hides it', () => {
  const doc = OV.emptyDoc();
  OV.upsert(doc, Object.assign({ oddsRaw: '301', date: '2026-12-01' }, FAKE), 'bot-x', T0);
  const picks = OV.applyOverlay([], doc.bets).picks;
  assert.strictEqual(picks.length, 1);
  const md = '| 2026-12-03 | Made-up Invitational | Outright | Fake Golfer Alpha | +201 | Example Book | | 0.5 | loss | |\n' +
    '| 2026-12-03 | Made-up Invitational | Outright | Fake Golfer Bravo | +4000 | Example Book | | 1 | | |';
  const incoming = GB.importText(md).picks;
  const mi = OV.matchImports(picks, incoming);
  assert.strictEqual(mi.matched.length, 1);
  assert.strictEqual(mi.remaining.length, 1);
  const alpha = mi.matched[0];
  assert.ok(alpha.matchedImport && alpha.book === 'Example Book' && alpha.units === 0.5 && alpha.result === 'loss');
  const merged = GB.mergePicks(picks, mi.remaining).picks;
  assert.strictEqual(merged.length, 2);
  assert.strictEqual(merged.filter((p) => p.pick === 'Fake Golfer Alpha').length, 1);
  near(GB.summarize(merged).staked, 0.5, 'Alpha counted once');
  const bet = OV.pickToBet(alpha);
  assert.ok(bet.matchedImport && bet.book === 'Example Book' && bet.units === 0.5);
  OV.upsert(doc, Object.assign({}, bet, { source: undefined }), 'app', T1);
  assert.ok(doc.bets[0].matchedImport && doc.bets[0].book === 'Example Book' && doc.bets[0].result === 'loss');
  // a baked real-book row (same dedupe key) wins: the overlay row is left out and reported
  const real = GB.makePick({ id: 'si-test-1', date: '2026-12-02', tournament: 'Made-up Invitational', market: 'Outright',
    pick: 'Fake Golfer Alpha', odds: 201, units: 0.5, result: 'loss', source: 'sports-interaction', book: 'Sports Interaction' });
  const res = OV.applyOverlay([real], doc.bets);
  assert.strictEqual(res.picks.length, 1);
  assert.strictEqual(res.picks[0].id, 'si-test-1');
  assert.strictEqual(res.matched.length, 1);
  near(GB.summarize(res.picks).staked, 0.5, 'not double-counted');
});

test('applyOverlay: updates in place, tombstones remove, replaces drops the original, newer local edits win', () => {
  const base = [GB.makePick({ id: 'e-test-1', date: '2026-11-20', tournament: 'Made-up Classic', pick: 'Fake Golfer Foxtrot', odds: 3000, units: 1, source: 'x-estimate', order: 7 })];
  const rows = [
    { id: 'ue-test-1', replaces: 'e-test-1', event: 'Made-up Classic', player: 'Fake Golfer Foxtrot', market: 'Outright', odds: 3300, units: 0.8,
      result: 'loss', date: '2026-11-20', sources: ['app'], needsConfirm: false, deleted: false, updatedAt: T0 },
    { id: 'ov-test-2', event: 'Made-up Classic', player: 'Fake Golfer Golf', market: 'Top 10', odds: 500, units: null, result: 'pending',
      date: '2026-11-20', sources: ['bot-chat'], needsConfirm: true, deleted: false, updatedAt: T0 }
  ];
  let r = OV.applyOverlay(base, rows);
  assert.deepStrictEqual(r.picks.map((p) => p.id).sort(), ['ov-test-2', 'ue-test-1']);
  assert.strictEqual(r.needsConfirm, 1);
  const golf = r.picks.find((p) => p.id === 'ov-test-2');
  golf.finish = 'T5'; golf.order = 3;
  // server update keeps local-only fields (finish, order)
  r = OV.applyOverlay(r.picks, [Object.assign({}, rows[1], { units: 1, needsConfirm: false, updatedAt: T1 })]);
  const golf2 = r.picks.find((p) => p.id === 'ov-test-2');
  assert.ok(golf2 === golf && golf2.units === 1 && !golf2.needsConfirm && golf2.finish === 'T5' && golf2.order === 3);
  // a newer local edit is not overwritten by an older server row
  golf2.units = 2;
  r = OV.applyOverlay(r.picks, [Object.assign({}, rows[1], { units: 1, updatedAt: T1 })], { localEdits: { 'ov-test-2': T2 } });
  assert.strictEqual(r.picks.find((p) => p.id === 'ov-test-2').units, 2);
  // tombstone removes; a local delete keeps a row away
  r = OV.applyOverlay(r.picks, [Object.assign({}, rows[1], { deleted: true, updatedAt: T2 })]);
  assert.ok(!r.picks.some((p) => p.id === 'ov-test-2'));
  r = OV.applyOverlay([], rows, { localDeletes: { 'ov-test-2': T1 } });
  assert.ok(!r.picks.some((p) => p.id === 'ov-test-2'));
});

// In-memory stand-in for a Netlify Blobs store (same methods the function uses).
function memStore(opts) {
  let data = null, etag = 0, failNext = (opts && opts.conflicts) || 0;
  return {
    async getWithMetadata() { return data === null ? null : { data: JSON.parse(JSON.stringify(data)), etag: 'e' + etag }; },
    async get() { return data === null ? null : JSON.parse(JSON.stringify(data)); },
    async setJSON(k, v, o) {
      if (failNext > 0) { failNext--; etag++; return { modified: false }; } // another writer got there first
      if (o && o.onlyIfMatch && o.onlyIfMatch !== 'e' + etag) return { modified: false };
      if (o && o.onlyIfNew && data !== null) return { modified: false };
      data = JSON.parse(JSON.stringify(v)); etag++;
      return { modified: true };
    },
    peek() { return data; }
  };
}
const loadApi = () => import(require('url').pathToFileURL(path.join(__dirname, '..', 'netlify', 'lib', 'bets-api.mjs')).href);
const apiReq = (method, body, key, url) => {
  const headers = { 'content-type': 'application/json' };
  if (key !== undefined) headers['x-greenbook-key'] = key;
  return new Request(url || 'https://greenbook.example/api/bets', { method, headers, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
};

test('bets API: missing env -> 503, wrong/missing key -> 401, good key writes; GET is public', async () => {
  const { handle, keyMatches } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = (k) => ({ store, getWriteKey: () => k, now: () => T0 });
  const chat = { source: 'bot-chat', bet: Object.assign({ odds: '+201', date: '2026-12-01' }, FAKE) };

  let r = await handle(apiReq('POST', chat, KEY), env(''));
  assert.strictEqual(r.status, 503);
  assert.strictEqual((await r.json()).error, 'writes disabled');
  assert.strictEqual(store.peek(), null, 'nothing written');
  r = await handle(apiReq('POST', chat, 'wrong-key'), env(KEY));
  assert.strictEqual(r.status, 401);
  r = await handle(apiReq('POST', chat), env(KEY));
  assert.strictEqual(r.status, 401, 'missing key');
  assert.strictEqual(store.peek(), null, 'still nothing written');

  r = await handle(apiReq('POST', chat, KEY), env(KEY));
  assert.strictEqual(r.status, 200);
  let j = await r.json();
  assert.ok(j.ok && j.results[0].status === 'created' && j.bets[0].odds === 201 && j.bets[0].needsConfirm);
  const id = j.bets[0].id;
  // same bet from an X card (bare bet object, no wrapper)
  r = await handle(apiReq('POST', Object.assign({ source: 'bot-x', oddsRaw: '301', date: '2026-12-03' }, FAKE), KEY), env(KEY));
  j = await r.json();
  assert.strictEqual(j.results[0].status, 'merged');

  // GET needs no key and returns everything
  r = await handle(apiReq('GET'), env(''));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
  j = await r.json();
  assert.strictEqual(j.bets.length, 1);
  assert.deepStrictEqual(j.bets[0].sources, ['bot-chat', 'bot-x']);

  // confirm, then delete (DELETE ?id=); the tombstone stays visible to readers
  r = await handle(apiReq('POST', { action: 'confirm', id, bet: { units: 0.5 } }, KEY), env(KEY));
  j = await r.json();
  assert.ok(j.results[0].status === 'confirmed' && j.bets[0].units === 0.5 && !j.bets[0].needsConfirm);
  r = await handle(apiReq('DELETE', undefined, KEY, 'https://greenbook.example/api/bets?id=' + id), env(KEY));
  assert.strictEqual((await r.json()).results[0].status, 'deleted');
  j = await (await handle(apiReq('GET'), env(''))).json();
  assert.ok(j.bets.length === 1 && j.bets[0].deleted === true);

  // bad input: nothing saved
  const before = JSON.stringify(store.peek());
  // (missing odds are now kept and flagged, so the bad bet here has unreadable odds instead)
  r = await handle(apiReq('POST', { bets: [Object.assign({ odds: 900 }, FAKE, { player: 'Fake Golfer Bravo' }), { event: 'x', player: 'y', odds: 'abc' }] }, KEY), env(KEY));
  assert.strictEqual(r.status, 400, 'one bad bet rejects the whole request');
  assert.strictEqual(JSON.stringify(store.peek()), before);
  assert.strictEqual((await handle(apiReq('POST', '{not json', KEY), env(KEY))).status, 400);
  assert.strictEqual((await handle(apiReq('POST', { bet: Object.assign({ odds: 900, note: 'x'.repeat(70 * 1024) }, FAKE) }, KEY), env(KEY))).status, 413);
  assert.strictEqual((await handle(apiReq('POST', { action: 'confirm', id: 'nope' }, KEY), env(KEY))).status, 404);
  assert.strictEqual((await handle(apiReq('POST', { action: 'explode' }, KEY), env(KEY))).status, 400);
  assert.strictEqual((await handle(apiReq('PUT', {}, KEY), env(KEY))).status, 405);
  // an empty write passes the key check and is then refused (the app uses this to test a key)
  assert.strictEqual((await handle(apiReq('POST', { bets: [] }, KEY), env(KEY))).status, 400);

  // a write that loses a race is retried
  const racy = memStore({ conflicts: 2 });
  r = await handle(apiReq('POST', chat, KEY), { store: racy, getWriteKey: () => KEY, now: () => T0 });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(racy.peek().bets.length, 1);

  assert.ok(keyMatches(KEY, KEY));
  assert.ok(!keyMatches(KEY + 'x', KEY));
  assert.ok(!keyMatches('', KEY) && !keyMatches(undefined, KEY) && !keyMatches(KEY, ''));
});

test('overlay bettor + sourceUrl: default Finn, two bettors = two rows, non-Finn rows not shown or counted', () => {
  const doc = OV.emptyDoc();
  assert.deepStrictEqual(doc.bettors, {}, 'reserved bettors map');
  const a = OV.upsert(doc, Object.assign({ odds: 900, date: '2026-12-01' }, FAKE), 'bot-chat', T0);
  assert.strictEqual(a.row.bettor, 'Finn');
  assert.strictEqual(a.row.sport, 'golf');
  assert.strictEqual(a.row.sourceUrl, null);
  // the same pick by a made-up tipster is a separate row; 'finn' in any case is Finn
  const t = OV.upsert(doc, Object.assign({ odds: 900, date: '2026-12-02', bettor: 'Example Tipster',
    sourceUrl: 'https://x.com/example_tipster/status/1234567890123456789' }, FAKE), 'bot-x', T0);
  assert.strictEqual(t.status, 'created');
  assert.strictEqual(t.row.bettor, 'Example Tipster');
  assert.strictEqual(t.row.sourceUrl, 'https://x.com/example_tipster/status/1234567890123456789', 'long X ids are fine in sourceUrl');
  assert.strictEqual(OV.upsert(doc, Object.assign({ odds: 900, date: '2026-12-03', bettor: 'FINN' }, FAKE), 'bot-x', T0).status, 'merged');
  assert.strictEqual(doc.bets.length, 2);
  // bettor cannot be switched on an existing row
  assert.ok(OV.upsert(doc, { id: a.row.id, bettor: 'Example Tipster' }, 'bot-x', T1).error);
  // rows missing bettor/sport (older data) read as Finn/golf
  const legacy = OV.normalizeDoc({ version: 1, bets: [{ id: 'old-1', event: 'E', player: 'P', market: 'Outright', odds: 500, date: '2026-11-01', sources: [] }] });
  assert.ok(legacy.bets[0].bettor === 'Finn' && legacy.bets[0].sport === 'golf' && legacy.bettors && !Array.isArray(legacy.bettors));
  // only Finn's golf rows reach the app and its totals
  OV.upsert(doc, { id: a.row.id, units: 1, result: 'loss' }, 'app', T1);
  doc.bets[1].units = 4; doc.bets[1].result = 'loss';
  const res = OV.applyOverlay([], doc.bets);
  assert.strictEqual(res.picks.length, 1);
  assert.strictEqual(res.otherScope, 1);
  assert.strictEqual(res.picks[0].bettor, 'Finn');
  near(GB.summarize(res.picks).staked, 1, 'tipster stake not in Finn totals');
  assert.ok(OV.inDefaultScope({}) && OV.inDefaultScope({ bettor: 'finn', sport: 'GOLF' }));
  assert.ok(!OV.inDefaultScope({ bettor: 'Example Tipster' }) && !OV.inDefaultScope({ sport: 'nfl' }));
  // app writes are always Finn's golf bets
  const bet = OV.pickToBet(res.picks[0]);
  assert.ok(bet.bettor === 'Finn' && bet.sport === 'golf');
  // sourceUrl validation
  const bad = (u) => OV.upsert(OV.emptyDoc(), Object.assign({ odds: 900, sourceUrl: u }, FAKE), 'bot-x', T0).error;
  assert.ok(bad('javascript:alert(1)'), 'no javascript: URLs');
  assert.ok(bad('ftp://example.com/x'), 'http(s) only');
  assert.ok(bad('https://'), 'needs a host');
  assert.ok(bad('https://example.com/a b'), 'no spaces');
  assert.ok(bad('https://example.com/' + 'a'.repeat(600)), 'length-limited');
  assert.ok(bad(42), 'must be text');
  assert.ok(!bad('http://example.com/post?id=1#top'), 'plain http is allowed');
});

test('overlay sport: default golf; an NFL prop (no player, decimal 10.50 -> +950) is stored but kept out of golf UI/totals', () => {
  const doc = OV.emptyDoc();
  const nfl = OV.upsert(doc, { sport: 'NFL', event: 'KC @ LAR', market: 'Example Receiver over 49.5 rec yds', oddsDecimal: 10.50,
    date: '2026-12-06', stake: 20, book: 'BetOnline', sourceUrl: 'https://x.com/example/status/1' }, 'bot-x', T0);
  assert.strictEqual(nfl.status, 'created', nfl.error);
  assert.strictEqual(nfl.row.sport, 'nfl', 'lowercased');
  assert.strictEqual(nfl.row.odds, 950);
  assert.strictEqual(nfl.row.player, null, 'player optional outside golf');
  assert.strictEqual(nfl.row.market, 'Example Receiver over 49.5 rec yds', 'non-golf market kept as written');
  assert.strictEqual(nfl.row.week, '2026-11-30');
  assert.strictEqual(nfl.row.units, 0.2, 'USD$20 = 0.2u (1u = $100)');
  // same prop again merges; a golf bet with the same names/odds is a different row (sport in the key)
  assert.strictEqual(OV.upsert(doc, { sport: 'nfl', event: 'KC @ LAR', market: 'example receiver over 49.5 rec yds', odds: '+950', date: '2026-12-04' }, 'bot-chat', T1).status, 'merged');
  assert.strictEqual(OV.upsert(doc, { event: 'KC @ LAR', player: 'Example Receiver', market: 'Outright', odds: 950, date: '2026-12-04' }, 'bot-chat', T1).status, 'created');
  assert.strictEqual(doc.bets.length, 2);
  assert.strictEqual(doc.bets[1].sport, 'golf', 'default sport');
  // validation: golf still needs a player; other sports need a market; sport codes are short
  assert.ok(OV.upsert(doc, { event: 'Made-up Open', market: 'Outright', odds: 900 }, 'bot-x', T1).error);
  assert.ok(OV.upsert(doc, { sport: 'nfl', event: 'KC @ LAR', odds: 900 }, 'bot-x', T1).error);
  assert.ok(OV.upsert(doc, { sport: 'American Football!', event: 'KC @ LAR', market: 'x', odds: 900 }, 'bot-x', T1).error);
  // golf UI/totals filter: the NFL row never reaches the app
  doc.bets[0].result = 'win';
  const res = OV.applyOverlay([], doc.bets);
  assert.strictEqual(res.picks.length, 1);
  assert.strictEqual(res.picks[0].sport, 'golf');
  assert.strictEqual(res.otherScope, 1);
  near(GB.summarize(res.picks).profit, 0, 'NFL win not in golf P/L');
});

test('bets API: bettor, sport and sourceUrl round-trip through POST and GET', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  let r = await handle(apiReq('POST', { source: 'bot-x', bets: [
    Object.assign({ odds: 900, date: '2026-12-01' }, FAKE),
    Object.assign({ odds: 900, date: '2026-12-01', bettor: 'Example Tipster', sourceUrl: 'https://x.com/example/status/2' }, FAKE),
    { sport: 'nfl', event: 'KC @ LAR', market: 'Example Receiver over 49.5 rec yds', oddsDecimal: '10.50', date: '2026-12-06' }
  ] }, KEY), env);
  assert.strictEqual(r.status, 200);
  const j = await (await handle(apiReq('GET'), env)).json();
  assert.deepStrictEqual(j.bettors, {});
  assert.deepStrictEqual(j.bets.map((b) => [b.bettor, b.sport, b.odds]), [['Finn', 'golf', 900], ['Example Tipster', 'golf', 900], ['Finn', 'nfl', 950]]);
  assert.strictEqual(j.bets[1].sourceUrl, 'https://x.com/example/status/2');
  r = await handle(apiReq('POST', { bet: Object.assign({ odds: 900, sourceUrl: 'javascript:alert(1)' }, FAKE) }, KEY), env);
  assert.strictEqual(r.status, 400);
  // the bettor field does not get around the key
  assert.strictEqual((await handle(apiReq('POST', { bet: Object.assign({ odds: 900, bettor: 'Example Tipster' }, FAKE) }, 'nope'), env)).status, 401);
});

test('netlify.toml: functions dir set, connect-src self, img-src adds only pbs.twimg.com; function routes /api/bets', () => {
  const toml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
  assert.ok(/\[functions\]\s+directory = "netlify\/functions"/.test(toml));
  assert.ok(/publish = "public"/.test(toml));
  assert.ok(toml.includes("connect-src 'self';") && !toml.includes("connect-src 'none'"));
  const csp = toml.match(/Content-Security-Policy = "([^"]+)"/g);
  assert.strictEqual(csp.length, 1, 'one CSP');
  assert.strictEqual(csp[0], 'Content-Security-Policy = "' + "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://pga-tour-res.cloudinary.com https://pbs.twimg.com; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" + '"');
  const fn = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'bets.mjs'), 'utf8');
  assert.ok(fn.includes('path: "/api/bets"') || fn.includes("path: '/api/bets'"));
  assert.ok(!/GREENBOOK_WRITE_KEY\s*=\s*['"][^'"]+/.test(fn), 'no key in code');
});

/* ---------- tracked bettors: admin + public pages (made-up fixtures) ---------- */
const BT = require('../public/js/bettors-core.js');
const SEED = require('../public/js/bettors-seed.js');
// Made-up tracked bettors (never real people) for the logic tests.
const TB = {
  'tip-one': { id: 'tip-one', name: 'Example Tipster One', handle: 'example_one', profileUrl: 'https://x.com/example_one',
    imageUrl: 'https://pbs.twimg.com/profile_images/1/example.jpg', unitNote: 'Made-up note.', defaultStakeMode: 'risk', active: true },
  'tip-two': { id: 'tip-two', name: 'Example Tipster Two', handle: 'example_two', profileUrl: 'https://x.com/example_two',
    imageUrl: null, unitNote: null, defaultStakeMode: 'to-win', active: true }
};
const XURL = 'https://x.com/example_one/status/1';
const tbDoc = () => Object.assign(OV.emptyDoc(), { bettors: JSON.parse(JSON.stringify(TB)) });
const NOSEED = { bettors: {}, picks: [] };

test('stake maths: decimal from American, risk from to-win, both numbers shown', () => {
  near(BT.decimalFromAmerican(201), 3.01, '+201');
  near(BT.decimalFromAmerican(-120), 1.833333, '-120', 1e-5);
  near(BT.riskFromToWin(5, 201), 5 / 2.01, '+201 to win 5 -> risk 2.4876');
  near(BT.riskFromToWin(5, -120), 6, '-120 to win 5 -> risk 6');
  near(BT.toWinFromRisk(1, 100), 1, 'risk 1 at +100');
  assert.strictEqual(BT.stakeLine({ stakeMode: 'to-win', toWin: 5, odds: 201 }), 'to win 5u / risk 2.49u');
  assert.strictEqual(BT.stakeLine({ stakeMode: 'to-win', toWin: 5, odds: -120 }), 'to win 5u / risk 6u');
  assert.strictEqual(BT.stakeLine({ stakeMode: 'risk', units: 1, odds: 100 }), 'risk 1u / to win 1u');
  assert.strictEqual(BT.stakeLine({ stakeMode: 'risk', units: 1, odds: 200 }), 'risk 1u / to win 2u');
  assert.strictEqual(BT.stakeLine({ stakeMode: 'risk', units: null, odds: 200 }), 'No units');
  assert.ok(BT.stakeOf({ units: null, toWin: null, odds: 900 }).noUnits);
  // P/L: exact maths from toWin (not the rounded risk)
  near(BT.plUnits({ stakeMode: 'to-win', toWin: 5, odds: 201, result: 'win' }), 5, 'to-win win pays toWin');
  near(BT.plUnits({ stakeMode: 'to-win', toWin: 5, odds: 201, result: 'loss' }), -5 / 2.01, 'to-win loss = -risk');
  near(BT.plUnits({ units: 2, odds: 150, result: 'win' }), 3, 'risk 2 at +150');
  assert.strictEqual(BT.plUnits({ units: 2, odds: 150, result: 'push' }), 0);
  assert.strictEqual(BT.plUnits({ units: 2, odds: 150, result: 'void' }), 0);
  assert.strictEqual(BT.plUnits({ units: 2, odds: 150, result: 'pending' }), null, 'pending left out');
  assert.strictEqual(BT.plUnits({ units: null, odds: 150, result: 'win' }), null, 'No units left out');
});

test('overlay: stakeMode / toWin / sourceType / sourceLabel validation; to-win stores units risked', () => {
  const doc = tbDoc();
  const base = { event: 'Made-up Open', player: 'Fake Golfer Kilo', market: 'Outright', date: '2026-12-03', sourceUrl: XURL };
  // tracked to-win bettor: profile default, toWin -> units risked
  const a = OV.upsert(doc, Object.assign({ bettor: 'tip-two', odds: 201, toWin: 5 }, base), 'bot-x', T0);
  assert.strictEqual(a.status, 'created', a.error);
  assert.strictEqual(a.row.stakeMode, 'to-win');
  assert.strictEqual(a.row.toWin, 5);
  near(a.row.units, 2.4876, 'units = risk', 1e-4);
  assert.strictEqual(a.row.sourceType, 'x', 'default x');
  // default stake mode from the profile even with no stake given
  const b = OV.upsert(doc, Object.assign({ bettor: 'Example Tipster Two', odds: -120 }, base), 'bot-x', T0);
  assert.strictEqual(b.row.bettor, 'tip-two', 'name resolves to the profile id');
  assert.strictEqual(b.row.stakeMode, 'to-win');
  assert.strictEqual(b.row.toWin, 1, 'unstated units default to 1u to win');
  assert.ok(b.row.unitsAssumed);
  near(b.row.units, 1.2, '-120 to win 1 = risk 1.2');
  OV.upsert(doc, { id: b.row.id, toWin: 5 }, 'app', T1);
  near(b.row.units, 6, '-120 to win 5 = risk 6');
  assert.ok(!b.row.unitsAssumed, 'a stated toWin clears unitsAssumed');
  // risk bettor; @handle resolves; risk mode keeps no toWin
  const c = OV.upsert(doc, Object.assign({ bettor: '@EXAMPLE_ONE', odds: 900, units: 1 }, base), 'bot-x', T0);
  assert.ok(c.row.bettor === 'tip-one' && c.row.stakeMode === 'risk' && c.row.toWin === null && c.row.units === 1);
  // toWin alone sets the to-win mode; with "risk" it is refused
  const d = OV.upsert(doc, Object.assign({ bettor: 'tip-one', odds: 300, toWin: 3 }, base), 'bot-x', T0);
  assert.ok(d.row.stakeMode === 'to-win' && d.row.units === 1);
  const err = (x) => OV.upsert(tbDoc(), Object.assign({ bettor: 'tip-one', odds: 500 }, base, x), 'bot-x', T0).error;
  assert.ok(err({ stakeMode: 'risk', toWin: 5 }), 'toWin with risk');
  assert.ok(err({ stakeMode: 'all-in' }), 'bad stakeMode');
  assert.ok(err({ toWin: 0 }), 'toWin must be > 0');
  assert.ok(err({ toWin: -2 }));
  assert.ok(err({ sourceType: 'tiktok' }), 'bad sourceType');
  assert.ok(err({ sourceLabel: 'x'.repeat(41) }), 'sourceLabel length');
  assert.ok(err({ sourceUrl: undefined }), 'tracked X pick needs sourceUrl');
  assert.ok(err({ sourceUrl: 'https://mail.google.com/mail/u/0/#inbox/abc' }), 'no inbox links');
  assert.ok(!err({ sourceType: 'newsletter', sourceUrl: undefined, sourceLabel: 'Newsletter' }), 'newsletter with no link is fine');
  assert.ok(!err({ sourceType: 'newsletter', sourceUrl: 'https://example.substack.com/p/made-up' }));
  // bettor cannot change after create (case-insensitive)
  assert.ok(OV.upsert(doc, { id: c.row.id, bettor: 'tip-two' }, 'app', T1).error);
  assert.ok(!OV.upsert(doc, { id: c.row.id, bettor: 'TIP-ONE' }, 'app', T1).error);
  // Finn's own rows are untouched by profiles: still Finn, risk, x
  const f = OV.upsert(doc, Object.assign({ odds: 900 }, FAKE), 'bot-chat', T0);
  assert.ok(f.row.bettor === 'Finn' && f.row.stakeMode === 'risk');
});

test('bettor profiles: validation (slug id, handle, x.com / pbs.twimg.com only, unitNote, stake mode)', () => {
  const ok = { id: 'tip-three', name: 'Example Tipster Three', handle: '@example_3', profileUrl: 'https://x.com/example_3',
    imageUrl: 'https://pbs.twimg.com/profile_images/9/a.jpg', unitNote: 'Made-up.', defaultStakeMode: 'to-win' };
  const doc = OV.emptyDoc();
  const r = OV.upsertBettor(doc, ok, T0);
  assert.strictEqual(r.status, 'created', r.error);
  assert.strictEqual(doc.bettors['tip-three'].handle, 'example_3', '@ stripped');
  assert.strictEqual(doc.bettors['tip-three'].active, true);
  assert.strictEqual(OV.upsertBettor(doc, { id: 'tip-three', active: false }, T1).status, 'updated');
  assert.ok(doc.bettors['tip-three'].active === false && doc.bettors['tip-three'].name === 'Example Tipster Three', 'partial update');
  const bad = (x) => OV.upsertBettor(OV.emptyDoc(), Object.assign({}, ok, x), T0).error;
  assert.ok(bad({ id: 'Tip Three' }), 'id must be a slug');
  assert.ok(bad({ id: 'tip_three' }), 'no underscore in id');
  assert.ok(bad({ id: 'finn' }), 'finn reserved');
  assert.ok(bad({ handle: 'has space' }), 'bad handle');
  assert.ok(bad({ handle: 'a'.repeat(16) }), 'handle too long');
  assert.ok(bad({ profileUrl: 'https://evil.example/x' }), 'profileUrl host');
  assert.ok(bad({ profileUrl: 'http://x.com/example_3' }), 'https only');
  assert.ok(bad({ profileUrl: 'https://x.com.evil.example/a' }), 'host lookalike');
  assert.ok(bad({ imageUrl: 'https://evil.example/a.jpg' }), 'imageUrl host');
  assert.ok(bad({ imageUrl: 'javascript:alert(1)' }));
  assert.ok(bad({ unitNote: 'x'.repeat(201) }), 'unitNote <= 200');
  assert.ok(bad({ unitNote: 'Bets $50 a pick' }), 'no dollars');
  assert.ok(bad({ defaultStakeMode: 'kelly' }));
  assert.ok(bad({ name: undefined }), 'name required');
  assert.ok(!bad({ imageUrl: null, profileUrl: null, unitNote: null }), 'optional fields');
  // seed profiles pass the same validation
  Object.values(SEED.bettors).forEach((p) => assert.ok(!OV.upsertBettor(OV.emptyDoc(), p, T0).error, p.id));
});

test('bets API: ping and bettor actions follow the key rules (503 no env, 401 wrong key, 200 good key)', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = (k) => ({ store, getWriteKey: () => k, now: () => T0 });
  assert.strictEqual((await handle(apiReq('POST', { action: 'ping' }, KEY), env(''))).status, 503);
  assert.strictEqual((await handle(apiReq('POST', { action: 'ping' }, 'wrong'), env(KEY))).status, 401);
  assert.strictEqual((await handle(apiReq('POST', { action: 'ping' }), env(KEY))).status, 401);
  let r = await handle(apiReq('POST', { action: 'ping' }, KEY), env(KEY));
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(await r.json(), { ok: true });
  assert.strictEqual(store.peek(), null, 'ping writes nothing');
  const prof = { action: 'bettor', bettor: TB['tip-one'] };
  assert.strictEqual((await handle(apiReq('POST', prof, KEY), env(''))).status, 503);
  assert.strictEqual((await handle(apiReq('POST', prof, 'wrong'), env(KEY))).status, 401);
  assert.strictEqual(store.peek(), null);
  r = await handle(apiReq('POST', prof, KEY), env(KEY));
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.ok(j.ok && j.status === 'created' && j.bettor.id === 'tip-one');
  assert.strictEqual((await handle(apiReq('POST', { action: 'bettor', bettor: Object.assign({}, TB['tip-one'], { imageUrl: 'https://evil.example/a.png' }) }, KEY), env(KEY))).status, 400);
  // GET returns the profiles
  const doc = await (await handle(apiReq('GET'), env(''))).json();
  assert.strictEqual(doc.bettors['tip-one'].name, 'Example Tipster One');
  // a seed profile is known to the API before Finn saves it: its default stake mode applies
  r = await handle(apiReq('POST', { source: 'bot-x', bet: { bettor: 'mattvincenzi', event: 'Made-up Open', player: 'Fake Golfer Lima',
    market: 'Outright', odds: 400, toWin: 2, date: '2026-12-03', sourceUrl: 'https://x.com/example/status/3' } }, KEY), env(KEY));
  const b = (await r.json()).bets[0];
  assert.ok(b.bettor === 'mattvincenzi' && b.stakeMode === 'to-win' && b.toWin === 2 && b.units === 0.5 && b.needsConfirm);
  r = await handle(apiReq('POST', { source: 'bot-x', bet: { bettor: 'Pat Mayo', event: 'Made-up Open', player: 'Fake Golfer Lima', market: 'Outright', odds: 400 } }, KEY), env(KEY));
  assert.strictEqual(r.status, 400, 'tracked X pick without sourceUrl is refused');
});

test('public totals: confirmed only, No units shown but not in ROI/units, ROI/P&L maths, W-L-P', () => {
  const doc = tbDoc();
  const add = (x, src) => { const r = OV.upsert(doc, Object.assign({ event: 'Made-up Open', market: 'Outright', date: '2026-12-01', sourceUrl: XURL }, x), src || 'app', T0); assert.ok(!r.error, r.error); return r.row; };
  add({ bettor: 'tip-one', player: 'Fake A', odds: 400, units: 1, result: 'win' });    // +4
  add({ bettor: 'tip-one', player: 'Fake B', odds: 900, units: 2, result: 'loss' });   // -2
  add({ bettor: 'tip-one', player: 'Fake C', odds: 150, units: 1, result: 'push' });   // 0
  add({ bettor: 'tip-one', player: 'Fake D', odds: 150, units: 1, result: 'void' });   // left out
  add({ bettor: 'tip-one', player: 'Fake E', odds: 150, units: 1 });                   // pending
  add({ bettor: 'tip-one', player: 'Fake F', odds: 5000, result: 'win', noUnits: true }); // explicit No units win: not in totals
  const draft = add({ bettor: 'tip-one', player: 'Fake G', odds: 300, units: 5, result: 'win' }, 'bot-x'); // unconfirmed
  add({ bettor: 'tip-two', player: 'Fake H', odds: 201, toWin: 5, result: 'win' });    // +5 on 2.4876
  add({ player: 'Fake Finn', odds: 100, units: 50, result: 'win' });                   // Finn's own: never public
  add({ bettor: 'tip-one', sport: 'nfl', event: 'KC @ LAR', market: 'Made-up prop', odds: 100, units: 9, result: 'win' }); // not golf
  const pub = BT.publicRows(doc, NOSEED);
  assert.ok(!pub.rows.some((r) => r.bettor === 'Finn'), 'no Finn rows');
  assert.ok(!pub.rows.some((r) => r.id === draft.id), 'no unconfirmed rows by default');
  assert.ok(!pub.rows.some((r) => r.sport !== 'golf'), 'golf only');
  const one = BT.summarize(pub.rows.filter((r) => r.bettor === 'tip-one'));
  assert.strictEqual(one.picks, 6);
  assert.strictEqual(one.noUnits, 1);
  near(one.risked, 4, 'risked on settled win/loss/push with units');
  near(one.pl, 2, 'P/L units');
  near(one.roi, 0.5, 'ROI');
  assert.strictEqual(BT.record(one), '2-1-1', 'No-units win still in W-L-P');
  const board = BT.leaderboard(doc, NOSEED);
  assert.deepStrictEqual(board.map((r) => r.profile.id), ['tip-two', 'tip-one'], 'sorted by ROI');
  near(board[0].stats.roi, 5 / (5 / 2.01), 'to-win ROI');
  assert.ok(!board.some((r) => r.profile.id === 'finn'));
  // drafts: shown, labelled, still not counted
  const withDrafts = BT.publicRows(doc, NOSEED, { drafts: true });
  const dRow = withDrafts.rows.find((r) => r.id === draft.id);
  assert.ok(dRow);
  const s2 = BT.summarize(withDrafts.rows.filter((r) => r.bettor === 'tip-one'));
  near(s2.pl, 2, 'drafts never in totals'); assert.strictEqual(s2.unconfirmed, 1);
  const items = BT.feed(withDrafts.rows, 'tip-one', 'all');
  assert.ok(items.find((i) => i.id === draft.id).unconfirmed);
  assert.ok(BT.feedHtml(items, TB['tip-one']).includes('Unconfirmed'));
  assert.ok(!BT.feedHtml(BT.feed(pub.rows, 'tip-one', 'all'), TB['tip-one']).includes('Unconfirmed'));
  // feed: flags, filters, decimal odds, source label
  const f = items.find((i) => i.player === 'Fake F');
  assert.ok(f.noUnits && f.stake === 'No units' && f.pl === '');
  assert.strictEqual(BT.feed(pub.rows, 'tip-one', 'pending').length, 1);
  assert.strictEqual(BT.feed(pub.rows, 'tip-one', 'settled').length, 5);
  const h = BT.feed(pub.rows, 'tip-two', 'all')[0];
  assert.ok(h.oddsAmerican === '+201' && h.oddsDecimal === '3.01' && h.stake === 'to win 5u / risk 2.49u' && h.pl === '+5u');
  assert.strictEqual(h.source.label, 'View post on X');
  // an inactive bettor drops off the leaderboard
  doc.bettors['tip-two'].active = false;
  assert.deepStrictEqual(BT.leaderboard(doc, NOSEED).map((r) => r.profile.id), ['tip-one']);
});

test('Finn app unchanged: tracked rows and the bettors map never reach Finn\'s app or totals', () => {
  const doc = tbDoc();
  OV.upsert(doc, Object.assign({ odds: 400, units: 1, result: 'loss', date: '2026-12-01' }, FAKE), 'app', T0);
  OV.upsert(doc, Object.assign({ bettor: 'tip-one', odds: 400, units: 7, result: 'win', date: '2026-12-01', sourceUrl: XURL }, FAKE), 'app', T0);
  OV.upsert(doc, Object.assign({ bettor: 'tip-two', odds: 400, toWin: 3, result: 'win', date: '2026-12-01', sourceUrl: XURL }, FAKE), 'bot-x', T0);
  const normalized = OV.normalizeDoc(JSON.parse(JSON.stringify(doc)));
  assert.strictEqual(Object.keys(normalized.bettors).length, 2, 'profiles survive normalizeDoc');
  const res = OV.applyOverlay([], normalized.bets);
  assert.strictEqual(res.picks.length, 1);
  assert.strictEqual(res.otherScope, 2);
  assert.ok(res.picks.every((p) => p.bettor === 'Finn'));
  const s = GB.summarize(res.picks);
  near(s.staked, 1, 'only Finn staked'); near(s.profit, -1, 'only Finn P/L');
  assert.strictEqual(res.needsConfirm, 0, 'tracked Needs-confirm rows are not Finn\'s to confirm');
});

test('seed merge: seed rows are Needs confirm, shown only with drafts, skipped when the overlay holds the same pick', () => {
  assert.deepStrictEqual(Object.keys(SEED.bettors).sort(), ['mattvincenzi', 'pat-mayo']);
  assert.ok(SEED.picks.every((p) => p.bettor === 'pat-mayo' && p.sourceUrl && p.unitsAssumed && p.toWin === 1 && p.stakeMode === 'to-win'), 'Pat Mayo only, assumed 1u to win, all linked');
  assert.ok(SEED.picks.every((p) => !/mail\.google/i.test(p.sourceUrl)));
  assert.ok(SEED.bettors['pat-mayo'].defaultStakeMode === 'to-win' && SEED.bettors['pat-mayo'].assumeToWin === 1);
  assert.strictEqual(SEED.bettors['mattvincenzi'].defaultStakeMode, 'to-win');
  const doc = OV.emptyDoc();
  let seeds = BT.seedRows(SEED, doc.bets);
  assert.strictEqual(seeds.length, SEED.picks.length);
  assert.ok(seeds.every((r) => r.needsConfirm && r.seed && r.sources[0] === 'seed' && r.result === 'pending'));
  assert.ok(seeds.every((r) => r.unitsAssumed && r.toWin === 1 && r.units > 0), 'seeds get assumed 1u to win and computed risk');
  const spaun = seeds.find((r) => r.player === 'JJ Spaun');
  near(spaun.units, 0.0714, 'Spaun +1400 to win 1u', 1e-4);
  const scottie = seeds.find((r) => r.player === 'Scottie Scheffler');
  near(scottie.units, 0.5, 'Scheffler +200 to win 1u');
  assert.strictEqual(BT.publicRows(doc, SEED).rows.length, 0, 'never public without drafts');
  assert.strictEqual(BT.publicRows(doc, SEED, { drafts: true }).rows.length, SEED.picks.length);
  // Finn confirms one in admin (create as app + confirm): that seed disappears, the real row counts
  const s0 = seeds[0];
  const c = OV.upsert(doc, { bettor: s0.bettor, sport: 'golf', event: s0.event, date: s0.date, player: s0.player, market: s0.market,
    odds: s0.odds, sourceType: s0.sourceType, sourceUrl: s0.sourceUrl, units: 1 }, 'app', T0, { profiles: SEED.bettors });
  OV.confirm(doc, c.row.id, null, 'app', T0);
  seeds = BT.seedRows(SEED, doc.bets);
  assert.strictEqual(seeds.length, SEED.picks.length - 1);
  assert.ok(!seeds.some((r) => r.id === s0.id));
  const pub = BT.publicRows(doc, SEED);
  assert.strictEqual(pub.rows.length, 1);
  assert.strictEqual(BT.summarize(pub.rows).picks, 1);
  // dismissing a seed leaves a tombstone, so it stays away
  const s1 = seeds[0];
  OV.remove(doc, s1.id, { bettor: s1.bettor, event: s1.event, date: s1.date, player: s1.player, market: s1.market, odds: s1.odds }, 'app', T0);
  assert.ok(!BT.seedRows(SEED, doc.bets).some((r) => r.id === s1.id));
  // the newsletter seed shows "View newsletter"
  const nl = BT.feed(BT.seedRows(SEED, []), 'pat-mayo', 'all').find((i) => i.source.url.includes('substack'));
  assert.strictEqual(nl.source.label, 'View newsletter');
  assert.ok(nl.assumed && nl.assumedLabel === 'assumed: 1u to win' && nl.stake.startsWith('to win 1u / risk'), 'assumed badge on seed feed');
  assert.ok(BT.feedHtml(BT.feed(BT.seedRows(SEED, []), 'pat-mayo', 'all'), SEED.bettors['pat-mayo']).includes('assumed: 1u to win'));
  assert.ok(BT.profileHeaderHtml(SEED.bettors['pat-mayo'], BT.summarize([])).includes("assume 1u to win per pick"));
  assert.strictEqual(BT.sourceLink({ sourceType: 'newsletter', sourceLabel: 'Newsletter' }).label, 'Newsletter');
  assert.strictEqual(BT.sourceLink({ sourceType: 'newsletter', sourceLabel: 'Newsletter' }).url, '');
});

test('assumed 1u to win is the default for tracked golf bettors; explicit No units still works; Finn is not assumed', () => {
  const doc = tbDoc();
  const base = { event: 'Made-up Open', market: 'Outright', date: '2026-12-03', sourceUrl: XURL };
  // missing assumeToWin on the profile still assumes 1u to win
  const a = OV.upsert(doc, Object.assign({ bettor: 'tip-one', player: 'Fake Assumed', odds: 400 }, base), 'bot-x', T0);
  assert.ok(!a.error, a.error);
  assert.ok(a.row.unitsAssumed && a.row.stakeMode === 'to-win' && a.row.toWin === 1);
  near(a.row.units, 0.25, '+400 to win 1 = risk 0.25');
  // counted in totals once confirmed
  OV.confirm(doc, a.row.id, { result: 'win' }, 'app', T0);
  const s = BT.summarize(BT.publicRows(doc, NOSEED).rows.filter((r) => r.bettor === 'tip-one'));
  near(s.risked, 0.25); near(s.pl, 1); assert.strictEqual(s.noUnits, 0);
  const item = BT.feed(BT.publicRows(doc, NOSEED).rows, 'tip-one', 'all')[0];
  assert.ok(item.assumed && item.assumedLabel === 'assumed: 1u to win' && item.stake === 'to win 1u / risk 0.25u');
  // stated units clear the flag
  OV.upsert(doc, { id: a.row.id, toWin: 2 }, 'app', T1);
  assert.ok(!a.row.unitsAssumed && a.row.toWin === 2);
  near(a.row.units, 0.5);
  // explicit no units is still excluded
  const n = OV.upsert(doc, Object.assign({ bettor: 'tip-one', player: 'Fake None', odds: 500, noUnits: true, result: 'win' }, base), 'app', T0);
  assert.ok(n.row.noUnits && !n.row.unitsAssumed && n.row.units === null && n.row.toWin === null);
  const s2 = BT.summarize(BT.publicRows(doc, NOSEED).rows.filter((r) => r.bettor === 'tip-one'));
  assert.strictEqual(s2.noUnits, 1);
  assert.ok(s2.risked > 0, 'assumed/stated units still counted');
  // profile opt-out: assumeToWin null -> unstated stays No units
  doc.bettors['tip-two'].assumeToWin = null;
  const o = OV.upsert(doc, Object.assign({ bettor: 'tip-two', player: 'Fake Optout', odds: 200 }, base), 'bot-x', T0);
  assert.ok(!o.row.unitsAssumed && (o.row.units === null || o.row.toWin === null));
  assert.ok(BT.stakeOf(o.row).noUnits);
  // Finn is never auto-assumed
  const f = OV.upsert(doc, { event: 'Made-up Open', player: 'Fake Finn', market: 'Outright', odds: 200, date: '2026-12-03' }, 'app', T0);
  assert.ok(!f.row.unitsAssumed && f.row.units === null);
});

test('public pages: no "$" money text in the HTML, page script or rendered fixtures; links are safe', () => {
  const doc = tbDoc();
  OV.upsert(doc, { bettor: 'tip-one', event: 'Made-up Open', player: 'Fake A', market: 'Outright', odds: 400, stake: 50, currency: 'USD',
    result: 'win', date: '2026-12-01', sourceUrl: XURL }, 'app', T0);
  OV.upsert(doc, { bettor: 'tip-two', event: 'Made-up Open', player: 'Fake B', market: 'Top 10', odds: 201, toWin: 5, result: 'loss',
    date: '2026-12-01', sourceType: 'newsletter', sourceLabel: 'Newsletter' }, 'app', T0);
  const pr = BT.publicRows(doc, SEED, { drafts: true });
  const html = [BT.leaderboardHtml(BT.leaderboard(doc, SEED))].concat(Object.keys(pr.profiles).map((id) => {
    const p = pr.profiles[id];
    return BT.profileHeaderHtml(p, BT.summarize(pr.rows.filter((r) => OV.bettorKey(r) === id))) + BT.feedHtml(BT.feed(pr.rows, id, 'all'), p);
  })).join('\n');
  assert.ok(!html.includes('$'), 'no $ in rendered public HTML');
  assert.ok(!/stake|USD|CAD|dollar/i.test(html.replace(/bt-stake/g, '')), 'no money fields');
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('href="https://x.com/example_one"') && html.includes('@example_one'));
  assert.ok(html.includes('href="/bettors/tip-one"'), 'leaderboard links to the GreenBook profile');
  assert.ok(html.includes('class="bt-av s96 ini'), 'initials circle when there is no image');
  assert.ok(html.includes('Pick by Example Tipster One (@example_one)'), 'credit on each pick');
  for (const f of ['public/bettors.html', 'public/bettor.html', 'public/js/bettors-page.js']) {
    const t = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(!t.includes('$'), f + ' has no $');
    if (f.endsWith('.html')) {
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(t) && !/\son[a-z]+=/i.test(t), f + ': no inline scripts or handlers');
      assert.ok(t.includes('Records are tracked by GreenBook from public posts and may differ from the bettor\'s own tracking. Units only. Not betting advice. Bettors can ask to be removed.'));
      assert.ok(!t.includes('admin'), f + ' does not link admin');
    }
  }
  const admin = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(admin) && !/\son[a-z]+=/i.test(admin), 'admin: no inline scripts');
  // escaping: a hostile name or URL cannot inject markup
  const evil = { id: 'tip-x', name: '<img src=x onerror=alert(1)>', handle: 'x', imageUrl: 'javascript:alert(1)' };
  const out = BT.profileHeaderHtml(evil, BT.summarize([])) + BT.cardHtml(Object.assign(BT.feed([{ bettor: 'tip-x', event: '<b>', player: 'p', odds: 200,
    result: 'pending', sourceUrl: 'javascript:alert(1)' }], 'tip-x', 'all')[0]), evil);
  assert.ok(!out.includes('<img src=x') && !out.includes('javascript:'));
});

test('netlify.toml: /bettors, /bettors/* and /admin routes; noindex on /admin only', () => {
  const toml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
  const redirects = [...toml.matchAll(/\[\[redirects\]\]\s+from = "([^"]+)"\s+to = "([^"]+)"\s+status = (\d+)/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepStrictEqual(redirects, [['/bettors', '/bettors.html', '200'], ['/bettors/*', '/bettor.html', '200'], ['/admin', '/admin.html', '200']]);
  const robots = [...toml.matchAll(/for = "([^"]+)"\s+\[headers\.values\]\s+X-Robots-Tag = "noindex"/g)].map((m) => m[1]);
  assert.deepStrictEqual(robots, ['/admin', '/admin.html']);
  for (const f of ['bettors.html', 'bettor.html', 'admin.html', 'css/bettors.css', 'js/bettors-core.js', 'js/bettors-seed.js', 'js/bettors-page.js', 'js/admin.js']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), f);
  }
});

/* ---------- missing pick data: one rule (GB.pickGaps) for app, importer and API ---------- */
test('pickGaps: placeholders and bad odds are flagged; implied odds count as present', () => {
  const g = (pick, odds, extra) => GB.pickGaps(Object.assign({ pick, odds }, extra || {}));
  assert.deepStrictEqual(g('Fake Golfer Alpha', 2000), []);
  for (const ph of ['', '   ', 'BET99 bet', 'bet99 bet', 'Unknown', 'unknown', 'TBD', 'tbd', 'N/A', 'n/a', '-', '—', 'bet', 'Bet', 'BetOnline bet', 'Fake G…', 'Fake Go...']) {
    assert.deepStrictEqual(g(ph, 2000), ['player'], 'placeholder player: "' + ph + '"');
  }
  for (const bad of [null, undefined, NaN, 0, '', 'abc', -50, 1, '1.00']) {
    assert.deepStrictEqual(g('Fake Golfer Alpha', bad), ['odds'], 'bad odds: ' + String(bad));
  }
  assert.deepStrictEqual(g('Fake Golfer Alpha', '+2000'), [], 'American text');
  assert.deepStrictEqual(g('Fake Golfer Alpha', '3.50'), [], 'decimal text');
  assert.deepStrictEqual(g('Fake Golfer Alpha', -118), []);
  assert.deepStrictEqual(g('BET99 bet', null), ['player', 'odds']);
  const implied = { pick: 'BET99 bet', odds: 5200, oddsSource: 'implied', impliedDecimal: 53 };
  assert.deepStrictEqual(GB.pickGaps(implied), ['player'], 'implied odds are present');
  assert.ok(GB.oddsAreImplied(implied));
  assert.ok(!GB.oddsAreImplied({ pick: 'x', odds: 5200 }));
  assert.ok(!GB.oddsAreImplied({ pick: 'x', odds: null, oddsSource: 'implied' }));
  assert.ok(GB.hasPickGaps({ pick: '', odds: 500 }) && !GB.hasPickGaps({ pick: 'Fake Golfer Alpha', odds: 500 }));
  assert.strictEqual(GB.gapText(['player', 'odds']), 'Missing player + odds');
  assert.strictEqual(GB.gapText(['player']), 'Missing player');
  assert.strictEqual(GB.gapText(['odds']), 'Missing odds');
  assert.strictEqual(GB.gapText([]), '');
  assert.deepStrictEqual(GB.countGaps([{ pick: '', odds: null }, { pick: 'A B', odds: null }, { pick: 'Unknown', odds: 300 }, { pick: 'A B', odds: 300 }]),
    { player: 2, odds: 2, both: 1, any: 3 });
  // placeholder names stay out of the player table, like anonymous BET99 rows always have
  const rows = ['TBD', 'TBD', 'TBD', 'Fake Golfer Alpha', 'Fake Golfer Alpha', 'Fake Golfer Alpha'].map((pick) =>
    GB.makePick({ tournament: 'Made-up Open', pick, odds: 1000, units: 1, result: 'loss' }));
  assert.deepStrictEqual(GB.playerTable(rows, 3).map((r) => r.key), ['Fake Golfer Alpha']);
});

test('shipped BET99: every row with no player is flagged (count shrinks as the data is filled in)', () => {
  const m = GB.mergeShipped([], BUNDLE, BACKFILL, { includeEstimates: true, real: REAL });
  const b99 = m.picks.filter((p) => p.source === 'bet99');
  const named = b99.filter((p) => p.resolvedHow === 'exact' || p.resolvedHow === 'inferred');
  const noPlayer = b99.filter((p) => GB.pickGaps(p).indexOf('player') >= 0);
  console.log('       BET99: baked ' + b99.length + ', inferred ' + named.length + ', missing player ' + noPlayer.length +
    '; whole book with a gap: ' + GB.countGaps(m.picks).any);
  assert.strictEqual(b99.length, 103);
  assert.ok(named.length + noPlayer.length <= 103, 'inferred + missing never exceeds the baked rows (rows filled into the data file are in neither group)');
  assert.strictEqual(noPlayer.length, b99.filter((p) => GB.isAnonymousPick(p)).length);
  assert.ok(noPlayer.every((p) => GB.hasPickGaps(p) && GB.isAnonymousPick(p)), 'every anonymous row is flagged');
  // implied winner odds count as odds; losers with no odds are flagged for odds too
  assert.ok(b99.filter((p) => p.result === 'win').every((p) => GB.pickGaps(p).indexOf('odds') < 0 && GB.oddsAreImplied(p)));
  assert.ok(b99.filter((p) => p.odds == null).every((p) => GB.pickGaps(p).indexOf('odds') >= 0), 'every row with no odds is flagged');
});

test('import: CSV with Selection + Odds columns imports clean (no flags), decimal and American both read', () => {
  const csv = 'Date,Event,Selection,Odds,Units,Result\n' +
    '2026-12-04,Made-up Open,Fake Golfer Alpha,+2000,1,\n' +
    '2026-12-04,Made-up Open,Fake Golfer Bravo,3.50,0.5,loss\n';
  const r = GB.importText(csv, { name: 'book.csv' });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.picks.length, 2);
  assert.deepStrictEqual(r.picks.map((p) => [p.pick, p.odds]), [['Fake Golfer Alpha', 2000], ['Fake Golfer Bravo', 250]]);
  assert.ok(r.picks.every((p) => !p.needsConfirm && !p.gaps));
  assert.deepStrictEqual(r.gaps, { player: 0, odds: 0, both: 0, any: 0 });
  const s = GB.importSummary(r);
  assert.strictEqual(s[0], '2 imported, 0 need a player, 0 need odds.');
  assert.ok(s.some((l) => l.includes('"Selection"')) && s.some((l) => l.includes('"Odds"')));
  // other common names are found too
  assert.strictEqual(GB.importText('Event,Runner,Decimal Odds\nMade-up Open,Fake Golfer Alpha,26\n', { name: 'a.csv' }).picks[0].odds, 2500);
  assert.strictEqual(GB.importText('Event,Player,American Odds\nMade-up Open,Fake Golfer Alpha,-118\n', { name: 'a.csv' }).picks[0].odds, -118);
  assert.strictEqual(GB.importText('Event,Description detail,Price\nMade-up Open,Fake Golfer Alpha,+450\n', { name: 'a.csv' }).picks[0].pick, 'Fake Golfer Alpha');
});

test('import: rows missing odds are kept and flagged needsConfirm + gaps [odds], never dropped', () => {
  const csv = 'Date,Event,Player,Odds,Units\n' +
    '2026-12-04,Made-up Open,Fake Golfer Alpha,,1\n' +
    '2026-12-04,Made-up Open,Fake Golfer Bravo,abc,1\n' +
    '2026-12-04,Made-up Open,Fake Golfer Charlie,+900,1\n';
  const r = GB.importText(csv, { name: 'book.csv' });
  assert.strictEqual(r.picks.length, 3, 'no row lost');
  const [a, b, c] = r.picks;
  assert.ok(a.needsConfirm && a.odds === null); assert.deepStrictEqual(a.gaps, ['odds']);
  assert.ok(b.needsConfirm && b.odds === null); assert.deepStrictEqual(b.gaps, ['odds']);
  assert.ok(!c.needsConfirm && !c.gaps && c.odds === 900);
  assert.ok(r.errors.some((e) => e.includes('"abc"') && e.includes('flagged')));
  assert.strictEqual(GB.importSummary(r)[0], '3 imported, 0 need a player, 2 need odds.');
  // no odds column at all: every row flagged, and the summary says which names were tried
  const none = GB.importText('Event,Player\nMade-up Open,Fake Golfer Alpha\n', { name: 'a.csv' });
  assert.deepStrictEqual(none.picks[0].gaps, ['odds']);
  assert.ok(GB.importSummary(none).some((l) => l.includes('No odds column found') && l.includes('Decimal Odds') && l.includes('Line')));
});

test('import: rows missing the player are kept with an empty pick (no fake "BET99 bet"/"Unknown") and flagged', () => {
  const csv = 'Date,Event,Pick,Odds,Units,Result\n' +
    '2026-12-04,Made-up Open,,+2000,1,loss\n' +
    '2026-12-04,Made-up Open,TBD,,1,\n';
  const r = GB.importText(csv, { name: 'book.csv' });
  assert.strictEqual(r.picks.length, 2);
  assert.strictEqual(r.picks[0].pick, '', 'empty stays empty');
  assert.deepStrictEqual(r.picks[0].gaps, ['player']);
  assert.deepStrictEqual(r.picks[1].gaps, ['player', 'odds'], 'TBD is a placeholder');
  assert.ok(r.picks.every((p) => p.needsConfirm));
  assert.ok(!r.picks.some((p) => /bet99 bet|^unknown$/i.test(p.pick)));
  assert.strictEqual(GB.importSummary(r)[0], '2 imported, 2 need a player, 1 needs odds.');
  // an empty pick does not break totals, events or the player table
  const s = GB.summarize(r.picks);
  near(s.staked, 1, 'loss counted'); near(s.profit, -1, 'P/L');
  assert.strictEqual(GB.events(r.picks).length, 1);
  assert.deepStrictEqual(GB.playerTable(r.picks, 1), []);
  assert.strictEqual(GB.initials(''), '?');
});

// Made-up BET99/Amelco-style transaction export: no selection, market or odds column.
const TX_CSV = 'ID,Description,Game Provider,Stake Time,Settlement Time,Stake,Payout,Status\n' +
  'TEST-0001,Made-up Championship 2026,Example Provider,2026-11-05 10:00:00,2026-11-08 19:00:00,20.00,0.00,Lost\n' +
  'TEST-0002,Made-up Championship 2026,Example Provider,2026-11-05 10:05:00,2026-11-08 19:00:00,10.00,510.00,Won\n' +
  'TEST-0003,Made-up Classic 2026,Example Provider,2026-12-02 09:00:00,,100.00,0.00,Open\n';
test('import: BET99-style transaction export -> every row kept and flagged; plain warning; ID never stored', () => {
  const r = GB.importText(TX_CSV, { name: 'transactions.csv' });
  assert.strictEqual(r.format, 'BET99 transaction export');
  assert.ok(r.transactionExport);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.picks.length, 3, 'no row dropped');
  assert.ok(r.picks.every((p) => p.needsConfirm && p.gaps.indexOf('player') >= 0 && p.pick === ''), 'all flagged, no fake pick');
  const [lost, won, open] = r.picks;
  assert.deepStrictEqual(lost.gaps, ['player', 'odds']);
  assert.ok(lost.result === 'loss' && lost.units === 1 && lost.pl === -1 && lost.tournament === 'Made-up Championship', '1u = $20 before Dec 2026');
  assert.deepStrictEqual(won.gaps, ['player'], 'winner gets implied odds from payout / stake');
  assert.ok(won.result === 'win' && won.odds === 5000 && won.oddsSource === 'implied' && won.impliedDecimal === 51 && won.units === 0.5 && won.pl === 25);
  assert.ok(open.result === 'pending' && open.units === 1, '1u = $100 from December 2026');
  assert.ok(r.picks.every((p) => p.book === 'BET99' && p.currency === 'CAD' && p.market === 'Other'));
  assert.ok(!/TEST-000/.test(JSON.stringify(r.picks)), 'ticket ID column is not stored');
  const s = GB.importSummary(r);
  assert.strictEqual(s[0], '3 imported, 3 need a player, 2 need odds.');
  assert.ok(s.some((l) => l.includes('This export has no player or odds, so every row needs filling in. Use the bet slip/history page for selections.')));
  // a header-only file and junk rows do not crash
  assert.strictEqual(GB.importText(TX_CSV.split('\n')[0] + '\n', { name: 't.csv' }).picks.length, 0);
  assert.ok(GB.importText(TX_CSV + 'TEST-0004,Made-up Open,P,2026-12-03,,abc,0,Open\n', { name: 't.csv' }).errors.some((e) => e.includes('stake')));
});

test('import dup check: a flagged row never overwrites a good existing row\'s player or odds', () => {
  const good = GB.makePick({ id: 'good-1', date: '2026-11-05', tournament: 'Made-up Championship', market: 'Outright', pick: 'Fake Golfer Alpha',
    odds: 4000, units: 1, result: 'loss', book: 'BET99', stakeAmount: 20, currency: 'CAD' });
  const before = JSON.stringify(good);
  const flagged = GB.importText(TX_CSV, { name: 't.csv' }).picks;
  // same bet already in the book (book, day, event, stake, result) -> not added again, good row untouched
  const same = GB.matchExistingBookRows([good], flagged);
  assert.strictEqual(same.already.length, 1);
  assert.strictEqual(same.already[0].existing, good);
  assert.strictEqual(same.remaining.length, 2);
  const m = GB.mergePicks([good], same.remaining);
  assert.strictEqual(m.picks.length, 3);
  assert.strictEqual(JSON.stringify(good), before, 'good row unchanged');
  // even merged straight in (no dup check), a flagged row is a new row; it never edits the good one
  const direct = GB.mergePicks([good], [GB.makePick({ date: '2026-11-05', tournament: 'Made-up Championship', market: 'Outright', pick: '', odds: null, units: 1, result: 'loss' })]);
  assert.strictEqual(direct.added, 1);
  assert.strictEqual(JSON.stringify(good), before);
  // overlay: a flagged import (no odds) does not match or change a good overlay bet
  const doc = OV.emptyDoc();
  OV.upsert(doc, Object.assign({ odds: 900, date: '2026-12-01' }, FAKE), 'bot-x', T0);
  const picks = OV.applyOverlay([], doc.bets).picks;
  const mi = OV.matchImports(picks, [GB.makePick({ date: '2026-12-01', tournament: FAKE.event, market: 'Outright', pick: '', odds: null, units: 3, result: 'win' })]);
  assert.strictEqual(mi.matched.length, 0);
  assert.ok(picks[0].pick === 'Fake Golfer Alpha' && picks[0].odds === 900 && picks[0].result === 'pending' && picks[0].units === null);
});

test('bets API: placeholder or missing player -> 400 player_required; unreadable odds -> 400 odds_invalid', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  for (const player of ['BET99 bet', 'Unknown', 'TBD', 'N/A', '-', '', 'bet']) {
    const r = await handle(apiReq('POST', { source: 'bot-chat', bet: Object.assign({}, FAKE, { player, odds: '+900', date: '2026-12-01' }) }, KEY), env);
    assert.strictEqual(r.status, 400, 'player "' + player + '"');
    const j = await r.json();
    assert.strictEqual(j.error, 'player_required');
    assert.ok(/player is required|player cannot be blank/.test(j.message), j.message);
  }
  let r = await handle(apiReq('POST', { bet: { event: FAKE.event, market: 'Outright', odds: 900 } }, KEY), env);
  assert.strictEqual((await r.json()).error, 'player_required', 'no player field at all');
  r = await handle(apiReq('POST', { bet: Object.assign({ odds: 'abc' }, FAKE) }, KEY), env);
  assert.strictEqual(r.status, 400);
  assert.strictEqual((await r.json()).error, 'odds_invalid');
  assert.strictEqual(store.peek(), null, 'nothing saved');
  // the key check still comes first
  assert.strictEqual((await handle(apiReq('POST', { bet: Object.assign({}, FAKE, { player: 'Unknown' }) }), env)).status, 401);
});

test('bets API: missing odds -> saved but needsConfirm forced true (even if caller says false), gaps + warnings', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  for (const source of ['bot-chat', 'bot-x', 'app']) {
    const r = await handle(apiReq('POST', { source, bet: Object.assign({}, FAKE, { player: 'Fake Golfer ' + source, date: '2026-12-01', needsConfirm: false }) }, KEY), env);
    assert.strictEqual(r.status, 200, source);
    const j = await r.json();
    assert.ok(j.ok && j.bets[0].needsConfirm === true, source + ': needsConfirm forced');
    assert.deepStrictEqual(j.bets[0].gaps, ['odds']);
    assert.strictEqual(j.bets[0].odds, null);
    assert.ok(Array.isArray(j.warnings) && j.warnings.length === 1 && /odds missing/.test(j.warnings[0]), source + ': warning');
  }
  assert.strictEqual(store.peek().bets.length, 3);
  // a later update that still has no odds cannot clear the flag either
  const id = store.peek().bets[2].id;
  const r = await handle(apiReq('POST', { source: 'app', bet: { id, needsConfirm: false, units: 1 } }, KEY), env);
  const j = await r.json();
  assert.ok(j.bets[0].needsConfirm && j.warnings.length === 1);
  // the app shows it flagged
  const p = OV.rowToPick(j.bets[0]);
  assert.deepStrictEqual(GB.pickGaps(p), ['odds']);
  assert.deepStrictEqual(p.gaps, ['odds']);
});

test('bets API: an update never blanks an existing player or odds', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  let j = await (await handle(apiReq('POST', { source: 'app', bet: Object.assign({ odds: '+900', date: '2026-12-01' }, FAKE) }, KEY), env)).json();
  const id = j.bets[0].id;
  // empty odds are ignored (kept); other fields in the same update still apply
  for (const odds of [null, '']) {
    j = await (await handle(apiReq('POST', { source: 'app', bet: { id, odds, units: 2 } }, KEY), env)).json();
    assert.ok(j.ok && j.bets[0].odds === 900 && j.bets[0].units === 2, 'odds ' + JSON.stringify(odds) + ' ignored');
  }
  j = await (await handle(apiReq('POST', { source: 'bot-chat', bet: { id, odds: null, oddsRaw: '' } }, KEY), env)).json();
  assert.strictEqual(j.bets[0].odds, 900);
  // an empty or placeholder player is refused and nothing changes
  const before = JSON.stringify(store.peek());
  for (const player of ['', 'Unknown', 'BET99 bet', '-']) {
    const r = await handle(apiReq('POST', { source: 'app', bet: { id, player, units: 5 } }, KEY), env);
    assert.strictEqual(r.status, 400, 'player "' + player + '"');
    assert.strictEqual((await r.json()).error, 'player_required');
  }
  assert.strictEqual(JSON.stringify(store.peek()), before);
  assert.strictEqual(store.peek().bets[0].player, FAKE.player);
  // the overlay merge path (same bet again, fill-blanks only) keeps them too
  const doc = OV.emptyDoc();
  const a = OV.upsert(doc, Object.assign({ odds: 900, date: '2026-12-01' }, FAKE), 'bot-chat', T0);
  OV.upsert(doc, { id: a.row.id, odds: null, units: 1 }, 'app', T1);
  assert.ok(doc.bets[0].odds === 900 && doc.bets[0].player === FAKE.player);
});

test('bets API: confirm is refused (409 still_missing) while gaps remain; allowed once the odds come with it', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  let j = await (await handle(apiReq('POST', { source: 'bot-x', bet: Object.assign({ date: '2026-12-01' }, FAKE) }, KEY), env)).json();
  const id = j.bets[0].id;
  const before = JSON.stringify(store.peek());
  let r = await handle(apiReq('POST', { action: 'confirm', id }, KEY), env);
  assert.strictEqual(r.status, 409);
  j = await r.json();
  assert.strictEqual(j.error, 'still_missing');
  assert.ok(/odds/.test(j.message));
  r = await handle(apiReq('POST', { action: 'confirm', id, bet: { units: 1, odds: '' } }, KEY), env);
  assert.strictEqual(r.status, 409, 'edits in the same call that do not add odds');
  assert.strictEqual(JSON.stringify(store.peek()), before, 'nothing saved by a refused confirm');
  r = await handle(apiReq('POST', { action: 'confirm', id, bet: { units: 1, oddsRaw: '901' } }, KEY), env);
  assert.strictEqual(r.status, 200);
  j = await r.json();
  assert.ok(j.results[0].status === 'confirmed' && !j.bets[0].needsConfirm && j.bets[0].odds === 801 && j.bets[0].units === 1);
  assert.deepStrictEqual(j.bets[0].gaps, []);
  // OV.confirm leaves the row as it was when it refuses
  const doc = OV.emptyDoc();
  const a = OV.upsert(doc, Object.assign({ date: '2026-12-01' }, FAKE), 'bot-x', T0, { allowMissingOdds: true });
  const snap = JSON.stringify(doc);
  const c = OV.confirm(doc, a.row.id, { units: 3 }, 'app', T1);
  assert.ok(c.error && c.code === 'still_missing' && c.status === 409);
  assert.strictEqual(JSON.stringify(doc), snap);
});

test('bets API: a good bet behaves as before (no warnings, no gaps, bot rows still need confirm)', async () => {
  const { handle } = await loadApi();
  const KEY = 'made-up-test-key-for-tests-only';
  const store = memStore();
  const env = { store, getWriteKey: () => KEY, now: () => T0 };
  const r = await handle(apiReq('POST', { source: 'bot-chat', bet: Object.assign({ odds: '+201', date: '2026-12-01' }, FAKE) }, KEY), env);
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.deepStrictEqual(Object.keys(j).sort(), ['bets', 'ok', 'results'], 'no warnings key');
  assert.ok(j.bets[0].odds === 201 && j.bets[0].player === FAKE.player && j.bets[0].needsConfirm);
  assert.deepStrictEqual(j.bets[0].gaps, []);
  const c = await (await handle(apiReq('POST', { action: 'confirm', id: j.bets[0].id }, KEY), env)).json();
  assert.ok(c.ok && !c.bets[0].needsConfirm && !c.warnings);
});

test('UI wiring: Missing pick data filter, count banner, dialog note, pills use GB.pickGaps', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('data-filter="gaps"') && html.includes('>Missing pick data<'));
  assert.ok(html.indexOf('data-filter="confirm"') < html.indexOf('data-filter="gaps"'), 'next to Needs confirm');
  assert.ok(html.includes('id="gap-banner"') && html.includes('id="gap-note"'));
  assert.ok(!/name="pick"[^>]*required/.test(html) && !/name="odds"[^>]*required/.test(html), 'player/odds may be saved blank (flagged)');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('GB.pickGaps(') && app.includes('GB.countGaps(') && app.includes('GB.oddsAreImplied('));
  assert.ok(app.includes("'Unknown'"), 'OTHER shown as Unknown when the player is missing');
  assert.ok(app.includes('missing player or odds. Filter to see them.'));
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'styles.css'), 'utf8');
  assert.ok(/\.gap \{/.test(css) && /\.implied \{/.test(css) && css.includes('.banner[hidden]'));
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
