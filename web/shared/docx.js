'use strict';
// Reads the text of a Word .docx file (a zip holding word/document.xml). Used by the server and
// by the web page. The caller passes in `inflateRaw(bytes)` (Node: zlib, browser: DecompressionStream).
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.RT = root.RT || {}).docx = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_XML = 8 * 1024 * 1024;
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

  // Minimal zip reader: find one entry by name via the central directory.
  async function zipEntry(buf, wanted, inflateRaw) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const eocdMin = Math.max(0, buf.length - 65557);
    let e = -1;
    for (let i = buf.length - 22; i >= eocdMin; i--) { if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
    if (e < 0) throw bad('That Word file looks damaged.');
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    for (let n = 0; n < count; n++) {
      if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
      if (name === wanted) {
        if (local + 30 > buf.length) break;
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const data = buf.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data, MAX_XML);
        break;
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    throw bad('That does not look like a Word (.docx) CV.');
  }

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unxml = (s) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, g) => {
    if (g[0] === '#') { const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10); return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : ''; }
    return ENT[g] != null ? ENT[g] : m;
  });

  function docxXmlToText(xml) {
    const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
    const lines = [];
    for (const p of paras) {
      const isList = /<w:numPr>/.test(p) || /<w:pStyle w:val="List(?:Bullet|Number)\d*"/.test(p);   // direct list, or a List Bullet / List Number style
      let t = '';
      for (const m of p.matchAll(/<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) {
        if (m[1] !== undefined) t += unxml(m[1]);
        else t += m[0].startsWith('<w:tab') ? '\t' : '\n';
      }
      for (const [i, line] of t.split('\n').entries()) lines.push((isList && i === 0 ? '• ' : '') + line);
    }
    return lines.join('\n');
  }

  async function docxToText(buf, inflateRaw) {
    const xml = new TextDecoder().decode(await zipEntry(buf, 'word/document.xml', inflateRaw));
    return docxXmlToText(xml);
  }

  return { docxToText, docxXmlToText, zipEntry };
});
