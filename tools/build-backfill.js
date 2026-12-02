#!/usr/bin/env node
/* Builds public/js/backfill-x.js: ESTIMATED outright picks for 2026 events missing from the GOLF BETS sheet,
   read from Finn's own X betting-card posts (Dec 2026). Every row is source:'x-estimate'.
   Stake = to-win 50u / odds (his typical 2026 outright to-win is about 50u in the sheet). Results settled from final leaderboards.
   Odds on cards are written as X (= X/1, +X*100), or +NNNN, or a-b. Outrights only (parlays, FRL, 3-balls, team bets skipped).
   Delete public/js/backfill-x.js (and its <script> tag) to remove all of it. */
const TOWIN = 50;
const E = (name, date, tour, winner, postId, picks, extra) => ({ name, date, tour, winner, postId, picks, extra: extra || '' });
// pick: [displayName, americanOdds, cardTextIfDifferent]
const P = (n, o, raw) => ({ n, o, raw });
const events = [
 E('Charles Schwab Challenge','2026-05-31','PGA Tour','Russell Henley','2059788624661524656',[P('Sungjae Im',4000),P('Ryo Hisatsune',4000),P('Tony Finau',5000),P('Michael Thorbjornsen',5000),P('Tom Kim',7000),P('Karl Vilips',18500),P('Nico Echavarria',20000)]),
 E('Memorial Tournament','2026-06-07','PGA Tour','J.T. Poston','2062358888687534308',[P('Si Woo Kim',2200),P('Tony Finau',20000)]),
 E("U.S. Women's Open",'2026-06-07','Other','Nelly Korda','2062358888687534308',[P('Hannah Green',1600),P('Rose Zhang',8000)]),
 E('LIV Golf Andalucia','2026-06-07','LIV','Tyrrell Hatton','2062358888687534308',[P('Cameron Smith',2800,'Cam Smith 28-1'),P('Jose Ballester',3300)],'Event name inferred: card only said "LIV".'),
 E('John Deere Classic','2026-07-05','PGA Tour','Chris Gotterup','2072612330152525878',[P('Aldrich Potgieter',5500),P('Sungjae Im',6000),P('Blades Brown',6000),P('Emiliano Grillo',6600),P('Preston Stout',15000)]),
 E('The Open Championship','2026-07-19','PGA Tour','Ryan Fox','2077481366631928305',[P('Maverick McNealy',13500),P('Johnny Keefer',20000),P('Lucas Herbert',22500),P('Aldrich Potgieter',30000,'Pot'),P('Jesper Svensson',32500),P('Francesco Molinari',40000,'Fran Molinari')]),
 E('3M Open','2026-07-26','PGA Tour','Jackson Koivun','2079998082490528206',[P('Sungjae Im',5500),P('Michael Brennan',6000),P('Johnny Keefer',6000),P('Emiliano Grillo',6000),P('Aldrich Potgieter',7500,'The Pot'),P('The Glove',11000),P('Jesper Svensson',12500),P('Cameron Champ',27500),P('Cam Davis',30000),P('Adam Hadwin',40000),P('Adam Svensson',40000)]),
 E('Rocket Classic','2026-08-02','PGA Tour','Michael Thorbjornsen','2082639689891074171',[P('Michael Thorbjornsen',5200),P('Michael Brennan',6000),P('Marco Penge',8000),P('Johnny Keefer',8000),P('Aldrich Potgieter',9000),P('William Mouw',15000),P('Nico Echavarria',15000),P('Kevin Roy Toy',18500),P('Cam Davis',30000,'Scam Davis'),P('Sargent Gordon',50000)]),
 E('Wyndham Championship','2026-08-09','PGA Tour','Michael Brennan','2085178629349155227',[P('J.T. Poston',3000,'The fake JT'),P('Tom Kim',3000),P('Blades Brown',6000),P('Sungjae Im',6000),P('Marco Penge',9000),P('Denny McCarthy',10000),P('Luke Clanton',12500),P('Nico Echavarria',15000),P('Davis Chatfield',25000),P('Matt Kuchar',25000,'KUCH')]),
 E('BMW Championship','2026-08-23','PGA Tour','Wyndham Clark','2090184184773980545',[P('Viktor Hovland',3000,'Vik Hovland'),P('Wyndham Clark',3500),P('Patrick Cantlay',4000,'Patty (ice)'),P('Michael Thorbjornsen',5500),P('Nicolai Hojgaard',7000)]),
 E('Tour Championship','2026-08-30','PGA Tour','Scottie Scheffler','2092258652262469692',[P('Sam Burns',2000),P('Collin Morikawa',2400),P('Tom Kim',5000),P('Akshay Bhatia',11000)]),
 E('Husqvarna British Masters','2026-08-30','DP World Tour','Joe Dean','2092258652262469692',[P('Yanhan Zhou',9000)]),
 E('Omega European Masters','2026-09-06','DP World Tour','Thriston Lawrence','2095329988765450493',[P('Angel Ayora',3500),P('David Puig',4500),P('Sudarshan Yellamaraju',6000,'Sudarshan Fellamaraju'),P('Martin Couvra',9000,'Martin Courvra'),P('Matteo Manassero',12500),P('Yanhan Zhou',15000),P('Frankie Capan',75000)]),
 E('Amgen Irish Open','2026-09-13','DP World Tour','Shane Lowry','2097812689942634990',[P('Tyrrell Hatton',2000),P('Angel Ayora',5000),P('David Puig',7500,'Dave Puig'),P('Yanhan Zhou',22500)]),
 E('BMW PGA Championship','2026-09-20','DP World Tour','J.J. Spaun','2100384575616582008',[P('Tyrrell Hatton',3500),P('Angel Ayora',8000),P('Brooks Koepka',9000),P('Thomas Detry',12500),P('David Puig',15000),P('Adrian Meronk',30000),P('Marty Pants',35000)]),
 E('Biltmore Championship Asheville','2026-09-20','PGA Tour','Jacob Bridgeman','2100384575616582008',[P('Davis Thompson',2500,'Dave Thompson'),P('Justin Thomas',3000,'The Real JT'),P('Billy Horschel',5000,'Billy Ho'),P('Chris Kirk',6000,'Charlie Kirk'),P('Davis Chatfield',15000),P('Davis Riley',20000),P('Aaron Wise',40000)]),
 E('FedEx Open de France','2026-09-27','DP World Tour','Matt Fitzpatrick','2102977916615180354',[P('Thomas Pieters',5000),P('Cameron Smith',6000,'Cam Smith'),P('Johannes Veerman',12500),P('Yanhan Zhou',25000)]),
 E('Alfred Dunhill Links Championship','2026-10-04','DP World Tour','Adrian Meronk','2105119260469317925',[P('Tyrrell Hatton',1400),P('Jose Ballester',8500),P('Caleb Surratt',14000),P('Yanhan Zhou',25000)]),
 E('Bank of Utah Championship','2026-10-04','PGA Tour','Austin Smotherman','2105119260469317925',[P('Marco Penge',3000),P('Johnny Keefer',4000),P('Harry Hall',5000),P('Nick Taylor',7000),P('Zecheng Dou',8000)]),
 E('Baycurrent Classic','2026-10-11','PGA Tour','Michael Brennan','2107959318901391409',[P('Collin Morikawa',1500),P('Johnny Keefer',4500),P('Nico Echavarria',10000),P('Ricky Castillo',11000),P('Nick Taylor',12500),P('Jinichiro Kozuma',20000)]),
 E('Open de Espana','2026-10-11','DP World Tour','Grant Forrest','2107959318901391409',[P('Jose Ballester',4000),P('Martin Couvra',10000,'Marty Couvra'),P('Bubba Watson',15000),P('Yanhan Zhou',22500)]),
 E('DP World India Championship','2026-10-18','DP World Tour','Eugenio Chacarra','2110504407393841602',[P('Aaron Rai',1600),P('Yuvraj Sandhu',30000)]),
 E('SJM Macao Open','2026-10-18','Other','Wang Wei-hsuan','2110504407393841602',[P('Yanhan Zhou',3500)],'Asian Tour event.'),
 E('VidantaWorld Mexico Open','2026-11-01','PGA Tour','Andrew Novak','2115610646477742409',[P('Blades Brown',3300),P('Neal Shipley',4000),P('Kristoffer Ventura',4500,'Kris Ventura'),P('Dave Ford',5500),P('Isaiah Salinda',8000),P('Aldrich Potgieter',9000),P('Adrien Dumont de Chassart',11000,'ADDC'),P('Alejandro Tosti',15000),P('Chandler Blanchet',15000)]),
 E('World Wide Technology Championship','2026-11-08','PGA Tour','Blades Brown','2118140660406526280',[P('Blades Brown',3200),P('Max Greyserman',5000),P('Neal Shipley',5500),P('Luke Clanton',6600),P('Adrien Dumont de Chassart',10000,'ADDC'),P('Zecheng Dou',12500),P('Alejandro Tosti',32500)]),
 E('Austin Championship','2026-11-16','PGA Tour','Chad Ramey','2120548692444787146',[P('Dave Ford',4000),P('Johnny Keefer',4000),P('Neal Shipley',6500),P('Davis Thompson',6500),P('Luke Clanton',7000),P('Austin Eckroat',8000),P('Emiliano Grillo',10000)]),
 E('RSM Classic','2026-11-23','PGA Tour','Marco Penge','2123265419637121025',[P('Jackson Koivun',2000),P('Dave Ford',6600),P('Johnny Keefer',7000),P('Neal Shipley',10000),P('Austin Eckroat',10000),P('Kensei Hirata',25000)]),
];
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim();
const rows = []; let n = 0;
events.sort((a,b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0); // newest first
for (const ev of events) {
  ev.picks.forEach((p, i) => {
    const stake = Math.round(TOWIN * 100 / p.o * 1000) / 1000;
    const win = norm(p.n) === norm(ev.winner);
    const notes = ['Estimated from X betting card: stake assumed so to-win = ' + TOWIN + 'u; result from final leaderboard.'];
    if (p.raw) notes.push('Card said "' + p.raw + '".');
    if (ev.extra) notes.push(ev.extra);
    n++;
    rows.push({
      id: 'x2026-' + String(n).padStart(3, '0'), date: ev.date, tournament: ev.name, market: 'Outright', pick: p.n, odds: p.o, book: '',
      link: 'https://x.com/i/status/' + ev.postId, units: stake, result: win ? 'win' : 'loss', closing: null,
      pl: win ? Math.round(stake * p.o / 100 * 1000) / 1000 : -stake, finish: win ? '1' : null, tour: ev.tour, source: 'x-estimate',
      notes: notes.join(' '), order: n, importKey: 'x|' + ev.date + '|' + norm(ev.name) + '|' + norm(p.n) + '|' + p.o
    });
  });
}
const out = process.argv[2] || 'backfill-x.js';
const meta = { source: 'Finn X betting cards (estimates)', generated: '2026-12-02', count: rows.length, toWinUnits: TOWIN, events: events.length };
require('fs').writeFileSync(out, '/* GreenBook X-card backfill: ESTIMATED picks (source "x-estimate"). Generated by tools/build-backfill.js.\n   Delete this file and its <script> tag to remove all of it. */\nwindow.GREENBOOK_BACKFILL_META = ' + JSON.stringify(meta) + ';\nwindow.GREENBOOK_BACKFILL = [\n' + rows.map(r => '  ' + JSON.stringify(r)).join(',\n') + '\n];\n');
const wins = rows.filter(r => r.result === 'win'), staked = rows.reduce((a,r)=>a+r.units,0), pl = rows.reduce((a,r)=>a+r.pl,0);
console.log(JSON.stringify(meta), 'wins', wins.map(w => w.pick + '@' + w.tournament), 'staked', staked.toFixed(2), 'pl', pl.toFixed(2));
