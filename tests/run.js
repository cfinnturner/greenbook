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
