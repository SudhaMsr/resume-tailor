'use strict';
// Reads the text of an old Word 97-2003 (.doc) file. No third-party packages.
// A .doc is an OLE "compound file" holding a WordDocument stream and a table stream with a piece
// table that says where the text sits. We read just enough of that to get the body text back.

const SECT_END = 0xfffffffe;
const FREE = 0xffffffff;
const MAX_STREAM = 16 * 1024 * 1024;

function bad() { return Object.assign(new Error('That Word file looks damaged. Please save it as .docx or PDF and upload again.'), { status: 400 }); }

// ---- compound file (OLE) reader ----
function readCfb(buf) {
  if (buf.length < 512 || buf.readUInt32BE(0) !== 0xd0cf11e0) throw bad();
  const shift = buf.readUInt16LE(30);
  const miniShift = buf.readUInt16LE(32);
  if (shift !== 9 && shift !== 12) throw bad();
  const secSize = 1 << shift;
  const miniSize = 1 << miniShift;
  const nFat = buf.readUInt32LE(44);
  const dirStart = buf.readUInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const miniFatStart = buf.readUInt32LE(60);
  const nMiniFat = buf.readUInt32LE(64);
  let difStart = buf.readUInt32LE(68);
  const nDif = buf.readUInt32LE(72);
  const off = (sec) => (sec + 1) * secSize;
  const sector = (sec) => {
    const o = off(sec);
    if (o < 0 || o + secSize > buf.length) throw bad();
    return buf.subarray(o, o + secSize);
  };

  // which sectors hold the FAT
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) { const s = buf.readUInt32LE(76 + i * 4); if (s !== FREE) fatSecs.push(s); }
  for (let d = 0; d < nDif && difStart !== SECT_END && difStart !== FREE; d++) {
    const s = sector(difStart);
    for (let i = 0; i < secSize / 4 - 1 && fatSecs.length < nFat; i++) { const v = s.readUInt32LE(i * 4); if (v !== FREE) fatSecs.push(v); }
    difStart = s.readUInt32LE(secSize - 4);
  }
  const fat = [];
  for (const s of fatSecs) { const b = sector(s); for (let i = 0; i < secSize; i += 4) fat.push(b.readUInt32LE(i)); }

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
    return Buffer.concat(parts).subarray(0, size);
  };

  // directory entries
  const dirBuf = Buffer.concat(chain(dirStart, fat).map(sector));
  const entries = [];
  for (let p = 0; p + 128 <= dirBuf.length; p += 128) {
    const nameLen = dirBuf.readUInt16LE(p + 64);
    if (!nameLen || nameLen > 64) { entries.push(null); continue; }
    entries.push({
      name: dirBuf.toString('utf16le', p, p + nameLen - 2),
      type: dirBuf[p + 66],
      start: dirBuf.readUInt32LE(p + 116),
      size: dirBuf.readUInt32LE(p + 120),
    });
  }
  const root = entries.find((e) => e && e.type === 5);
  if (!root) throw bad();

  // mini stream (for streams smaller than the cutoff)
  let miniFat = []; let miniStream = Buffer.alloc(0);
  if (nMiniFat && miniFatStart !== SECT_END) {
    const mf = Buffer.concat(chain(miniFatStart, fat).map(sector));
    for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
    miniStream = readBig(root.start, root.size);
  }
  const readStream = (name) => {
    const e = entries.find((x) => x && x.type === 2 && x.name === name);
    if (!e) return null;
    if (e.size > MAX_STREAM) throw bad();
    if (e.size >= miniCutoff) return readBig(e.start, e.size);
    const parts = chain(e.start, miniFat).map((s) => miniStream.subarray(s * miniSize, (s + 1) * miniSize));
    return Buffer.concat(parts).subarray(0, e.size);
  };
  return { readStream };
}

