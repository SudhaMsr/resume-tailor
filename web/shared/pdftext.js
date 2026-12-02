'use strict';
// Turns the text pieces that pdf.js returns for one PDF page into lines of text, the way
// `pdftotext -layout` does: pieces on the same baseline become one line, wide gaps stay wide, and
// a big vertical gap becomes a blank line. Pure function, so it is tested in Node.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else (root.RT = root.RT || {}).pdftext = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // items: [{ str, transform: [a, b, c, d, x, y], width, height }]
  function itemsToText(items) {
    const rows = [];
    for (const it of items) {
      if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;
      const x = it.transform[4]; const y = it.transform[5];
      const h = Math.abs(it.height || it.transform[3]) || 10;
      let row = rows.find((r) => Math.abs(r.y - y) <= h * 0.4);
      if (!row) { row = { y, h, items: [] }; rows.push(row); }
      row.h = Math.max(row.h, h);
      row.items.push({ x, w: it.width || 0, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);                         // PDF y grows upwards: top of page first
    const lines = []; let prevY = null;
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      let line = ''; let end = null;
      for (const i of r.items) {
        if (end !== null) {
          const gap = i.x - end;
          if (gap > r.h * 3) line += '    ';
          else if (gap > r.h * 0.15 && !/\s$/.test(line) && !/^\s/.test(i.s)) line += ' ';
        }
        line += i.s; end = i.x + i.w;
      }
      if (prevY !== null && prevY - r.y > r.h * 1.9) lines.push('');
      lines.push(line.replace(/\s+$/, ''));
      prevY = r.y;
    }
    return lines.join('\n');
  }
  return { itemsToText };
});
