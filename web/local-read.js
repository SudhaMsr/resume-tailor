'use strict';
// Reads a CV file entirely inside the browser, so autofill works without a server and the file
// never leaves the computer. Handles Word (.docx), old Word (.doc) and plain text.
// PDFs and pictures need extra readers (see readFileText), so for now they need the server.
(function (root) {
  const RT = root.RT;
  const MAX_TEXT = 60000;
  const fail = (msg, extra) => Object.assign(new Error(msg), extra);

  function kindOf(b, name) {
    if (b.length >= 5 && String.fromCharCode(b[0], b[1], b[2], b[3], b[4]) === '%PDF-') return 'pdf';
    if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) return 'docx';
    if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1) return 'doc';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    return /\.txt$/i.test(name || '') ? 'txt' : null;
  }

  // browser inflate, with a size cap so a booby-trapped file cannot eat the tab's memory
  async function inflateRaw(data, max) {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { reader.cancel(); throw fail('That Word file is too large to read.'); }
      parts.push(value);
    }
    const out = new Uint8Array(size); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  const clean = (t) => String(t).replace(/\r/g, '').replace(/ /g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, MAX_TEXT);

  const NEEDS_READER = 'Reading PDFs and pictures needs the server, and this page is not connected to one yet. Your file is kept here. For now, save your CV as a Word file (.docx) and upload that, or paste your CV text.';

  async function readFileText(file) {
    if (file.size > 3 * 1024 * 1024) throw fail('That file is too big (limit 3 MB).');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) throw fail('That file is empty.');
    const kind = kindOf(bytes, file.name);
    if (!kind) throw fail('Please upload a PDF, Word (.doc or .docx) or picture (.jpg or .png) file.');
    if (kind === 'pdf' || kind === 'jpg' || kind === 'png') throw fail(NEEDS_READER, { needsServer: true });
    let text;
    if (kind === 'docx') text = await RT.docx.docxToText(bytes, inflateRaw);
    else if (kind === 'doc') text = RT.doc.docToText(bytes);
    else text = new TextDecoder().decode(bytes);
    text = clean(text);
    if (text.trim().length < 40) throw fail('I could not find any text in that file. Try pasting the text instead.');
    return text;
  }

  RT.local = { readFileText, kindOf };
})(self);
