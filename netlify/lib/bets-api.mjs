// GreenBook overlay API logic, kept apart from the Netlify wrapper (netlify/functions/bets.mjs)
// so tests can run it with an in-memory store and no packages.
//
//   GET    /api/bets                   public: the whole overlay { version, updatedAt, bets: [...] },
//                                      including deleted rows (deleted: true) so clients can sync deletes.
//   POST   /api/bets                   needs header X-GreenBook-Key. JSON body, one of:
//            { "bet": {...} }  or  { "bets": [{...}, ...] }        add or update (action "upsert", the default)
//            { "action": "confirm", "id": "..." [, "bet": {...}] }  confirm a bot row (optional edits first)
//            { "action": "delete",  "id": "..." [, "bet": {...}] }  soft delete (tombstone)
//            { "action": "bettor", "bettor": {...} }                add or update a tracked bettor profile
//            { "action": "ping" }                                   check the key: 200 good key, 401 wrong, 503 off
//          "source" ("bot-chat" | "bot-x" | "app") goes on the body or on each bet; default "bot-chat".
//   DELETE /api/bets?id=...            needs the key; same as action "delete".
//
// Writes are all-or-nothing: if any bet in a request is invalid, nothing is saved (400).
// Missing pick data (same rule as the app, GB.pickGaps):
//   - golf player missing or a placeholder ("BET99 bet", "Unknown", "TBD", "N/A", "-"): 400 player_required
//   - odds that cannot be read ("abc"): 400 odds_invalid
//   - odds missing: saved, but forced to needsConfirm: true with gaps: ['odds'] (a caller cannot send
//     needsConfirm: false to skip it) and the response carries a `warnings` array
//   - an update never blanks an existing player or odds (empty odds are ignored; an empty/placeholder player is 400)
//   - confirm while the row still has gaps (after the optional "bet" edits): 409 still_missing
// Each bet carries `bettor` (default "Finn") and `sport` (default "golf"), plus an optional
// `sourceUrl`; see public/js/overlay.js. The document is { version, updatedAt, bettors: {}, bets }.
import { createHash, timingSafeEqual } from 'node:crypto';
import OV from '../../public/js/overlay.js';
import SEED from '../../public/js/bettors-seed.js';

export const BLOB_KEY = 'overlay';
const ACTIONS = ['upsert', 'confirm', 'delete', 'bettor', 'ping'];

// Known tracked bettors: the seed profiles, with the ones saved in the overlay on top.
function profilesOf(doc) {
  return Object.assign({}, (SEED && SEED.bettors) || {}, doc.bettors || {});
}

function json(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, extra || {})
  });
}

// Constant-time key check: compare SHA-256 digests (always 32 bytes) with timingSafeEqual.
export function keyMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || !given || !expected || given.length > 512) return false;
  const h = (s) => createHash('sha256').update(s, 'utf8').digest();
  return timingSafeEqual(h(given), h(expected));
}

async function readDoc(store) {
  if (typeof store.getWithMetadata === 'function') {
    const r = await store.getWithMetadata(BLOB_KEY, { type: 'json' });
    return { doc: r ? r.data : null, etag: r ? r.etag : null, exists: !!(r && r.data) };
  }
  const doc = await store.get(BLOB_KEY, { type: 'json' });
  return { doc, etag: null, exists: !!doc };
}

// Read, change, write. Uses the blob ETag for a conditional write when the store supports it
// (retries a few times if another write landed in between); otherwise last write wins.
async function mutate(store, now, change) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await readDoc(store);
    const doc = OV.normalizeDoc(cur.doc ? JSON.parse(JSON.stringify(cur.doc)) : null);
    const out = change(doc);
    if (out.error) return out;
    doc.updatedAt = now;
    const opts = cur.etag ? { onlyIfMatch: cur.etag } : cur.exists ? {} : { onlyIfNew: true };
    const res = await store.setJSON(BLOB_KEY, doc, opts);
    if (res && res.modified === false) continue; // someone else wrote first; try again
    return out;
  }
  return { error: 'busy, try again', status: 409 };
}

function listOf(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body.bets)) return body.bets;
  if (body.bet && typeof body.bet === 'object') return [body.bet];
  return null;
}