// ---- Word text ----
function docToText(buf) {
  const cfb = readCfb(buf);
  const word = cfb.readStream('WordDocument');
  if (!word || word.length < 0x1b0 || word.readUInt16LE(0) !== 0xa5ec) throw bad();
  const flags = word.readUInt16LE(0x0a);
  if (flags & 0x0100) throw Object.assign(new Error('That Word file is password protected. Remove the password, or paste the text instead.'), { status: 400 });
  const table = cfb.readStream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw bad();

  const ccpText = word.readInt32LE(0x4c);            // characters in the main document body
  const fcClx = word.readUInt32LE(0x1a2);
  const lcbClx = word.readUInt32LE(0x1a6);
  if (ccpText <= 0 || fcClx + lcbClx > table.length) throw bad();

  // Clx = optional Prc blocks (type 1) then one Pcdt (type 2) holding the piece table
  let p = fcClx; const end = fcClx + lcbClx;
  while (p < end && table[p] === 1) p += 3 + table.readUInt16LE(p + 1);
  if (p >= end || table[p] !== 2) throw bad();
  const plcLen = table.readUInt32LE(p + 1); p += 5;
  const n = Math.floor((plcLen - 4) / 12);              // n pieces: (n+1) CPs of 4 bytes + n PCDs of 8 bytes
  if (n < 1 || p + plcLen > table.length) throw bad();
  const cps = []; for (let i = 0; i <= n; i++) cps.push(table.readInt32LE(p + i * 4));
  const pcd = p + (n + 1) * 4;

  let out = '';
  const pieces = [];                                   // where each piece sits in file-offset space, for list detection
  for (let i = 0; i < n; i++) {
    const from = cps[i]; const to = Math.min(cps[i + 1], ccpText);
    if (to <= from) continue;
    const fc = table.readUInt32LE(pcd + i * 8 + 2);
    const compressed = (fc & 0x40000000) !== 0;
    const len = to - from;
    pieces.push({ cp: from, len, fc: compressed ? fc & 0x3fffffff : fc });
    if (compressed) {
      const o = (fc & 0x3fffffff) >>> 1;
      if (o + len > word.length) throw bad();
      out += word.toString('latin1', o, o + len).replace(/[\u0080-\u009f]/g, (c) => WIN1252[c.charCodeAt(0)] || c);
    } else {
      const o = fc;
      if (o + len * 2 > word.length) throw bad();
      out += word.toString('utf16le', o, o + len * 2);
    }
  }
  const listCps = listParagraphStarts(word, table, pieces, flags);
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
function listParagraphStarts(word, table, pieces, flags) {
  const found = new Set();
  try {
    const fc = word.readUInt32LE(0x102); const lcb = word.readUInt32LE(0x106);
    if (!lcb || fc + lcb > table.length) return found;
    const n = (lcb - 4) / 8;
    const cpAt = (f) => { for (const pc of pieces) { if (f >= pc.fc && f < pc.fc + pc.len * 2) return pc.cp + Math.floor((f - pc.fc) / 2); } return -1; };
    for (let i = 0; i < n; i++) {
      const page = table.readUInt32LE(fc + (n + 1) * 4 + i * 4) & 0x3fffff;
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
          const sprm = word.readUInt16LE(o); o += 2;
          const spra = sprm >> 13;
          const len = spra < 2 ? 1 : spra === 3 ? 4 : spra === 7 ? 3 : spra === 6 ? 1 + word[o] : 2;
          if (sprm === 0x460b) ilfo = word.readUInt16LE(o);
          o += len;
        }
        if (ilfo > 0 && ilfo < 0xf000) {
          const first = cpAt(word.readUInt32LE(base + r * 4));
          if (first >= 0) found.add(first);
        }
      }
    }
  } catch (e) { /* keep whatever we found */ }
  return found;
}

// bytes 0x80-0x9f in Windows-1252 (latin1 leaves them as control characters)
const WIN1252 = { '\u0080': '€', '\u0082': '‚', '\u0083': 'ƒ', '\u0084': '„', '\u0085': '…', '\u0086': '†', '\u0087': '‡', '\u0088': 'ˆ', '\u0089': '‰', '\u008a': 'Š', '\u008b': '‹', '\u008c': 'Œ', '\u008e': 'Ž', '\u0091': '‘', '\u0092': '’', '\u0093': '“', '\u0094': '”', '\u0095': '•', '\u0096': '–', '\u0097': '—', '\u0098': '˜', '\u0099': '™', '\u009a': 'š', '\u009b': '›', '\u009c': 'œ', '\u009e': 'ž', '\u009f': 'Ÿ' };

module.exports = { docToText };
