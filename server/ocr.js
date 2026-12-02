'use strict';
// Reads text out of pictures (a photo or screenshot of a CV, or a scanned PDF) with the
// tesseract program. Nothing leaves the server: no external service is called.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const MAX_PDF_PAGES = 3;

function fail(msg, status = 400) { return Object.assign(new Error(msg), { status }); }

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 60000, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

let available;
async function hasTesseract() {
  if (available === undefined) available = await run('tesseract', ['--version']).then(() => true, () => false);
  return available;
}

const NOT_INSTALLED = 'Reading pictures is not set up on this server yet. Please upload a PDF or Word file, or paste the text instead.';

async function inTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvocr-'));
  try { return await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

async function ocrFile(file) {
  // --psm 4: one column of text of varying sizes, which suits a CV
  return run('tesseract', [file, 'stdout', '--psm', '4']);
}

async function imageToText(buf, ext) {
  if (!(await hasTesseract())) throw fail(NOT_INSTALLED, 501);
  return inTempDir(async (dir) => {
    const file = path.join(dir, `in.${ext}`);
    await fs.writeFile(file, buf);
    try { return await ocrFile(file); } catch (e) { throw fail('Could not read the text in that picture. Try a sharper, straight-on photo, or paste the text instead.'); }
  });
}

// Scanned PDF: turn the first pages into pictures, then read those.
async function scannedPdfToText(buf) {
  if (!(await hasTesseract())) throw fail(NOT_INSTALLED, 501);
  return inTempDir(async (dir) => {
    const pdf = path.join(dir, 'in.pdf');
    await fs.writeFile(pdf, buf);
    try {
      await run('pdftoppm', ['-r', '200', '-l', String(MAX_PDF_PAGES), '-png', pdf, path.join(dir, 'page')]);
      const pages = (await fs.readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f)).sort();
      if (!pages.length) throw new Error('no pages');
      const out = [];
      for (const p of pages) out.push(await ocrFile(path.join(dir, p)));
      return out.join('\n');
    } catch (e) { throw fail('Could not read that scanned PDF. Export a normal PDF, or paste the text instead.'); }
  });
}

module.exports = { imageToText, scannedPdfToText, hasTesseract };
