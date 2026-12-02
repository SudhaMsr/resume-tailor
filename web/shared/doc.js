'use strict';
// Reads the text of an old Word 97-2003 (.doc) file. No third-party packages. Used by the server
// and, unchanged, by the web page (it only needs Uint8Array, DataView and TextDecoder).
// A .doc is an OLE "compound file" holding a WordDocument stream and a table stream with a piece
// table that says where the text sits. We read just enough of that to get the body text back.

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.RT = root.RT || {}).doc = api;
})(typeof self !== 'undefined' ? self : this, function () {
const SECT_END = 0xfffffffe;
const FREE = 0xffffffff;
const MAX_STREAM = 16 * 1024 * 1024;

// little-endian readers over a Uint8Array (a Node Buffer is one too)
function reader(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { u16: (o) => dv.getUint16(o, true), u32: (o) => dv.getUint32(o, true), i32: (o) => dv.getInt32(o, true), u32be: (o) => dv.getUint32(o, false) };
}
const concat = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const text = (b, from, to, enc) => new TextDecoder(enc).decode(b.subarray(from, to));

function bad() { return Object.assign(new Error('That Word file looks damaged. Please save it as .docx or PDF and upload again.'), { status: 400 }); }

// ---- compound file (OLE) reader ----
function readCfb(buf) {
  const r = reader(buf);
  if (buf.length < 512 || r.u32be(0) !== 0xd0cf11e0) throw bad();
  const shift = r.u16(30);
  const miniShift = r.u16(32);
  if (shift !== 9 && shift !== 12) throw bad();
  const secSize = 1 << shift;
  const miniSize = 1 << miniShift;
  const nFat = r.u32(44);
  const dirStart = r.u32(48);
  const miniCutoff = r.u32(56);
  const miniFatStart = r.u32(60);
  const nMiniFat = r.u32(64);
  let difStart = r.u32(68);
  const nDif = r.u32(72);
  const off = (sec) => (sec + 1) * secSize;
  const sector = (sec) => {
    const o = off(sec);
    if (o < 0 || o + secSize > buf.length) throw bad();
    return buf.subarray(o, o + secSize);
  };

  // which sectors hold the FAT
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) { const s = r.u32(76 + i * 4); if (s !== FREE) fatSecs.push(s); }
  for (let d = 0; d < nDif && difStart !== SECT_END && difStart !== FREE; d++) {
    const s = sector(difStart); const sr = reader(s);
    for (let i = 0; i < secSize / 4 - 1 && fatSecs.length < nFat; i++) { const v = sr.u32(i * 4); if (v !== FREE) fatSecs.push(v); }
    difStart = sr.u32(secSize - 4);
  }
  const fat = [];
  for (const s of fatSecs) { const br = reader(sector(s)); for (let i = 0; i < secSize; i += 4) fat.push(br.u32(i)); }

  const chain = (start, table) => {
    const out = []; let s = start; const seen = new Set();
    while (s !== SECT_END && s !== FREE && s < table.length) {
      if (seen.has(s)) throw bad();
      seen.add(s); out.push(s);
      if (out.length * secSize > MAX_STREAM * 2) throw bad();
      s = table[s];
    }
    return out;
  };
  const readBig = (start, size) => {
    const parts = chain(start, fat).map(sector);
    return concat(parts).subarray(0, size);
  };

  // directory entries
  const dirBuf = concat(chain(dirStart, fat).map(sector)); const dr = reader(dirBuf);
  const entries = [];
  for (let p = 0; p + 128 <= dirBuf.length; p += 128) {
    const nameLen = dr.u16(p + 64);
    if (!nameLen || nameLen > 64) { entries.push(null); continue; }
    entries.push({
      name: text(dirBuf, p, p + nameLen - 2, 'utf-16le'),
      type: dirBuf[p + 66],
      start: dr.u32(p + 116),
      size: dr.u32(p + 120),
    });
  }
  const root = entries.find((e) => e && e.type === 5);
  if (!root) throw bad();

  // mini stream (for streams smaller than the cutoff)
  const miniFat = []; let miniStream = new Uint8Array(0);
  if (nMiniFat && miniFatStart !== SECT_END) {
    const mf = concat(chain(miniFatStart, fat).map(sector)); const mr = reader(mf);
    for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mr.u32(i));
    miniStream = readBig(root.start, root.size);
  }
  const readStream = (name) => {
    const e = entries.find((x) => x && x.type === 2 && x.name === name);
    if (!e) return null;
    if (e.size > MAX_STREAM) throw bad();
    if (e.size >= miniCutoff) return readBig(e.start, e.size);
    const parts = chain(e.start, miniFat).map((s) => miniStream.subarray(s * miniSize, (s + 1) * miniSize));
    return concat(parts).subarray(0, e.size);
  };
  return { readStream };
}

