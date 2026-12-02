/* GreenBook UI. Data is saved only in this browser (localStorage). No server, no accounts. */
(function () {
  'use strict';
  var GB = window.GB;
  var STORE = 'greenbook.v1';
  var seeded = false; // true when load() fell back to the bundled history
  var state = load();
  if (seeded) save(); // so later edits in this browser stick
  var ui ={ filter: 'all', search: '', limit: 100, editing: null, openEvent: null };

  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

  // Saved state with picks wins (your edits and imports). Missing, corrupt or empty storage
  // (including the empty v1 preview) starts from a copy of the bundled 2022–2026 history.
  function load() {
    var settings = null;
    try {
      var d = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (d && typeof d === 'object') {
        if (d.settings && typeof d.settings === 'object') settings = d.settings;
        if (Array.isArray(d.picks) && d.picks.length) { d.settings = settings || {}; return d; }
      }
    } catch (e) { /* corrupt or blocked storage: fall back to the bundle */ }
    var picks = GB.bundledCopy(window.GREENBOOK_BUNDLED);
    seeded = picks.length > 0;
    return { picks: picks, settings: settings || { oddsView: 'american' } };
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch (e) { alert('Could not save in this browser (storage full or blocked). Export a CSV backup.'); }
  }
  var view = function () { return state.settings.oddsView || 'american'; };

  /* ---------- formatting ---------- */
  function units(n, signed) {
    var v = GB.round(n, 2), s = Math.abs(v).toFixed(2) + 'u';
    if (!signed) return (v < 0 ? '−' : '') + s;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + s;
  }
  function pct(n, signed) {
    if (n === null || n === undefined) return 'n/a';
    var v = n * 100;
    return (signed && v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
  }
  function clvText(s) {
    if (!s.clvCount) return 'n/a';
    var pts = s.clvPoints * 100;
    return (pts > 0 ? '+' : pts < 0 ? '−' : '') + Math.abs(pts).toFixed(2) + ' pts (' + pct(s.clvRelative, true) + ')';
  }
  function cls(n) { return n > 0.0000001 ? 'pos' : n < -0.0000001 ? 'neg' : ''; }
  function niceDate(d) {
    if (!d) return '';
    if (/^\d{4}-01-01$/.test(d)) return d.slice(0, 4); // old-sheet imports only know the season
    var dt = new Date(d + 'T12:00:00');
    return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function sorted(picks) {
    return picks.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (a.order || 0) - (b.order || 0);
    });
  }

  /* ---------- summary ---------- */
  function renderBook() {
    var s = GB.summarize(state.picks);
    var num = $('#sum-profit');
    num.textContent = units(s.profit, true);
    num.className = 'verdict-num ' + cls(s.profit);
    $('#sum-line').textContent = s.settled
      ? 'ROI ' + pct(s.roi, true) + ' on ' + units(s.staked) + ' staked across ' + s.settled + ' settled pick' + (s.settled === 1 ? '' : 's') + '.'
      : 'No settled picks yet.';
    var rows = [
      ['Units staked', units(s.staked)],
      ['Profit', '<span class="' + cls(s.profit) + '">' + units(s.profit, true) + '</span>'],
      ['ROI', '<span class="' + cls(s.roi || 0) + '">' + pct(s.roi, true) + '</span>'],
      ['Record (W–L–P)', s.wins + '–' + s.losses + '–' + s.pushes],
      ['Pending', String(s.pending)],
      ['CLV' + (s.clvCount ? ' · ' + s.clvCount + ' with close' : ''), clvText(s)]
    ];
    $('#sum-ledger').innerHTML = rows.map(function (r) {
      return '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>';
    }).join('');
    var tb = $('#market-table tbody');
    var mk = GB.byMarket(state.picks);
    tb.innerHTML = mk.length ? mk.map(function (m) {
      var x = m.summary;
      return '<tr><td>' + esc(m.market) + '</td><td class="n">' + x.count + '</td><td class="n">' + units(x.staked) +
        '</td><td class="n ' + cls(x.profit) + '">' + units(x.profit, true) + '</td><td class="n">' + pct(x.roi, true) +
        '</td><td class="n">' + (x.clvCount ? pct(x.clvRelative, true) : 'n/a') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="empty">Nothing yet.</td></tr>';
  }

  /* ---------- picks ---------- */
  function filteredPicks() {
    var q = GB.norm(ui.search);
    return sorted(state.picks).filter(function (p) {
      if (ui.filter === 'pending' && p.result !== 'pending') return false;
      if (ui.filter === 'settled' && p.result === 'pending') return false;
      return !q || GB.norm(p.pick + ' ' + p.tournament + ' ' + p.market).indexOf(q) >= 0;
    });
  }
  function resultText(p) {
    if (p.result === 'pending') return '<span class="tag pending">Pending</span>';
    var pl = GB.pickProfit(p);
    return '<span class="tag ' + p.result + '">' + p.result + '</span> <span class="' + cls(pl) + '">' + units(pl, true) + '</span>';
  }
  function renderPicks() {
    var list = filteredPicks();
    var shown = list.slice(0, ui.limit);
    $('#pick-list').innerHTML = shown.map(function (p) {
      return '<li><button type="button" data-id="' + esc(p.id) + '">' +
        '<span class="p-name">' + esc(p.pick) + '</span>' +
        '<span class="p-odds">' + esc(GB.formatOdds(p.odds, view())) + ' · ' + esc(GB.fmtUnits(p.units)) + '</span>' +
        '<span class="p-meta">' + esc(p.market) + ' · ' + esc(p.tournament) + ' · ' + esc(niceDate(p.date)) + (p.book ? ' · ' + esc(p.book) : '') + '</span>' +
        '<span class="p-res">' + resultText(p) + '</span></button></li>';
    }).join('');
    $('#picks-empty').hidden = state.picks.length > 0;
    $('#btn-more').hidden = list.length <= ui.limit;
  }

  /* ---------- events ---------- */
  function renderEvents() {
    var evs = GB.events(state.picks);
    $('#events-empty').hidden = evs.length > 0;
    $('#event-list').innerHTML = evs.map(function (e) {
      var s = e.summary, open = ui.openEvent === e.key;
      var body = '';
      if (open) {
        body = '<div class="ev-body"><div class="sheet-wrap"><table class="sheet"><thead><tr><th>Pick</th><th>Market</th><th class="n">Odds</th><th class="n">Units</th><th>Result</th><th class="n">P/L</th></tr></thead><tbody>' +
          e.picks.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }).map(function (p) {
            var pl = GB.pickProfit(p);
            var link = safeUrl(p.link);
            return '<tr><td>' + (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">' + esc(p.pick) + '</a>' : esc(p.pick)) +
              '</td><td>' + esc(p.market) + '</td><td class="n">' + esc(GB.formatOdds(p.odds, view())) + '</td><td class="n">' + esc(GB.fmtUnits(p.units)) +
              '</td><td><span class="tag ' + p.result + '">' + p.result + '</span></td><td class="n ' + cls(pl) + '">' + (p.result === 'pending' ? '–' : units(pl, true)) + '</td></tr>';
          }).join('') + '</tbody></table></div></div>';
      }
      return '<li><button type="button" class="ev-head" data-key="' + esc(e.key) + '" aria-expanded="' + open + '">' +
        '<span class="ev-name">' + esc(e.tournament) + '</span>' +
        '<span class="ev-pl ' + cls(s.profit) + '">' + (s.settled ? units(s.profit, true) : 'Pending') + '</span>' +
        '<span class="ev-meta">' + esc(niceDate(e.date)) + ' · ' + e.picks.length + ' pick' + (e.picks.length === 1 ? '' : 's') +
        ' · ' + s.wins + 'W ' + s.losses + 'L' + (s.pushes ? ' ' + s.pushes + 'P' : '') + (s.pending ? ' · ' + s.pending + ' pending' : '') + '</span>' +
        '</button>' + body + '</li>';
    }).join('');
  }

  /* ---------- weekly card ---------- */
  function cardEvents() { return GB.events(state.picks).slice(0, 40); }
  function renderCardOptions() {
    var evs = cardEvents(), sel = $('#card-event'), cur = sel.value;
    sel.innerHTML = evs.map(function (e) {
      return '<option value="' + esc(e.key) + '">' + esc(e.tournament) + ' · ' + esc(niceDate(e.date)) + '</option>';
    }).join('');
    if (cur && evs.some(function (e) { return e.key === cur; })) sel.value = cur;
    var e = currentCardEvent();
    if (e && (!$('#card-title').dataset.touched || $('#card-title').dataset.for !== e.key)) {
      $('#card-title').value = e.tournament; $('#card-title').dataset.for = e.key; delete $('#card-title').dataset.touched;
    }
  }
  function currentCardEvent() {
    var key = $('#card-event').value;
    return cardEvents().filter(function (e) { return e.key === key; })[0] || cardEvents()[0] || null;
  }
  function renderCard() {
    renderCardOptions();
    var e = currentCardEvent();
    var picks = e ? e.picks.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }) : [];
    var title = $('#card-title').value.trim() || (e ? e.tournament : 'This week');
    var total = picks.reduce(function (t, p) { return t + (Number(p.units) || 0); }, 0);
    GBCard.drawCard($('#card-canvas'), {
      title: title,
      subtitle: e ? niceDate(e.date) + '  ·  ' + picks.length + ' pick' + (picks.length === 1 ? '' : 's') + '  ·  ' + GB.round(total, 2) + 'u total' : '',
      picks: picks.map(function (p) {
        return { pick: p.pick, market: p.market, oddsText: GB.formatOdds(p.odds, view()), unitsText: GB.fmtUnits(p.units) };
      })
    });
    $('#card-caption').value = e ? GB.caption(title, picks, view()) : '';
  }

  /* ---------- render ---------- */
  function renderAll() {
    $$('.seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.odds === view())); });
    renderBook(); renderPicks(); renderEvents();
    if (!$('#view-card').hidden) renderCard();
    var names = {};
    state.picks.forEach(function (p) { names[p.tournament] = 1; });
    $('#tournament-list').innerHTML = Object.keys(names).slice(-60).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }

  function show(name) {
    $$('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + name; });
    $$('.tabbar button').forEach(function (b) {
      if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (name === 'card') renderCard();
    window.scrollTo(0, 0);
  }

  /* ---------- pick dialog ---------- */
  var form = $('#pick-form'), dlg = $('#pick-dialog');
  form.elements.market.innerHTML = GB.MARKETS.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');

  function openPick(p) {
    ui.editing = p ? p.id : null;
    $('#dlg-title').textContent = p ? 'Edit pick' : 'Add pick';
    $('#btn-delete').hidden = !p;
    $('#form-error').textContent = '';
    var f = form.elements, last = sorted(state.picks)[0];
    var now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    f.date.value = p ? (p.date || '') : today;
    f.tournament.value = p ? p.tournament : (last ? last.tournament : '');
    f.market.value = p ? p.market : 'Outright';
    f.pick.value = p ? p.pick : '';
    f.odds.value = p ? GB.formatAmerican(p.odds) : '';
    f.units.value = p ? p.units : 1;
    f.book.value = p ? p.book : '';
    f.link.value = p ? p.link : '';
    f.result.value = p ? p.result : 'pending';
    f.closing.value = p ? GB.formatAmerican(p.closing) : '';
    f.notes.value = p ? p.notes : '';
    var note = $('#pl-note');
    note.hidden = !(p && typeof p.pl === 'number');
    if (!note.hidden) note.textContent = 'Profit comes from your old sheet (' + units(p.pl, true) + '). Changing the result here switches it to the odds maths.';
    dlg.showModal();
    setTimeout(function () { (p ? f.result : f.pick).focus(); }, 0);
  }

  // Longshots default to 0.5u when units were left at 1 and odds are +5000 or longer.
  form.elements.odds.addEventListener('change', function () {
    var o = GB.parseAmerican(form.elements.odds.value);
    if (!ui.editing && o !== null && o >= 5000 && form.elements.units.value === '1') form.elements.units.value = '0.5';
  });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = form.elements, err = '';
    var odds = GB.parseAmerican(f.odds.value), closing = f.closing.value.trim() ? GB.parseAmerican(f.closing.value) : null;
    var u = parseFloat(f.units.value);
    if (!f.tournament.value.trim()) err = 'Add the tournament.';
    else if (!f.pick.value.trim()) err = 'Add the pick (player).';
    else if (odds === null) err = 'Odds taken must be American, like +2000 or -118.';
    else if (f.closing.value.trim() && closing === null) err = 'Closing odds must be American, like +1600 or -125.';
    else if (!(u > 0)) err = 'Units must be more than 0.';
    else if (f.link.value.trim() && !safeUrl(f.link.value.trim())) err = 'Link must start with http:// or https://';
    if (err) { $('#form-error').textContent = err; return; }
    var data = { date: f.date.value, tournament: f.tournament.value, market: f.market.value, pick: f.pick.value, odds: odds,
      units: u, book: f.book.value, link: f.link.value, result: f.result.value, closing: closing, notes: f.notes.value };
    if (ui.editing) {
      var p = state.picks.filter(function (x) { return x.id === ui.editing; })[0];
      if (p) {
        if (typeof p.pl === 'number' && (p.result !== data.result || p.odds !== odds || p.units !== u)) delete p.pl;
        Object.keys(data).forEach(function (k) { p[k] = k === 'tournament' || k === 'pick' || k === 'book' || k === 'link' || k === 'notes' ? String(data[k]).trim() : data[k]; });
      }
    } else {
      state.picks.push(GB.makePick(data));
    }
    save(); dlg.close(); renderAll();
  });
  $('#btn-cancel').addEventListener('click', function () { dlg.close(); });
  $('#btn-delete').addEventListener('click', function () {
    if (!ui.editing || !confirm('Delete this pick?')) return;
    state.picks = state.picks.filter(function (x) { return x.id !== ui.editing; });
    save(); dlg.close(); renderAll();
  });

  /* ---------- import / export ---------- */
  function report(html) { var r = $('#import-report'); r.innerHTML = html; r.hidden = false; }

  async function importFile(file) {
    var oddsMode = $('#legacy-odds').value, batches = [];
    if (/\.xlsx$/i.test(file.name)) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open .xlsx files. Save the season sheet as CSV and import that.');
      var sheets = await GBXlsx.readXlsx(await file.arrayBuffer());
      sheets.forEach(function (sh) {
        if (!GB.looksLikeLegacy(sh.rows)) { batches.push({ name: sh.name, skipped: true }); return; }
        var res = GB.picksFromLegacy(sh.rows, { name: sh.name, year: /^\d{4}$/.test(sh.name) ? sh.name : null, oddsMode: oddsMode });
        res.format = 'sheet ' + sh.name + ' (odds read as ' + res.oddsMode + ')';
        batches.push(res);
      });
    } else {
      var res = GB.importText(await file.text(), { oddsMode: oddsMode, name: file.name });
      batches.push(res);
    }
    var lines = [], errors = [], totals = { added: 0, updated: 0, unchanged: 0 };
    batches.forEach(function (b) {
      if (b.skipped) { lines.push('Skipped sheet “' + esc(b.name) + '” (not a season sheet).'); return; }
      var m = GB.mergePicks(state.picks, b.picks);
      state.picks = m.picks;
      totals.added += m.added; totals.updated += m.updated; totals.unchanged += m.unchanged;
      lines.push(esc(b.format) + ': ' + b.picks.length + ' rows → ' + m.added + ' new, ' + m.updated + ' updated, ' + m.unchanged + ' already here.');
      errors = errors.concat(b.errors || []);
    });
    save(); renderAll();
    report('<b>' + esc(file.name) + '</b>: ' + totals.added + ' added, ' + totals.updated + ' updated, ' + totals.unchanged + ' already in your book.<ul>' +
      lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') +
      errors.slice(0, 50).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
      (errors.length > 50 ? '<li>…and ' + (errors.length - 50) + ' more notes.</li>' : '') + '</ul>');
  }

  $('#file-input').addEventListener('change', function (ev) {
    var file = ev.target.files[0];
    if (!file) return;
    importFile(file).catch(function (e) { report('Could not import <b>' + esc(file.name) + '</b>: ' + esc(e.message)); })
      .then(function () { ev.target.value = ''; });
  });

  function download(name, blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  $('#btn-export').addEventListener('click', function () {
    download('greenbook-' + new Date().toISOString().slice(0, 10) + '.csv',
      new Blob([GB.exportCSV(sorted(state.picks))], { type: 'text/csv;charset=utf-8' }));
  });
  $('#btn-clear').addEventListener('click', function () {
    if (!state.picks.length) return;
    if (!confirm('Delete all ' + state.picks.length + ' picks from this browser? Export a CSV first if you want a backup.')) return;
    state.picks = []; save(); renderAll();
    report('All picks deleted from this browser. Next time the app opens with an empty book it loads the bundled history again.');
  });
  $('#btn-reset').addEventListener('click', function () {
    var fresh = GB.bundledCopy(window.GREENBOOK_BUNDLED);
    if (!fresh.length) { report('No bundled data found in this copy of the app.'); return; }
    if (!confirm('This replaces the picks in this browser with the bundled 2022–2026 history. Your later edits in this browser will be lost. Continue?')) return;
    state.picks = fresh; ui.openEvent = null; save(); renderAll();
    report('Restored the bundled history: ' + fresh.length + ' picks.');
  });

  /* ---------- card actions ---------- */
  $('#card-event').addEventListener('change', function () { delete $('#card-title').dataset.touched; $('#card-title').dataset.for = ''; renderCard(); });
  $('#card-title').addEventListener('input', function () { $('#card-title').dataset.touched = '1'; renderCard(); });
  $('#btn-png').addEventListener('click', function () {
    var c = $('#card-canvas'), e = currentCardEvent();
    var name = 'greenbook-card-' + (e ? GB.norm(e.tournament).replace(/[^a-z0-9]+/g, '-') : 'week') + '.png';
    c.toBlob(function (b) { download(name, b); $('#card-status').textContent = 'PNG saved (1600 × 900).'; }, 'image/png');
  });
  $('#btn-copy').addEventListener('click', function () {
    var t = $('#card-caption').value, st = $('#card-status');
    var done = function () { st.textContent = 'Caption copied.'; };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(t).then(done, fallback);
    } else fallback();
    function fallback() {
      var ta = $('#card-caption'); ta.removeAttribute('readonly'); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { st.textContent = 'Select the caption and copy it.'; }
      ta.setAttribute('readonly', '');
    }
  });

  /* ---------- wiring ---------- */
  $$('.tabbar button').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.view); }); });
  $$('.seg button').forEach(function (b) {
    b.addEventListener('click', function () { state.settings.oddsView = b.dataset.odds; save(); renderAll(); });
  });
  $$('.chip').forEach(function (c) {
    c.addEventListener('click', function () {
      ui.filter = c.dataset.filter; ui.limit = 100;
      $$('.chip').forEach(function (x) { x.setAttribute('aria-pressed', String(x === c)); });
      renderPicks();
    });
  });
  $('#pick-search').addEventListener('input', function (e) { ui.search = e.target.value; ui.limit = 100; renderPicks(); });
  $('#btn-more').addEventListener('click', function () { ui.limit += 200; renderPicks(); });
  $('#btn-add').addEventListener('click', function () { openPick(null); });
  $('#pick-list').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]');
    if (b) openPick(state.picks.filter(function (p) { return p.id === b.dataset.id; })[0]);
  });
  $('#event-list').addEventListener('click', function (e) {
    var b = e.target.closest('.ev-head');
    if (!b) return;
    ui.openEvent = ui.openEvent === b.dataset.key ? null : b.dataset.key;
    renderEvents();
  });

  renderAll();
})();
