# GreenBook

A yardage book for golf picks. GreenBook **only logs picks**: it never places bets, never connects
to a sportsbook, and never posts to X or anywhere else.

- Add, edit and delete picks (date, tournament, market, pick, odds, book, link, units, result, closing odds).
- Summary: units staked, profit, ROI and closing line value (CLV), overall and by market.
- Event history: every event, who you bet, the results and units won or lost.
- Weekly card: a 1600 × 900 PNG and a short caption for you to download/copy and post yourself.
- Odds are stored as American; the US / Dec / % switch only changes how they are shown.

19+. Gamble responsibly.

## Bundled 2022–2026 history

The app now opens with Finn's real 2022–2026 golf picks already loaded (`public/js/bundled-picks.js`,
1,949 picks from the season sheets of his GOLF BETS workbook). Your edits and imports are still saved
only in your browser, and they win over the bundle on later visits. **Data → Reset to bundled data**
puts the bundled set back. You can still import other files as before. This repo is public and
contains that betting history by Finn's choice (1 Dec 2026). To rebuild the bundle from the workbook:
`node tests/build-bundle.js "path\to\GOLF BETS.xlsx"` (it prints totals only).

## Your data stays in your browser

Everything is saved in this browser's local storage. There is no server, no login, no account and
no API keys. Imported files are read on your computer and never uploaded. Clearing your browser data
deletes your picks, so use **Data → Export CSV** now and then as a backup.

## Run it

No install or build step. Either:

- double-click `public/index.html`, or
- from this folder run `python -m http.server 8000 --directory public` and open http://localhost:8000

(Copy-to-clipboard works best with the second option.)

## Import your own bets

Open the **Data** tab, press **Choose file…** and pick a file. GreenBook understands:

1. **picks-log.md**: a markdown table with
   `Date | Tournament | Market | Pick | Odds taken | Book | Link | Units | Result | Closing odds`
   (Result and Closing odds can be blank = pending).
2. **GreenBook CSV**: the file that Export CSV makes.
3. **Your old GOLF BETS spreadsheet**: pick the `.xlsx` itself. The season sheets (2022, 2023, …)
   are read; the Outright and Betting Card sheets are skipped. You can also save one season sheet
   as CSV and import that. Import the `.xlsx` **or** the CSVs, not both: the CSV shows rounded
   numbers, so a few bets may not match and could appear twice.

Importing the same file again does not create duplicates. If a pick now has a result or closing
odds, it is updated instead.

### How the old spreadsheet is read

- Each event block (an event name, or `EVENT:` + name) becomes an event in the history.
- Columns used: **Player, Bet Type, Odds, Units, Result** (the units +/-). The dollar column is ignored;
  everything is kept in units.
- **Odds:** the newer seasons store odds as decimals (126 means 125/1 = +12500, 1.83 = −120);
  older seasons use American, sometimes written like `(+2000)`. GreenBook works this out per sheet.
  If the numbers look wrong, change *Odds in the old GOLF BETS file* on the Data tab and import
  again into a cleared book.
- **Profit** for those bets is taken from the sheet's Result column (so dead heats and each-way
  payouts stay exactly as you recorded them), not recalculated from the odds.
- The sheets have no dates, only the season, so those picks are dated 1 January of that season.
- Bet types the app does not have (for example "Outright e/w 3") are filed under the nearest market
  or Other, and the original bet type is kept in the pick's notes.

## How the numbers work

- Win profit = units × (decimal odds − 1). Loss = −units. Push and void = 0.
- ROI = profit ÷ units staked on settled picks (win, loss, push). Pending and void are left out.
- CLV only counts picks that have closing odds:
  implied chance at the close − implied chance at the odds you took.
  Example: taken +2500 (3.85%), closed +2000 (4.76%) = +0.92 points, or +23.8% better price.

## Tests

`node tests/run.js` (plain node, no packages, no network). `samples/` holds **made-up** files used
by the tests; `python tests/make_sample_xlsx.py` rebuilds the sample workbook.
The only real bets in the repo are in `public/js/bundled-picks.js` (see above); `.gitignore` still
blocks spreadsheet and CSV files outside `samples/`, so never commit the workbook itself.