function runAction(doc, body, now) {
  const action = body.action || 'upsert';
  const defaultSource = body.source || 'bot-chat';
  const results = [], warnings = [];
  const opts = { profiles: profilesOf(doc), allowMissingOdds: true };
  if (action === 'bettor') {
    const r = OV.upsertBettor(doc, body.bettor, now);
    if (r.error) return { error: r.error };
    return { results: [], bettor: r.bettor, bettorStatus: r.status };
  }
  if (action === 'upsert') {
    const bets = listOf(body);
    if (!bets || !bets.length) return { error: 'send "bet": {...} or "bets": [...]' };
    if (bets.length > OV.LIMITS.betsPerRequest) return { error: 'at most ' + OV.LIMITS.betsPerRequest + ' bets per request', status: 413 };
    for (let i = 0; i < bets.length; i++) {
      const b = bets[i] || {};
      const src = typeof b === 'object' && b.source ? b.source : defaultSource;
      // Missing odds: the bet is kept (never lost) but forced to needsConfirm with gaps ['odds'].
      // A placeholder or missing player is refused (player_required); unreadable odds too (odds_invalid).
      const r = OV.upsert(doc, b, src, now, opts);
      if (r.error) return { error: 'bet ' + (i + 1) + ': ' + r.error, code: r.code };
      results.push({ id: r.row.id, status: r.status });
      (r.warnings || []).forEach((w) => warnings.push('bet ' + (i + 1) + ': ' + w));
    }
    return { results, warnings };
  }
  const ids = Array.isArray(body.ids) ? body.ids : body.id !== undefined ? [body.id] : [];
  if (!ids.length || ids.length > OV.LIMITS.betsPerRequest || ids.some((id) => typeof id !== 'string' || id.length > 64)) {
    return { error: 'send "id": "..." (or "ids": [...])' };
  }
  const src = body.source || 'app';
  for (const id of ids) {
    const r = action === 'confirm' ? OV.confirm(doc, id, body.bet || null, src, now, opts) : OV.remove(doc, id, body.bet || null, src, now);
    if (r.error) return { error: r.error, code: r.code, status: r.notFound ? 404 : r.status || 400 };
    results.push({ id: r.row.id, status: r.status });
  }
  return { results, warnings };
}

// opts: { store, getWriteKey: () => string, now?: () => ISO string }
export async function handle(req, opts) {
  const { store } = opts;
  const now = (opts.now || (() => new Date().toISOString()))();
  const method = req.method.toUpperCase();

  if (method === 'GET' || method === 'HEAD') {
    const { doc } = await readDoc(store);
    return json(200, OV.normalizeDoc(doc));
  }
  if (method !== 'POST' && method !== 'DELETE') return json(405, { error: 'method not allowed' }, { allow: 'GET, POST, DELETE' });

  const expected = opts.getWriteKey ? opts.getWriteKey() : '';
  if (!expected) return json(503, { error: 'writes disabled' });
  if (!keyMatches(req.headers.get('x-greenbook-key'), expected)) return json(401, { error: 'missing or wrong write key' });

  let body;
  if (method === 'DELETE') {
    body = { action: 'delete', id: new URL(req.url).searchParams.get('id') || undefined, source: 'app' };
  } else {
    const len = Number(req.headers.get('content-length') || 0);
    if (len > OV.LIMITS.bodyBytes) return json(413, { error: 'body too large (max ' + OV.LIMITS.bodyBytes + ' bytes)' });
    const text = await req.text();
    if (Buffer.byteLength(text, 'utf8') > OV.LIMITS.bodyBytes) return json(413, { error: 'body too large (max ' + OV.LIMITS.bodyBytes + ' bytes)' });
    try { body = JSON.parse(text); } catch (e) { return json(400, { error: 'body must be JSON' }); }
    if (!body || typeof body !== 'object') return json(400, { error: 'body must be a JSON object or array' });
    if (!Array.isArray(body) && body.action !== undefined && ACTIONS.indexOf(body.action) < 0) {
      return json(400, { error: 'action must be upsert, confirm, delete, bettor or ping' });
    }
    // ping: the key is good (checked above); nothing is read or written
    if (!Array.isArray(body) && body.action === 'ping') return json(200, { ok: true });
    // a bare bet object (no bet/bets/action) is treated as one bet
    if (!Array.isArray(body) && !body.action && !body.bet && !body.bets) body = { bet: body, source: body.source };
  }

  const out = await mutate(store, now, (doc) => {
    const r = runAction(doc, body, now);
    if (!r.error) r.bets = r.results.map((x) => doc.bets.find((b) => b.id === x.id));
    return r;
  });
  // Coded errors: { error: 'player_required' | 'odds_invalid' | 'still_missing', message }.
  if (out.error) return json(out.status || 400, out.code ? { error: out.code, message: out.error } : { error: out.error });
  if (out.bettor) return json(200, { ok: true, status: out.bettorStatus, bettor: out.bettor });
  const ok = { ok: true, results: out.results, bets: out.bets };
  if (out.warnings && out.warnings.length) ok.warnings = out.warnings;
  return json(200, ok);
}
