/* GreenBook /admin: tracked bettor profiles and picks. Not linked from the public pages.
   Needs the existing write key (GREENBOOK_WRITE_KEY). The key is kept only in this browser's
   localStorage, in the same slot as the app's Data tab, and sent only in the X-GreenBook-Key
   header to this site's /api/bets. Without a valid key only the key box shows. */
(function () {
  'use strict';
  var GB = window.GB, OV = window.GBOverlay, BT = window.GBBettors;
  var SEED = window.GREENBOOK_BETTORS_SEED || { bettors: {}, picks: [] };
  var KEY_STORE = 'greenbook.writeKey';
  var el = function (id) { return document.getElementById(id); };
  var esc = BT.esc;
  var state = { doc: { bets: [], bettors: {} }, profiles: {}, current: '', rows: [] };

  function getKey() { try { return localStorage.getItem(KEY_STORE) || ''; } catch (e) { return ''; } }
  function msg(id, text, kind) { var m = el(id); m.textContent = text || ''; m.className = 'ad-msg' + (kind ? ' ' + kind : ''); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // One call to /api/bets. Resolves { status, data } or { status, notApi: true }.
  function api(method, body) {
    var headers = { Accept: 'application/json' };
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers['X-GreenBook-Key'] = getKey(); }
    return fetch('/api/bets', { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
      if (!/json/i.test(r.headers.get('content-type') || '')) return { status: r.status, notApi: true };
      return r.json().then(function (d) { return { status: r.status, data: d }; }, function () { return { status: r.status, notApi: true }; });
    });
  }
  function errText(r) {
    if (r.notApi) return 'The /api/bets function is not reachable here (open the deployed site).';
    if (r.status === 401) return 'The write key was rejected.';
    if (r.status === 503) return 'Writes are turned off on the server (GREENBOOK_WRITE_KEY is not set in Netlify).';
    return (r.data && r.data.error) || ('HTTP ' + r.status);
  }
  // POST that must succeed; rejects with a readable message.
  function post(body) {
    return api('POST', body).then(function (r) {
      if (r.status === 200 && r.data && r.data.ok) return r.data;
      throw new Error(errText(r));
    }, function () { throw new Error('Offline, or the server did not answer.'); });
  }

  /* ---------- key ---------- */
  function checkKey() {
    var key = getKey();
    el('key-forget').disabled = !key;
    el('key-input').placeholder = key ? 'Key saved (hidden)' : 'Paste the write key';
    if (!key) { showMain(false); msg('key-msg', 'No key saved in this browser.'); return; }
    msg('key-msg', 'Checking the key…');
    api('POST', { action: 'ping' }).then(function (r) {
      if (r.status === 200 && r.data && r.data.ok) { msg('key-msg', 'Key accepted.', 'ok'); showMain(true); reload(); }
      else { msg('key-msg', errText(r), 'err'); showMain(false); }
    }, function () { msg('key-msg', 'Offline, or the server did not answer.', 'err'); showMain(false); });
  }
  function showMain(on) { el('admin-main').hidden = !on; }
  el('key-save').addEventListener('click', function () {
    var v = el('key-input').value.trim();
    if (!v) { msg('key-msg', 'Paste the key first.', 'err'); return; }
    try { localStorage.setItem(KEY_STORE, v); } catch (e) { msg('key-msg', 'Could not save the key in this browser.', 'err'); return; }
    el('key-input').value = '';
    checkKey();
  });
  el('key-forget').addEventListener('click', function () {
    try { localStorage.removeItem(KEY_STORE); } catch (e) { /* ignore */ }
    checkKey();
  });

  /* ---------- data ---------- */
  function reload() {
    return api('GET').then(function (r) {
      if (r.status !== 200 || !r.data || !Array.isArray(r.data.bets)) { msg('list-msg', errText(r), 'err'); return; }
      state.doc = r.data;
      state.profiles = BT.profilesFrom(state.doc, SEED);
      if (!state.current || (state.current !== '__new' && !state.profiles[state.current])) state.current = Object.keys(state.profiles)[0] || '__new';
      renderAll();
    }, function () { msg('list-msg', 'Offline, or the server did not answer.', 'err'); });
  }

  function renderAll() { renderPicker(); renderProfile(); renderPickFormBettors(); renderList(); }

  function renderPicker() {
    var ids = Object.keys(state.profiles);
    el('bettor-pick').innerHTML = ids.map(function (id) {
      var p = state.profiles[id];
      return '<option value="' + esc(id) + '">' + esc((p.name || id) + (p.active === false ? ' (inactive)' : '') + (state.doc.bettors && state.doc.bettors[id] ? '' : ' (seed profile, not saved yet)')) + '</option>';
    }).join('') + '<option value="__new">+ New bettor…</option>';
    el('bettor-pick').value = state.current;
    var id = state.current;
    el('bettor-links').innerHTML = '<a href="/bettors" target="_blank" rel="noopener">Public leaderboard</a>' +
      (id !== '__new' ? '<a href="/bettors/' + encodeURIComponent(id) + '" target="_blank" rel="noopener">Public page</a>' +
        '<a href="/bettors/' + encodeURIComponent(id) + '?drafts=1" target="_blank" rel="noopener">Preview with unconfirmed</a>' : '');
  }
  el('bettor-pick').addEventListener('change', function (e) { state.current = e.target.value; resetPickForm(); renderAll(); });

  function renderProfile() {
    var f = el('profile-form'), p = state.profiles[state.current] || {};
    var isNew = state.current === '__new';
    f.elements.id.value = isNew ? '' : state.current;
    f.elements.id.readOnly = !isNew;
    ['name', 'handle', 'profileUrl', 'imageUrl', 'unitNote'].forEach(function (k) { f.elements[k].value = p[k] || ''; });
    f.elements.defaultStakeMode.value = p.defaultStakeMode === 'risk' ? 'risk' : 'to-win';
    f.elements.assumeToWin.value = p.assumeToWin == null ? '' : p.assumeToWin;
    f.elements.active.checked = p.active !== false;
    msg('profile-msg', '');
  }
  el('profile-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, v = function (k) { return f.elements[k].value.trim(); };
    var handle = v('handle').replace(/^@/, '');
    var b = { id: v('id').toLowerCase(), name: v('name'), handle: handle, profileUrl: v('profileUrl') || (handle ? 'https://x.com/' + handle : ''),
      imageUrl: v('imageUrl'), unitNote: v('unitNote'), defaultStakeMode: f.elements.defaultStakeMode.value,
      assumeToWin: f.elements.assumeToWin.value.trim() === '' ? null : f.elements.assumeToWin.value, active: f.elements.active.checked };
    msg('profile-msg', 'Saving…');
    post({ action: 'bettor', bettor: b }).then(function (d) {
      state.current = d.bettor.id;
      return reload().then(function () { msg('profile-msg', 'Profile ' + d.status + '.', 'ok'); });
    }, function (err) { msg('profile-msg', err.message, 'err'); });
  });

  /* ---------- pick form ---------- */
  var pf = el('pick-form');
  pf.elements.market.innerHTML = GB.MARKETS.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');
  function renderPickFormBettors() {
    var cur = pf.elements.bettor.value;
    pf.elements.bettor.innerHTML = Object.keys(state.profiles).map(function (id) {
      return '<option value="' + esc(id) + '">' + esc(state.profiles[id].name || id) + '</option>';
    }).join('');
    pf.elements.bettor.value = state.current !== '__new' && !pf.elements.editId.value ? state.current : (cur || state.current);
    if (!pf.elements.editId.value) setStakeDefault();
    stakeUi();
  }
  function setStakeDefault() {
    var p = state.profiles[pf.elements.bettor.value];
    pf.elements.stakeMode.value = p && p.defaultStakeMode === 'risk' ? 'risk' : 'to-win';
    pf.elements.noUnits.checked = false;
  }
  function oddsFromForm() {
    var raw = pf.elements.odds.value.trim(), mode = pf.elements.oddsMode.value;
    if (!raw) return null;
    var o = mode === 'decimal' ? { oddsDecimal: raw } : mode === 'raw' ? { oddsRaw: raw } : { odds: raw };
    return { input: o, american: OV.normalizeOdds(o) };
  }
  function amount() { var s = pf.elements.amount.value.trim(); return s === '' ? null : Number(s); }
  function stakeUi() {
    var toWin = pf.elements.stakeMode.value === 'to-win';
    el('stake-label').textContent = toWin ? 'Units to win (blank = assumed 1u to win)' : 'Units risked (blank = assumed 1u to win if the bettor has an assumption)';
    var o = oddsFromForm(), a = amount();
    var row = { stakeMode: toWin ? 'to-win' : 'risk', odds: o ? o.american : null, units: toWin ? null : a, toWin: toWin ? a : null };
    el('stake-preview').textContent = o && o.american === null ? 'Odds not understood yet.' :
      'Stake: ' + BT.stakeLine(row) + (o && o.american !== null ? ' at ' + GB.formatAmerican(o.american) + ' (' + BT.decimalFromAmerican(o.american).toFixed(2) + ')' : '');
  }
  ['input', 'change'].forEach(function (ev) { pf.addEventListener(ev, function (e) { if (e.target.name === 'bettor' && ev === 'change' && !pf.elements.editId.value) setStakeDefault(); stakeUi(); }); });

  function resetPickForm() {
    pf.reset();
    pf.elements.editId.value = '';
    pf.elements.date.value = today();
    el('pick-title').textContent = 'Add a pick';
    el('pick-save').textContent = 'Add & confirm';
    el('pick-cancel').hidden = true;
    msg('pick-msg', '');
    renderPickFormBettors();
  }
  el('pick-cancel').addEventListener('click', resetPickForm);

  function findRow(id) { for (var i = 0; i < state.rows.length; i++) if (state.rows[i].id === id) return state.rows[i]; return null; }
  function loadIntoForm(r) {
    pf.elements.editId.value = r.id;
    pf.elements.bettor.value = OV.bettorKey(r);
    pf.elements.date.value = r.date || today();
    pf.elements.event.value = r.event || '';
    pf.elements.player.value = r.player || '';
    pf.elements.market.value = GB.MARKETS.indexOf(r.market) >= 0 ? r.market : 'Other';
    pf.elements.oddsMode.value = 'american';
    pf.elements.odds.value = r.odds === null || r.odds === undefined ? '' : GB.formatAmerican(r.odds);
    // Show the stake the row really holds: to-win only when it has toWin; risk when it has units.
    var dflt = (state.profiles[OV.bettorKey(r)] || {}).defaultStakeMode === 'risk' ? 'risk' : 'to-win';
    pf.elements.stakeMode.value = r.stakeMode === 'to-win' && r.toWin ? 'to-win' : (r.units && !r.unitsAssumed ? 'risk' : (r.stakeMode || dflt));
    pf.elements.amount.value = r.noUnits ? '' : (r.unitsAssumed ? '' : (pf.elements.stakeMode.value === 'to-win' ? (r.toWin || '') : (r.units || '')));
    pf.elements.noUnits.checked = !!r.noUnits;
    pf.elements.sourceType.value = r.sourceType || 'x';
    pf.elements.sourceUrl.value = r.sourceUrl || '';
    pf.elements.sourceLabel.value = r.sourceLabel || '';
    pf.elements.result.value = r.result || 'pending';
    el('pick-title').textContent = r.seed ? 'Edit seed pick (saving confirms it)' : 'Edit pick';
    el('pick-save').textContent = r.seed ? 'Save & confirm' : 'Save changes';
    el('pick-cancel').hidden = false;
    msg('pick-msg', '');
    stakeUi();
    pf.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Bet fields from the form. Returns { bet } or { error }.
  function betFromForm() {
    var v = function (k) { return pf.elements[k].value.trim(); };
    if (!v('event')) return { error: 'Add the event.' };
    if (!v('player')) return { error: 'Add the player.' };
    var o = oddsFromForm();
    if (!o || o.american === null) return { error: 'Odds not understood. Check the "Odds written as" choice.' };
    var a = amount();
    if (a !== null && !(a > 0)) return { error: 'Units must be a number above 0, or blank to use the assumed 1u to win (tick No units to leave it out).' };
    if (v('sourceType') === 'x' && !v('sourceUrl')) return { error: 'Add the link to the X post.' };
    var toWin = v('stakeMode') === 'to-win';
    var bet = { event: v('event'), date: v('date') || today(), player: v('player'), market: v('market'), odds: o.american,
      stakeMode: toWin ? 'to-win' : 'risk', toWin: toWin ? a : null, noUnits: !!f.elements.noUnits.checked, sourceType: v('sourceType'),
      sourceUrl: v('sourceUrl') || null, sourceLabel: v('sourceLabel') || null, result: v('result') };
    if (!toWin) bet.units = a;
    else if (a === null) bet.units = null;
    return { bet: bet };
  }

  // Create (source app) and confirm, so a bot cannot overwrite it later.
  function createAndConfirm(bet) {
    return post({ source: 'app', bet: bet }).then(function (d) {
      var id = d.results[0].id;
      return post({ action: 'confirm', id: id });
    });
  }

  pf.addEventListener('submit', function (e) {
    e.preventDefault();
    var b = betFromForm();
    if (b.error) { msg('pick-msg', b.error, 'err'); return; }
    var editId = pf.elements.editId.value, row = editId ? findRow(editId) : null, job;
    if (row && !row.seed) {
      job = post({ source: 'app', bet: Object.assign({ id: row.id }, b.bet) });
    } else {
      b.bet.bettor = row ? OV.bettorKey(row) : pf.elements.bettor.value;
      b.bet.sport = 'golf';
      if (!b.bet.bettor) { msg('pick-msg', 'Save a bettor profile first.', 'err'); return; }
      job = createAndConfirm(b.bet);
    }
    msg('pick-msg', 'Saving…');
    job.then(function () {
      resetPickForm();
      return reload().then(function () { msg('pick-msg', row ? 'Saved.' : 'Added and confirmed.', 'ok'); });
    }, function (err) { msg('pick-msg', err.message, 'err'); });
  });

  /* ---------- pick list ---------- */
  function seedBet(r) {
    return { bettor: OV.bettorKey(r), sport: 'golf', event: r.event, date: r.date, player: r.player, market: r.market, odds: r.odds,
      sourceType: r.sourceType, sourceUrl: r.sourceUrl, sourceLabel: r.sourceLabel };
  }
  function renderList() {
    var id = state.current;
    if (id === '__new' || !state.profiles[id]) { el('pick-list').innerHTML = '<li class="muted">Save a profile to add picks.</li>'; state.rows = []; return; }
    var bets = state.doc.bets || [];
    var mine = bets.filter(function (r) { return r && !r.deleted && OV.bettorKey(r) === id && OV.sportKey(r) === 'golf'; });
    var seeds = BT.seedRows(SEED, bets).filter(function (r) { return OV.bettorKey(r) === id; });
    state.rows = mine.concat(seeds).sort(function (a, b) { return (b.date || '') < (a.date || '') ? -1 : (b.date || '') > (a.date || '') ? 1 : 0; });
    if (!state.rows.length) { el('pick-list').innerHTML = '<li class="muted">No picks yet for this bettor.</li>'; return; }
    el('pick-list').innerHTML = state.rows.map(function (r) {
      var st = BT.stakeOf(r), src = BT.sourceLink(r), dec = BT.decimalFromAmerican(r.odds);
      var flags = (r.seed ? '<span class="ad-flag seed">Seed</span>' : '') + (r.needsConfirm ? '<span class="ad-flag nc">Needs confirm</span>' : '') +
        (r.unitsAssumed ? '<span class="ad-flag assumed">assumed: ' + BT.fmtU(st.toWin || 1) + ' to win</span>' : '') +
        (st.noUnits ? '<span class="ad-flag nounits">No units</span>' : '');
      var settle = '<select data-act="settle" aria-label="Result"' + (r.seed ? ' disabled title="Confirm it first"' : '') + '>' +
        GB.RESULTS.map(function (x) { return '<option value="' + x + '"' + (x === (r.result || 'pending') ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>';
      return '<li data-id="' + esc(r.id) + '"><div class="ad-main"><div class="ad-title">' + flags + esc(r.player) + ' · ' + esc(r.market) + ' · ' +
        esc(GB.formatAmerican(r.odds)) + (dec ? ' (' + dec.toFixed(2) + ')' : '') + '</div>' +
        '<div class="ad-meta">' + esc(r.event) + ' · ' + esc(r.date) + ' · ' + esc(BT.stakeLine(r)) + ' · ' +
        (src.url ? '<a href="' + esc(src.url) + '" target="_blank" rel="noopener noreferrer">' + esc(src.label) + '</a>' : esc(src.label)) + '</div></div>' +
        '<div class="ad-acts">' + settle +
        (r.needsConfirm || r.seed ? '<button type="button" class="btn btn-sm btn-ink" data-act="confirm">Confirm</button>' : '') +
        '<button type="button" class="btn btn-sm" data-act="edit">Edit</button>' +
        '<button type="button" class="btn btn-sm btn-danger" data-act="delete">' + (r.seed ? 'Dismiss' : 'Delete') + '</button></div></li>';
    }).join('');
  }
  function act(job, done) {
    msg('list-msg', 'Saving…');
    job.then(function () { return reload().then(function () { msg('list-msg', done, 'ok'); }); }, function (err) { msg('list-msg', err.message, 'err'); });
  }
  el('pick-list').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var li = b.closest('li[data-id]'), r = li && findRow(li.getAttribute('data-id'));
    if (!r) return;
    var a = b.getAttribute('data-act');
    if (a === 'edit') { loadIntoForm(r); return; }
    if (a === 'confirm') { act(r.seed ? createAndConfirm(seedBet(r)) : post({ action: 'confirm', id: r.id }), 'Confirmed.'); return; }
    if (a === 'delete') {
      if (!window.confirm('Remove this pick? ' + r.player + ' (' + r.event + ')')) return;
      act(post(r.seed ? { action: 'delete', id: r.id, bet: seedBet(r) } : { action: 'delete', id: r.id }), r.seed ? 'Seed pick dismissed.' : 'Deleted.');
    }
  });
  el('pick-list').addEventListener('change', function (e) {
    if (e.target.getAttribute('data-act') !== 'settle') return;
    var li = e.target.closest('li[data-id]'), r = li && findRow(li.getAttribute('data-id'));
    if (!r || r.seed) return;
    act(post({ source: 'app', bet: { id: r.id, result: e.target.value } }), 'Result saved.');
  });

  resetPickForm();
  if (!window.fetch || !/^https?:/.test(location.protocol)) msg('key-msg', 'Open this page on the deployed site: /admin needs the /api/bets function.', 'err');
  else checkKey();
})();
