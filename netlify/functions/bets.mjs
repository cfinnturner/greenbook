// Netlify Function: GreenBook overlay store at /api/bets (see netlify/lib/bets-api.mjs and the
// README section "Auto-record (bot API)"). Data lives in one Netlify Blobs document.
// The write key comes from the GREENBOOK_WRITE_KEY environment variable (Netlify site settings);
// it is never in git. Without it, reads still work and writes return 503.
import { getStore } from '@netlify/blobs';
import { handle } from '../lib/bets-api.mjs';

function writeKey() {
  const fromNetlify = typeof Netlify !== 'undefined' && Netlify.env ? Netlify.env.get('GREENBOOK_WRITE_KEY') : '';
  return fromNetlify || process.env.GREENBOOK_WRITE_KEY || '';
}

export default async (req) => handle(req, {
  store: getStore({ name: 'greenbook-overlay', consistency: 'strong' }),
  getWriteKey: writeKey
});

export const config = { path: '/api/bets' };
