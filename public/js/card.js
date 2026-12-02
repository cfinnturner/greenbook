/* Draws the weekly betting card on a 1600x900 canvas (one fixed size, good for an X post).
   It only draws; there is no posting or sharing code anywhere in GreenBook. */
(function (root) {
  'use strict';
  var W = 1600, H = 900;
  var C = { paper: '#F3F1EC', stone: '#DAD6CD', ink: '#1F1E1C', sage: '#6E8A6A', slate: '#686F76', rule: 'rgba(31,30,28,0.16)' };
  // Same palette as the initials tiles in the app (.ini.h0 ... .h5). Headshots are NOT drawn:
  // initials keep the canvas untainted so toBlob() always works.
  var HUES = ['#2F4A3A', '#6E8A6A', '#8A6E4B', '#4B6A8A', '#7A4B6A', '#5E5A52'];
  var SERIF = '"Instrument Serif", Georgia, serif', SANS = 'Inter, "Segoe UI", system-ui, sans-serif';

  function fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    while (text.length > 1 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
    return text + '…';
  }

  async function loadFonts() {
    if (!document.fonts || !document.fonts.load) return;
    try {
      await Promise.all([
        document.fonts.load('96px "Instrument Serif"'),
        document.fonts.load('600 36px Inter'), document.fonts.load('400 28px Inter'), document.fonts.load('700 20px Inter')
      ]);
    } catch (e) { /* fall back to system fonts */ }
  }

  // opts: { title, subtitle, picks: [{pick, market, oddsText, unitsText, initials?, hue?}] }
  async function drawCard(canvas, opts) {
    await loadFonts();
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, H);

    // sage turf band on the left edge, like the spine of a yardage book
    ctx.fillStyle = '#2F4A3A'; ctx.fillRect(0, 0, 18, H);

    var L = 96, R = W - 96;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = C.slate; ctx.font = '600 20px ' + SANS;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.fillText('GREENBOOK  ·  BETTING CARD', L, 104);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.fillStyle = C.ink; ctx.font = '400 104px ' + SERIF;
    ctx.fillText(fit(ctx, opts.title || 'This week', R - L), L, 212);
    if (opts.subtitle) {
      ctx.fillStyle = C.slate; ctx.font = '400 28px ' + SANS;
      ctx.fillText(fit(ctx, opts.subtitle, R - L), L, 260);
    }

    // column layout
    var cols = { pick: L, market: L + 640, odds: R - 230, units: R };
    var top = 350, bottom = H - 140;
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(L, top - 30); ctx.lineTo(R, top - 30); ctx.stroke();
    ctx.fillStyle = C.slate; ctx.font = '600 18px ' + SANS;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
    ctx.textAlign = 'left'; ctx.fillText('PLAYER', cols.pick, top - 44); ctx.fillText('MARKET', cols.market, top - 44);
    ctx.textAlign = 'right'; ctx.fillText('ODDS', cols.odds, top - 44); ctx.fillText('UNITS', cols.units, top - 44);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    var picks = opts.picks || [];
    var maxRows = 10, shown = picks.length > maxRows ? maxRows - 1 : picks.length;
    var rowH = Math.min(68, (bottom - top) / Math.max(1, shown + (picks.length > shown ? 1 : 0)));
    var big = Math.max(22, Math.min(36, rowH * 0.53));
    for (var i = 0; i < shown; i++) {
      var p = picks[i], y = top + rowH * i + rowH * 0.62;
      var nameX = cols.pick;
      if (p.initials) {
        var r = Math.min(24, rowH * 0.36), cx = cols.pick + r, cy = top + rowH * i + rowH * 0.5;
        ctx.fillStyle = HUES[(p.hue || 0) % HUES.length];
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#F3F1EC'; ctx.font = '700 ' + Math.round(r * 0.8) + 'px ' + SANS;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.initials, cx, cy + 1);
        ctx.textBaseline = 'alphabetic';
        nameX = cols.pick + r * 2 + 18;
      }
      ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = '600 ' + big + 'px ' + SANS;
      ctx.fillText(fit(ctx, p.pick, cols.market - nameX - 30), nameX, y);
      ctx.font = '400 ' + (big * 0.82) + 'px ' + SANS; ctx.fillStyle = C.slate;
      ctx.fillText(fit(ctx, p.market, cols.odds - cols.market - 200), cols.market, y);
      ctx.textAlign = 'right'; ctx.fillStyle = C.ink; ctx.font = '600 ' + big + 'px ' + SANS;
      ctx.fillText(p.oddsText, cols.odds, y);
      ctx.fillStyle = C.sage; ctx.fillText(p.unitsText, cols.units, y);
      ctx.strokeStyle = C.rule; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, top + rowH * (i + 1)); ctx.lineTo(R, top + rowH * (i + 1)); ctx.stroke();
    }
    if (picks.length > shown) {
      ctx.textAlign = 'left'; ctx.fillStyle = C.slate; ctx.font = 'italic 400 ' + big + 'px ' + SERIF;
      ctx.fillText('+ ' + (picks.length - shown) + ' more in the book', cols.pick, top + rowH * shown + rowH * 0.62);
    }
    if (!picks.length) {
      ctx.textAlign = 'left'; ctx.fillStyle = C.slate; ctx.font = 'italic 400 40px ' + SERIF;
      ctx.fillText('No picks for this event yet.', cols.pick, top + 60);
    }

    // foot
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(L, H - 104); ctx.lineTo(R, H - 104); ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = '600 26px ' + SANS;
    ctx.fillText('19+. Gamble responsibly.', L, H - 58);
    ctx.textAlign = 'right'; ctx.fillStyle = C.slate; ctx.font = '400 22px ' + SANS;
    ctx.fillText(opts.footRight || 'Picks only. Not betting advice.', R, H - 58);
    ctx.textAlign = 'left';
    return canvas;
  }

  root.GBCard = { drawCard: drawCard, WIDTH: W, HEIGHT: H };
})(typeof self !== 'undefined' ? self : this);
