/* GreenBook tour map. EDIT FREELY.
   Each event name is matched case-insensitively against the rules below, top to bottom;
   the FIRST rule that matches wins. A `match` entry is a plain substring, or a regex
   written as '/pattern/'. Anything that matches nothing is 'Other'.
   `byEvent` overrides everything (exact event name, case-insensitive).
   Picks that carry their own `tour` field (the X-card backfill) keep it.
   Order matters: LIV and the special cases sit above DP World Tour, which sits above
   PGA Tour, so 'BMW PGA Championship' is DP World and 'British Masters' is not the Masters.
   The majors (Masters, PGA Championship, U.S. Open, The Open) count under PGA Tour. */
window.GREENBOOK_TOURS = [
  { tour: 'LIV', match: ['/^liv\\b/'] },
  // Women's golf, seniors, amateurs, team events, Olympics, Q-School, Korn Ferry,
  // Challenge Tour, Asian Tour, pro-ams: kept apart under Other.
  { tour: 'Other', match: ['women', 'lpga', 'mizuho', 'muzuho', 'senior', 'olympic', 'ryder cup', 'presidents cup',
    'q school', 'q-school', 'grant thornton', 'mcmanus', 'international series', 'macao', 'macau',
    'saudi international', 'malaysian open', 'challenge open', 'vaudreil', 'golf challenge open',
    'panama championship', 'astara', 'agentina open', 'argentina open', 'korn ferry', 'knoxville', 'unknown event'] },
  { tour: 'DP World Tour', match: ['dp world', 'hero dubai', 'dubai desert', 'dubai invitational', 'qatar', 'bahrain',
    'abu dhabi', 'ras al khaimah', 'kenya open', 'south african open', 'joburg', 'alfred dunhill', 'nedbank',
    'hainan', 'indian open', 'india championship', 'catalunya', 'open de france', 'open de espana', 'spanish open',
    "open d'italia", 'italian open', 'klm', 'dutch open', 'irish open', 'bmw pga', 'bmw international',
    'european masters', 'british masters', 'czech masters', 'andalucia masters', 'soudal', 'belgian',
    'made in himmerland', 'danish', 'nexo', 'cazoo', 'wales open', 'scandinavian', 'nordea', 'australian open',
    'australian pga', 'hong kong open', 'singapore classic', 'singapore open', 'japan open', 'mauritius',
    'portugal masters', 'magical kenya', 'turkish airlines', 'volvo china', 'korea championship', 'genesis championship'] },
  { tour: 'PGA Tour', match: ['/^(the )?masters$/', 'pga championship', '/^(the )?u\\.?s\\.? open$/', '/^(the )?open( championship)?$/',
    'scottish open', 'players', 'sentry', 'sony', 'american express', 'farmer', 'pebble beach', 'phoenix', 'pheonix', 'waste management',
    'genesis invitational', 'cognizant', 'honda', 'arnold palmer', 'puerto rico', 'valspar', 'houston open', 'valero',
    'match play', 'corales', 'rbc', 'heritage', 'zurich', 'byron nelson', 'cj cup', 'wells fargo', 'truist', 'myrtle beach',
    'charles schwab', 'memorial', 'travelers', 'rocket', 'john deere', 'barracuda', 'barracuda champiobship',
    '3m open', 'wyndham', 'st jude', 'st. jude', 'bmw championship', 'tour championship', 'procore', 'fortinet',
    'sanderson', 'shriners', 'zozo', 'black desert', 'bank of utah', 'baycurrent', 'world wide technology',
    'mexico open', 'bermuda', 'rsm classic', 'hero world challenge', 'cadillac', 'biltmore', 'austin championship',
    'texas open', 'canadian open', 'tournament of champions', 'mayakoba'] }
];
// Exceptions by exact event name (wins over the rules above).
window.GREENBOOK_TOURS.byEvent = {
  'dp world tour bmw championship': 'DP World Tour'
};