// ---- Word text ----
function docToText(buf) {
  const cfb = readCfb(buf);
  const word = cfb.readStream('WordDocument');
  if (!word || word.length < 0x1b0) throw bad();
  const wr = reader(word);
  if (wr.u16(0) !== 0xa5ec) throw bad();
  const flags = wr.u16(0x0a);
  if (flags & 0x0100) throw Object.assign(new Error('That Word file is password protected. Remove the password, or paste the text instead.'), { status: 400 });
  const table = cfb.readStream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw bad();
  const tr = reader(table);

  const ccpText = wr.i32(0x4c);            // characters in the main document body
  const fcClx = wr.u32(0x1a2);
  const lcbClx = wr.u32(0x1a6);
  if (ccpText <= 0 || fcClx + lcbClx > table.length) throw bad();

  // Clx = optional Prc blocks (type 1) then one Pcdt (type 2) holding the piece table
  let p = fcClx; const end = fcClx + lcbClx;
  while (p < end && table[p] === 1) p += 3 + tr.u16(p + 1);
  if (p >= end || table[p] !== 2) throw bad();
  const plcLen = tr.u32(p + 1); p += 5;
  const n = Math.floor((plcLen - 4) / 12);              // n pieces: (n+1) CPs of 4 bytes + n PCDs of 8 bytes
  if (n < 1 || p + plcLen > table.length) throw bad();
  const cps = []; for (let i = 0; i <= n; i++) cps.push(tr.i32(p + i * 4));
  const pcd = p + (n + 1) * 4;

  let out = '';
  const pieces = [];                                   // where each piece sits in file-offset space, for list detection
  for (let i = 0; i < n; i++) {
    const from = cps[i]; const to = Math.min(cps[i + 1], ccpText);
    if (to <= from) continue;
    const fc = tr.u32(pcd + i * 8 + 2);
    const compressed = (fc & 0x40000000) !== 0;
    const len = to - from;
    pieces.push({ cp: from, len, fc: compressed ? fc & 0x3fffffff : fc });
    if (compressed) {
      const o = (fc & 0x3fffffff) >>> 1;
      if (o + len > word.length) throw bad();
      out += text(word, o, o + len, 'windows-1252');
    } else {
      const o = fc;
      if (o + len * 2 > word.length) throw bad();
      out += text(word, o, o + len * 2, 'utf-16le');
    }
  }
  const listCps = listParagraphStarts(word, table, pieces);
  if (listCps.size) {
    let pos = 0;
    out = out.split('\r').map((para) => {
      const start = pos; pos += para.length + 1;
      return [...listCps].some((c) => c >= start && c < start + Math.max(para.length, 1)) && para.trim() ? `• ${para}` : para;
    }).join('\r');
  }
  return out
    .replace(/\r\n?/g, '\n')
    .replace(/\u0007/g, '\t')               // end of table cell
    .replace(/\u000b/g, '\n')               // soft line break
    .replace(/[\u0001\u0008\u0013-\u0015\u001e\u001f]/g, '') // field and picture markers
    .replace(/\u2022|\uf0b7|\uf0a7/g, '•');
}

// Bullets and numbering are not in the text. They sit in each paragraph's properties (PAPX), as a
// list id (sprmPIlfo). Returns the character positions where list paragraphs start. Best effort:
// if anything looks off we return what we have and the text is still usable.
function listParagraphStarts(word, table, pieces) {
  const found = new Set();
  try {
    const wr = reader(word); const tr = reader(table);
    const fc = wr.u32(0x102); const lcb = wr.u32(0x106);
    if (!lcb || fc + lcb > table.length) return found;
    const n = (lcb - 4) / 8;
    const cpAt = (f) => { for (const pc of pieces) { if (f >= pc.fc && f < pc.fc + pc.len * 2) return pc.cp + Math.floor((f - pc.fc) / 2); } return -1; };
    for (let i = 0; i < n; i++) {
      const page = tr.u32(fc + (n + 1) * 4 + i * 4) & 0x3fffff;
      const base = page * 512;
      if (base + 512 > word.length) continue;
      const crun = word[base + 511];
      for (let r = 0; r < crun; r++) {
        const bOffset = word[base + (crun + 1) * 4 + r * 13] * 2;
        if (!bOffset || bOffset >= 511) continue;
        let cb = word[base + bOffset]; let q = base + bOffset + 1; let size;
        if (cb === 0) { cb = word[q]; q += 1; size = cb * 2; } else size = cb * 2 - 1;
        const end = Math.min(q + size, base + 511);
        let ilfo = 0;
        for (let o = q + 2; o + 2 <= end;) {                   // skip the 2-byte style id, then read sprms
          const sprm = wr.u16(o); o += 2;
          const spra = sprm >> 13;
          const len = spra < 2 ? 1 : spra === 3 ? 4 : spra === 7 ? 3 : spra === 6 ? 1 + word[o] : 2;
          if (sprm === 0x460b) ilfo = wr.u16(o);
          o += len;
        }
        if (ilfo > 0 && ilfo < 0xf000) {
          const first = cpAt(wr.u32(base + r * 4));
          if (first >= 0) found.add(first);
        }
      }
    }
  } catch (e) { /* keep whatever we found */ }
  return found;
}

return { docToText };
});
