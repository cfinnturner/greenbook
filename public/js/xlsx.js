/* Tiny .xlsx reader, no libraries. An .xlsx file is a zip of XML files; we unzip with the
   browser's built-in DecompressionStream('deflate-raw') and read cell values with simple
   regexes. Good enough for plain sheets of text and numbers (no formulas evaluated: we use
   the cached values Excel saves). Returns a Promise of [{ name, rows: [[cell, ...], ...] }]. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GBXlsx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function listZip(bytes) {
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a valid .xlsx (zip) file.');
    var count = u16(bytes, eocd + 10), off = u32(bytes, eocd + 16), entries = {};
    var dec = new TextDecoder();
    for (var n = 0; n < count; n++) {
      if (u32(bytes, off) !== 0x02014b50) throw new Error('Broken zip directory.');
      var method = u16(bytes, off + 10), csize = u32(bytes, off + 20);
      var nlen = u16(bytes, off + 28), xlen = u16(bytes, off + 30), clen = u16(bytes, off + 32);
      var local = u32(bytes, off + 42);
      var name = dec.decode(bytes.subarray(off + 46, off + 46 + nlen));
      entries[name] = { method: method, csize: csize, local: local };
      off += 46 + nlen + xlen + clen;
    }
    return entries;
  }

  async function readEntry(bytes, e) {
    var lnlen = u16(bytes, e.local + 26), lxlen = u16(bytes, e.local + 28);
    var start = e.local + 30 + lnlen + lxlen;
    var data = bytes.subarray(start, start + e.csize);
    if (e.method === 0) return new TextDecoder().decode(data);
    if (e.method !== 8) throw new Error('Unsupported zip compression.');
    var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  }

  function decodeXml(s) {
    return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, function (m, g) {
      var map = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
      if (map[g.toLowerCase()]) return map[g.toLowerCase()];
      return String.fromCodePoint(g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
    });
  }

  function textOf(xml) {
    var out = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t\s*\/>/g, m;
    xml = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
    while ((m = re.exec(xml))) out += m[1] ? decodeXml(m[1]) : '';
    return out;
  }

  function attr(tag, name) {
    var m = tag.match(new RegExp('\\s' + name + '="([^"]*)"'));
    return m ? decodeXml(m[1]) : null;
  }

  function colIndex(ref) {
    var letters = ref.match(/^[A-Z]+/)[0], n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }

  function parseSheet(xml, shared) {
    var rows = [], rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g, rm;
    while ((rm = rowRe.exec(xml))) {
      var rIdx = parseInt(attr(rm[1], 'r'), 10) - 1;
      if (isNaN(rIdx)) rIdx = rows.length;
      var row = [], cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
      while ((cm = cellRe.exec(rm[2]))) {
        var ref = attr(cm[1], 'r'), t = attr(cm[1], 't'), body = cm[2] || '';
        var vm = body.match(/<v>([\s\S]*?)<\/v>/), v = vm ? decodeXml(vm[1]) : '';
        var val;
        if (t === 's') val = shared[parseInt(v, 10)] || '';
        else if (t === 'inlineStr') val = textOf(body);
        else if (t === 'str' || t === 'e') val = v;
        else if (t === 'b') val = v === '1';
        else val = v === '' ? '' : parseFloat(v);
        var c = ref ? colIndex(ref) : row.length;
        while (row.length < c) row.push('');
        row[c] = val;
      }
      while (rows.length < rIdx) rows.push([]);
      rows[rIdx] = row;
    }
    return rows;
  }

  async function readXlsx(buffer) {
    var bytes = new Uint8Array(buffer);
    var entries = listZip(bytes);
    var get = async function (n) { return entries[n] ? await readEntry(bytes, entries[n]) : null; };
    var sharedXml = await get('xl/sharedStrings.xml'), shared = [];
    if (sharedXml) {
      var siRe = /<si>([\s\S]*?)<\/si>/g, m;
      while ((m = siRe.exec(sharedXml))) shared.push(textOf(m[1]));
    }
    var wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
    if (!wb || !rels) throw new Error('This .xlsx has no workbook inside.');
    var relMap = {}, relRe = /<Relationship\b([^>]*)\/?>/g, r;
    while ((r = relRe.exec(rels))) relMap[attr(r[1], 'Id')] = attr(r[1], 'Target');
    var sheets = [], shRe = /<sheet\b([^>]*)\/?>/g, s;
    while ((s = shRe.exec(wb))) {
      var target = relMap[attr(s[1], 'r:id')] || '';
      var path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      var xml = await get(path);
      if (xml) sheets.push({ name: attr(s[1], 'name'), rows: parseSheet(xml, shared) });
    }
    return sheets;
  }

  return { readXlsx: readXlsx, parseSheet: parseSheet, listZip: listZip };
});
