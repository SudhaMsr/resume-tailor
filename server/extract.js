'use strict';
// Turns an uploaded CV file into plain text. No third-party packages:
// PDF goes through poppler's pdftotext (scanned PDFs fall back to OCR); DOCX is a zip that we read
// with node:zlib; old .doc is read by ./doc.js; JPG/PNG pictures go through tesseract OCR (./ocr.js).
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFile } = require('node:child_process');
const docx = require('../web/shared/docx');
const { docToText } = require('./doc');
const { imageToText, scannedPdfToText } = require('./ocr');

const MAX_FILE = 3 * 1024 * 1024;
const MAX_TEXT = 60000;

function fail(msg) { return Object.assign(new Error(msg), { status: 400 }); }

function kindOf(buf, filename) {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 3 && buf[3] === 4) return 'docx';
  if (buf.length >= 8 && buf.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1') return 'doc';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  return /\.txt$/i.test(filename || '') ? 'txt' : null;
}

function pdfToText(buf, layout = true) {
  return new Promise(async (resolve, reject) => {
    let dir;
    try {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvimp-'));
      const file = path.join(dir, 'in.pdf');
      await fs.writeFile(file, buf);
      execFile('pdftotext', [...(layout ? ['-layout'] : []), '-enc', 'UTF-8', '-nopgbrk', file, '-'], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, async (err, stdout) => {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
        if (err) return reject(fail('Could not read that PDF. If it is password protected or a scan, export a normal PDF or paste the text instead.'));
        resolve(String(stdout));
      });
    } catch (e) {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      reject(e);
    }
  });
}

const inflateRaw = (data, max) => zlib.inflateRawSync(data, { maxOutputLength: max });
const docxToText = (buf) => docx.docxToText(buf, inflateRaw);   // shared with the web page: web/shared/docx.js

const clean = (text) => String(text).replace(/\r/g, '').replace(/\u00a0/g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, MAX_TEXT);
const NO_TEXT = 'I could not find any text in that file. If the picture is blurry or the file is empty, paste the text instead.';

async function extractText(buf, filename, opts = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw fail('That file is empty.');
  if (buf.length > MAX_FILE) throw Object.assign(new Error('That file is too big (limit 3 MB).'), { status: 413 });
  const kind = kindOf(buf, filename);
  if (!kind) throw fail('Please upload a PDF, Word (.doc or .docx) or picture (.jpg or .png) file.');

  let text;
  if (kind === 'pdf') {
    text = clean(await pdfToText(buf, opts.layout !== false));
    // a scanned PDF has no text layer: read the pages as pictures instead
    if (text.trim().length < 40) text = clean(await scannedPdfToText(buf));
  } else if (kind === 'docx') text = clean(await docxToText(buf));
  else if (kind === 'doc') text = clean(docToText(buf));
  else if (kind === 'jpg' || kind === 'png') text = clean(await imageToText(buf, kind));
  else text = clean(buf.toString('utf8'));

  if (text.trim().length < 40) throw fail(NO_TEXT);
  return text;
}

module.exports = { extractText, docxToText, kindOf };
