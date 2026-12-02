'use strict';
// Reads a CV file entirely inside the browser, so autofill works without a server and the file
// never leaves the computer. Word (.docx), old Word (.doc) and text use our own code. PDFs use pdf.js
// and pictures / scanned PDFs use tesseract.js; both are downloaded on demand (see config.js).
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

  const READER_FAIL = 'Could not load the PDF and picture reader. Check your internet connection and try again, or paste your CV text.';

  // ---- on-demand libraries ----
  let pdfjsP; let tessP;
  function loadPdfjs() {
    if (!pdfjsP) {
      pdfjsP = import(`${root.PDFJS_BASE}/pdf.min.mjs`).then((m) => { m.GlobalWorkerOptions.workerSrc = `${root.PDFJS_BASE}/pdf.worker.min.mjs`; return m; })
        .catch(() => { pdfjsP = null; throw fail(READER_FAIL); });
    }
    return pdfjsP;
  }
  function loadTesseract() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!tessP) {
      tessP = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = root.TESSERACT_URL; s.async = true;
        s.onload = () => (root.Tesseract ? resolve(root.Tesseract) : reject(new Error('missing')));
        s.onerror = () => reject(new Error('load'));
        document.head.append(s);
      }).catch(() => { tessP = null; throw fail(READER_FAIL); });
    }
    return tessP;
  }
  async function ocrWorker() {
    const T = await loadTesseract();
    const w = await T.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '4' });   // one column of text, like a CV
    return w;
  }

  async function imageText(blob, onStatus) {
    onStatus('Loading the picture reader (first time only, about 10 MB)…');
    const w = await ocrWorker();
    try { onStatus('Reading the text in your picture…'); return (await w.recognize(blob)).data.text; }
    catch (e) { throw fail('Could not read the text in that picture. Try a sharper, straight-on photo, or paste the text instead.'); }
    finally { await w.terminate().catch(() => {}); }
  }

  async function pdfText(bytes, onStatus) {
    onStatus('Loading the PDF reader (first time only)…');
    const pdfjs = await loadPdfjs();
    let doc;
    try { doc = await pdfjs.getDocument({ data: bytes.slice() }).promise; } catch (e) {
      throw fail(e && e.name === 'PasswordException' ? 'That PDF is password protected. Remove the password, or paste the text instead.' : 'Could not read that PDF. Export a normal PDF, or paste the text instead.');
    }
    onStatus('Reading your PDF…');
    const pages = [];
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) pages.push(RT.pdftext.itemsToText((await (await doc.getPage(p)).getTextContent()).items));
    const text = pages.join('\n');
    if (clean(text).trim().length >= 40) return text;
    // no text layer: it is a scan, so read the first pages as pictures
    onStatus('This PDF is a scan. Loading the picture reader (first time only, about 10 MB)…');
    const w = await ocrWorker();
    try {
      const out = [];
      for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
        const page = await doc.getPage(p); const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        onStatus(`Reading page ${p} of your scan…`);
        out.push((await w.recognize(canvas)).data.text);
      }
      return out.join('\n');
    } catch (e) { throw fail('Could not read that scanned PDF. Export a normal PDF, or paste the text instead.'); }
    finally { await w.terminate().catch(() => {}); }
  }

  async function readFileText(file, opts = {}) {
    const onStatus = opts.onStatus || (() => {});
    if (file.size > 3 * 1024 * 1024) throw fail('That file is too big (limit 3 MB).');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) throw fail('That file is empty.');
    const kind = kindOf(bytes, file.name);
    if (!kind) throw fail('Please upload a PDF, Word (.doc or .docx) or picture (.jpg or .png) file.');
    let text;
    if (kind === 'pdf') text = await pdfText(bytes, onStatus);
    else if (kind === 'jpg' || kind === 'png') text = await imageText(file, onStatus);
    else if (kind === 'docx') text = await RT.docx.docxToText(bytes, inflateRaw);
    else if (kind === 'doc') text = RT.doc.docToText(bytes);
    else text = new TextDecoder().decode(bytes);
    text = clean(text);
    if (text.trim().length < 40) throw fail('I could not find any text in that file. If the picture is blurry, paste the text instead.');
    return text;
  }

  RT.local = { readFileText, kindOf };
})(self);
