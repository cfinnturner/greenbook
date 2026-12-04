/* GreenBook tracked bettors: starting profiles and a few example picks.
   Public information only, copied from the bettors' public posts: pick fields (event, date,
   player, market, odds) plus a link to the source. Never newsletter text or write-ups, and no
   units (none were stated). Seed picks are NOT stored on the server: /admin and the public
   pages with ?drafts=1 show them as "Needs confirm" until Finn confirms them in /admin, which
   saves them as real overlay rows. A seed is hidden once the overlay holds the same pick.
   Profiles saved in /admin (the overlay's `bettors` map) win over these.
   Browser global window.GREENBOOK_BETTORS_SEED; node: require('./bettors-seed.js'). */
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = data;
  else root.GREENBOOK_BETTORS_SEED = data;
})(typeof self !== 'undefined' ? self : this, {
  bettors: {
    'pat-mayo': {
      id: 'pat-mayo', name: 'Pat Mayo', handle: 'ThePME', profileUrl: 'https://x.com/ThePME',
      imageUrl: 'https://pbs.twimg.com/profile_images/1882104405043933185/f4pQFGna_400x400.jpg',
      unitNote: "He doesn't post units; we assume 1u to win per pick.",
      defaultStakeMode: 'to-win', assumeToWin: 1, active: true, createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z'
    },
    mattvincenzi: {
      id: 'mattvincenzi', name: 'Matt Vincenzi', handle: 'MattVincenziPGA', profileUrl: 'https://x.com/MattVincenziPGA',
      imageUrl: 'https://pbs.twimg.com/profile_images/2051940879150043137/NIYKAagU_400x400.jpg',
      unitNote: 'Bets are sized to win the same amount each time (to-win units); GreenBook converts to units risked from the odds.',
      defaultStakeMode: 'to-win', assumeToWin: 1, active: true, createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z'
    }
  },
  // No Matt Vincenzi picks: his picks are in linked articles (not read here), and his one X pick
  // post seen so far does not name the event.
  picks: [
    { id: 'seed-pat-mayo-1', bettor: 'pat-mayo', event: 'Hero World Challenge', date: '2026-12-03', player: 'JJ Spaun',
      market: 'First-round leader', odds: 1400, stakeMode: 'to-win', toWin: 1, unitsAssumed: true, units: 0.0714, sourceType: 'x', sourceUrl: 'https://x.com/ThePME/status/2128495721670160548' },
    { id: 'seed-pat-mayo-2', bettor: 'pat-mayo', event: 'Hero World Challenge', date: '2026-12-03', player: 'Akshay Bhatia',
      market: 'First-round leader', odds: 2200, stakeMode: 'to-win', toWin: 1, unitsAssumed: true, units: 0.0455, sourceType: 'x', sourceUrl: 'https://x.com/ThePME/status/2128495721670160548' },
    { id: 'seed-pat-mayo-3', bettor: 'pat-mayo', event: 'Australian Open', date: '2026-12-02', player: 'Jose Luis Ballester',
      market: 'First-round leader', odds: 6600, stakeMode: 'to-win', toWin: 1, unitsAssumed: true, units: 0.0152, sourceType: 'x', sourceUrl: 'https://x.com/ThePME/status/2128144447515062555' },
    { id: 'seed-pat-mayo-4', bettor: 'pat-mayo', event: 'Australian Open', date: '2026-12-02', player: 'Cameron Davis',
      market: 'First-round leader', odds: 8000, stakeMode: 'to-win', toWin: 1, unitsAssumed: true, units: 0.0125, sourceType: 'x', sourceUrl: 'https://x.com/ThePME/status/2128144447515062555' },
    { id: 'seed-pat-mayo-5', bettor: 'pat-mayo', event: 'Hero World Challenge', date: '2026-12-02', player: 'Scottie Scheffler',
      market: 'Outright', odds: 200, stakeMode: 'to-win', toWin: 1, unitsAssumed: true, units: 0.5, sourceType: 'newsletter', sourceLabel: 'Newsletter',
      sourceUrl: 'https://mayomedia.substack.com/p/hero-australian-open-nedbank-picks' }
  ]
});
