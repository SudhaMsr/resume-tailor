'use strict';
(function () {
  const API = (window.API_BASE || '').replace(/\/$/, '');
  const $ = (id) => document.getElementById(id);
  const PROFILE_KEY = 'rt.profile.v1';
  const SAVED_KEY = 'rt.saved.v1';

  const EMPTY = () => ({
    basics: { name: '', title: '', phone: '', email: '', linkedin: '', github: '', location: '', extra: '' },
    summary: '', skills: [], experience: [], projects: [], certifications: [], education: [], competitions: [], activities: [],
  });

  const SAMPLE = () => ({
    basics: { name: 'Jane Example', title: 'Data Analyst', phone: '+44 7000 000000', email: 'jane.example@example.com', linkedin: 'janeexample', github: 'janeexample', location: 'Bristol, UK', extra: '' },
    summary: 'Data analyst with a Master\'s degree in Data Science and hands-on experience in Python, SQL and dashboarding.',
    skills: [{ label: 'Programming Languages', items: 'Python, SQL, R' }, { label: 'Tools & Technologies', items: 'Tableau, Excel, Power BI, scikit-learn' }],
    experience: [{ role: 'Data Analyst Intern', company: 'Northwind Analytics', location: 'Remote', dates: 'Jun 2025 -- Sep 2025', type: 'Internship', bullets: ['Built a **Tableau** dashboard that three teams used every week.', 'Cleaned 50,000+ customer records with Python and SQL.', 'Wrote SQL queries to support A/B test analysis.'] }],
    projects: [{ name: 'Customer Churn Predictor', tech: 'Python, scikit-learn, Flask', dates: '2025', bullets: ['Built an end-to-end churn model with cross-validation.'] }],
    certifications: [{ name: 'Google Data Analytics', issuer: 'Coursera' }],
    education: [{ school: 'University of Examplehampton', degree: 'Master of Science in Data Science', location: 'Bristol, UK', dates: 'Sep 2023 --- Jan 2025', details: ['**Relevant Coursework:** Statistics, Machine Learning'] }],
    competitions: [{ name: 'University Datathon', issuer: 'University of Examplehampton' }],
    activities: [{ name: 'Chess Club Treasurer', issuer: 'University of Examplehampton' }],
  });

  // ---------- storage (browser only) ----------
  const load = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ } };

  // ---------- tiny DOM helpers ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  }

  // ---------- CV form (used for both the saved CV and the tailored CV) ----------
  function field(label, obj, key, opts = {}) {
    const input = opts.area
      ? el('textarea', { rows: opts.rows || 3, maxlength: opts.max || 1500 })
      : el('input', { type: 'text', maxlength: opts.max || 300, placeholder: opts.placeholder || '' });
    input.value = opts.lines ? (obj[key] || []).join('\n') : (obj[key] || '');
    input.addEventListener('input', () => {
      obj[key] = opts.lines ? input.value.split('\n').map((x) => x.trim()).filter(Boolean) : input.value;
      opts.onChange();
    });
    return el('label', {}, label, input);
  }

  function listSection(title, arr, makeEntry, renderEntry, rerender, onChange, hint) {
    const box = el('details', { class: 'group', open: arr.length > 0 || null }, el('summary', {}, `${title} (${arr.length})`));
    if (hint) box.append(el('p', { class: 'hint' }, hint));
    arr.forEach((entry, i) => {
      const e = el('div', { class: 'entry' }, renderEntry(entry), el('button', { type: 'button', class: 'small danger', onclick: () => { arr.splice(i, 1); onChange(); rerender(); } }, 'Remove'));
      box.append(e);
    });
    box.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'small ghost', onclick: () => { arr.push(makeEntry()); onChange(); rerender(true, title); } }, `Add to ${title.toLowerCase()}`)));
    return box;
  }

  function renderCvForm(container, cv, onChange) {
    const openTitles = new Set([...container.querySelectorAll('details.group[open] > summary')].map((s) => s.textContent.replace(/ \(\d+\)$/, '')));
    const rerender = (opening, title) => { if (opening) openTitles.add(title); renderCvForm(container, cv, onChange); };
    const f = (label, obj, key, o) => field(label, obj, key, { ...o, onChange });
    container.replaceChildren();

    const b = cv.basics;
    container.append(el('details', { class: 'group', open: true }, el('summary', {}, 'Heading'),
      el('div', { class: 'grid2' }, f('Full name', b, 'name'), f('Headline (e.g. Data Analyst)', b, 'title'), f('Phone', b, 'phone'), f('Email', b, 'email'),
        f('LinkedIn handle', b, 'linkedin', { placeholder: 'your-handle' }), f('GitHub handle', b, 'github', { placeholder: 'your-handle' }), f('Location', b, 'location'), f('Extra line (optional)', b, 'extra'))));

    container.append(el('details', { class: 'group', open: true }, el('summary', {}, 'Professional summary'), f('Summary', cv, 'summary', { area: true, rows: 4 })));

    const sections = [
      ['Skills', cv.skills, () => ({ label: '', items: '' }), (e) => el('div', { class: 'grid2' }, f('Label', e, 'label'), f('Items, comma separated', e, 'items')), 'e.g. "Programming Languages": Python, SQL'],
      ['Experience', cv.experience, () => ({ role: '', company: '', location: '', dates: '', type: '', bullets: [] }), (e) => el('div', {}, el('div', { class: 'grid2' }, f('Job title', e, 'role'), f('Dates', e, 'dates'), f('Company', e, 'company'), f('Location', e, 'location'), f('Type (e.g. Internship)', e, 'type')), f('Bullets (one per line)', e, 'bullets', { area: true, rows: 5, lines: true })), 'Most recent first. Wrap words in **double asterisks** to bold them.'],
      ['Projects', cv.projects, () => ({ name: '', tech: '', dates: '', bullets: [] }), (e) => el('div', {}, el('div', { class: 'grid2' }, f('Project name', e, 'name'), f('Dates', e, 'dates'), f('Tech used', e, 'tech')), f('Bullets (one per line)', e, 'bullets', { area: true, rows: 4, lines: true }))],
      ['Courses and Certifications', cv.certifications, () => ({ name: '', issuer: '' }), (e) => el('div', { class: 'grid2' }, f('Name', e, 'name'), f('Provider', e, 'issuer'))],
      ['Education', cv.education, () => ({ school: '', degree: '', location: '', dates: '', details: [] }), (e) => el('div', {}, el('div', { class: 'grid2' }, f('School', e, 'school'), f('Dates', e, 'dates'), f('Degree', e, 'degree'), f('Location', e, 'location')), f('Details (one per line)', e, 'details', { area: true, rows: 3, lines: true }))],
      ['Competitions and Hackathons', cv.competitions, () => ({ name: '', issuer: '' }), (e) => el('div', { class: 'grid2' }, f('Name', e, 'name'), f('Organiser', e, 'issuer'))],
      ['Activities', cv.activities, () => ({ name: '', issuer: '' }), (e) => el('div', { class: 'grid2' }, f('Name', e, 'name'), f('Organisation', e, 'issuer'))],
    ];
    for (const [title, arr, make, render, hint] of sections) {
      const box = listSection(title, arr, make, render, rerender, onChange, hint);
      if (openTitles.has(title)) box.open = true;
      container.append(box);
    }
  }

  // ---------- state ----------
  let profile = Object.assign(EMPTY(), load(PROFILE_KEY, {}));
  let tailored = null;      // the CV currently being previewed
  let previewUrl = null;
  let lastCompany = '';

  const profileForm = $('profileForm');
  const tailoredForm = $('tailoredForm');
  const status = (msg, isError) => { const s = $('status'); s.textContent = msg || ''; s.className = `status${isError ? ' error' : ''}`; };

  function drawProfile() { renderCvForm(profileForm, profile, () => save(PROFILE_KEY, profile)); }
  drawProfile();

  $('loadSample').addEventListener('click', () => { profile = SAMPLE(); save(PROFILE_KEY, profile); drawProfile(); });
  $('clearProfile').addEventListener('click', async () => { if (confirm('Clear your saved CV and uploaded file from this browser?')) { profile = EMPTY(); save(PROFILE_KEY, profile); drawProfile(); await fileStore.del(); drawFileCard(); } });

  // ---------- the uploaded CV file is kept in this browser (IndexedDB) ----------
  const FILE_DB = 'rt.files'; const FILE_KEY = 'cv';
  const idb = (mode, fn) => new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('no storage'));
    const open = indexedDB.open(FILE_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => { open.result.close(); resolve(req && req.result); };
      tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
  const fileStore = {
    get: () => idb('readonly', (st) => st.get(FILE_KEY)).catch(() => null),
    put: (rec) => idb('readwrite', (st) => st.put(rec, FILE_KEY)),
    del: () => idb('readwrite', (st) => st.delete(FILE_KEY)).catch(() => {}),
  };

  const ALLOWED = /\.(pdf|docx?|jpe?g|png)$/i;
  const isImage = (f) => /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name);
  const kindLabel = (f) => (/\.pdf$/i.test(f.name) ? 'PDF' : /\.docx?$/i.test(f.name) ? 'Word' : 'Picture');
  const sizeLabel = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const MAX_FILE = 3 * 1024 * 1024;       // what the server reads
  const MAX_PICK = 15 * 1024 * 1024;      // pictures are shrunk before sending, so allow big phone photos

  let openedUrl = null;
  async function drawFileCard() {
    const box = $('savedFile');
    const rec = await fileStore.get();
    box.replaceChildren();
    box.hidden = !rec;
    if (!rec) return;
    box.append(
      el('div', {}, el('strong', {}, rec.name), el('span', { class: 'hint' }, ` · ${rec.kind} · ${sizeLabel(rec.size)} · added ${new Date(rec.savedAt).toLocaleDateString()}`)),
      el('p', { class: 'hint' }, 'Your file is kept in this browser, so it is still here when you come back.'),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'small ghost', onclick: () => {
          if (openedUrl) URL.revokeObjectURL(openedUrl);
          openedUrl = URL.createObjectURL(rec.blob);
          const a = el('a', { href: openedUrl, download: rec.name, target: '_blank', rel: 'noopener' });
          document.body.append(a); a.click(); a.remove();
        } }, 'Open file'),
        el('button', { type: 'button', class: 'small ghost', onclick: () => importStored(rec) }, 'Read it again'),
        el('button', { type: 'button', class: 'small danger', onclick: async () => { await fileStore.del(); drawFileCard(); importStatus(''); } }, 'Remove file')));
  }

  // Shrink big photos so they fit the server limit. Text stays readable at about 2200 px.
  async function prepareUpload(file) {
    if (!isImage(file)) return file;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size <= 2.5 * 1024 * 1024) return file;
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.85, 0.7, 0.55]) {
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
        if (blob && blob.size <= MAX_FILE) return blob;
      }
    } catch (e) { /* fall through and send the original */ }
    return file;
  }

  // ---------- is there a server? If not, we read and parse the CV inside the browser ----------
  let serverUp;
  async function hasServer() {
    if (serverUp === undefined) {
      try { const r = await fetch(`${API}/health`, { cache: 'no-store' }); serverUp = !!(await r.json()).ok; } catch (e) { serverUp = false; }
    }
    return serverUp;
  }
  const noServerHint = () => (!API && /github\.io$/.test(location.hostname)
    ? 'This page is not connected to a server yet, so it cannot do that. Your file is kept here.'
    : 'Cannot reach the server. Check your connection and try again.');

  hasServer().then((up) => { if (!up) $('readerNote').hidden = false; });

  // ---------- import (file or pasted text) ----------
  const importStatus = (msg, isError) => { const s = $('importStatus'); s.textContent = msg || ''; s.className = `status${isError ? ' error' : ''}`; };
  const confirmReplace = () => !profile.basics.name.trim() || confirm('This will replace the CV currently in the form. Continue?');
  function applyImport(data) {
    profile = Object.assign(EMPTY(), data.cv); save(PROFILE_KEY, profile); drawProfile();
    const c = data.cv;
    importStatus(`Filled in: ${c.experience.length} job(s), ${c.education.length} education, ${c.projects.length} project(s), ${c.skills.length} skills row(s). Please check every section below.`);
    $('importWarnings').replaceChildren(...(data.warnings || []).map((w) => el('li', {}, w)));
  }
  async function runImport(init, label) {
    importStatus(`Reading ${label}…`); $('importWarnings').replaceChildren();
    try {
      let res;
      try { res = await fetch(`${API}/api/import`, { method: 'POST', ...init }); } catch (e) { throw new Error(`${noServerHint()} Press "Read it again" to retry.`); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not read that. Please try again.');
      applyImport(data);
    } catch (e) { importStatus(e.message, true); }
  }
  // no server: read and parse right here in the browser
  async function importLocal(file, label) {
    importStatus(`Reading ${label}…`); $('importWarnings').replaceChildren();
    try {
      const text = await RT.local.readFileText(await prepareUpload(file), { onStatus: (m) => importStatus(m) });
      applyImport(RT.parse.parseCvText(text));
    } catch (e) { importStatus(e.message, true); }
  }
  async function sendFile(file, name) {
    if (!(await hasServer())) return importLocal(file, name);
    const body = await prepareUpload(file);
    if (body.size > MAX_FILE) return importStatus('That file is too big (limit 3 MB). Try a smaller file.', true);
    await runImport({ headers: { 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent(name) }, body }, name);
  }
  async function importStored(rec) { if (confirmReplace()) await sendFile(rec.blob, rec.name); }

  $('cvFile').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    if (!ALLOWED.test(f.name)) return importStatus('Please choose a PDF, Word (.doc or .docx) or picture (.jpg or .png) file.', true);
    if (f.size > (isImage(f) ? MAX_PICK : MAX_FILE)) return importStatus(`That file is too big (limit ${isImage(f) ? 15 : 3} MB).`, true);
    if (!confirmReplace()) return;
    // keep the file first, so it stays even if reading it fails
    try { await fileStore.put({ name: f.name, kind: kindLabel(f), size: f.size, savedAt: Date.now(), blob: f }); await drawFileCard(); }
    catch (e) { importStatus('Could not keep a copy of the file in this browser (private mode or full storage). Reading it anyway…'); }
    await sendFile(f, f.name);
  });
  $('pasteBtn').addEventListener('click', async () => {
    const text = $('pasteText').value;
    if (text.trim().length < 40) return importStatus('Please paste more of your CV text.', true);
    if (!confirmReplace()) return;
    if (!(await hasServer())) { importStatus('Reading your text…'); try { return applyImport(RT.parse.parseCvText(text)); } catch (e) { return importStatus(e.message, true); } }
    runImport({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }, 'your text');
  });
  drawFileCard();

  // ---------- API ----------
  async function api(path, body) {
    // no server (GitHub Pages): say so plainly instead of a vague "something went wrong"
    if (!(await hasServer())) throw new Error(!API && /github\.io$/.test(location.hostname)
      ? 'Tailoring and the PDF need the server, and this page is not connected to one yet. Your CV above is filled in and saved in this browser, so nothing is lost.'
      : noServerHint());
    let res;
    try { res = await fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { throw new Error(noServerHint()); }
    if (!res.ok) {
      let msg = 'Something went wrong. Please try again.';
      try { msg = (await res.json()).error || msg; } catch (e) { /* keep default */ }
      throw new Error(msg);
    }
    return res;
  }

  async function renderPreview() {
    const res = await api('/api/render', { cv: tailored, company: lastCompany });
    const blob = await res.blob();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    $('pdfFrame').src = previewUrl;
    $('openPdf').href = previewUrl;
    return { blob, pages: res.headers.get('X-Pages'), name: (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'CV.pdf' };
  }

  function drawReport(report, pages, removed) {
    const box = $('report');
    box.replaceChildren(
      el('p', { class: 'score' }, el('strong', {}, `Job match: ${report.score}%`), ` · ${pages} page${pages === 1 ? '' : 's'}${removed ? ` · ${removed} less relevant lines left out` : ''}`),
      el('div', { class: 'report', 'aria-label': 'Keywords in your CV' }, report.matched.slice(0, 18).map((k) => el('span', { class: 'chip ok' }, k))),
    );
    if (report.missing.length) {
      box.append(el('p', { class: 'hint' }, 'The job mentions these, but your CV does not. Add them only if they are true:'),
        el('div', { class: 'report' }, report.missing.map((k) => el('span', { class: 'chip miss' }, k))));
    }
  }

  // ---------- tailor ----------
  $('tailorBtn').addEventListener('click', async () => {
    const company = $('company').value.trim();
    const job = $('job').value.trim();
    if (!company) return status('Please enter the company name.', true);
    if (job.length < 40) return status('Please paste the job description.', true);
    if (!profile.basics.name.trim()) return status('Please fill in your CV first (at least your name).', true);
    const btn = $('tailorBtn');
    btn.disabled = true; status('Tailoring your CV and building the PDF. This takes a few seconds…');
    try {
      const res = await (await api('/api/tailor', { cv: profile, job, company, maxPages: Number($('maxPages').value) })).json();
      tailored = res.cv; lastCompany = company;
      drawReport(res.report, res.pages, res.removed);
      renderCvForm(tailoredForm, tailored, () => {});
      $('result').hidden = false; $('editor').hidden = true; $('decision').hidden = false;
      status('Building the preview…');
      await renderPreview();
      status('');
      $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { status(e.message, true); } finally { btn.disabled = false; }
  });

  $('editBtn').addEventListener('click', () => { $('editor').hidden = false; $('decision').hidden = true; $('editor').scrollIntoView({ behavior: 'smooth' }); });

  $('updateBtn').addEventListener('click', async () => {
    try { status('Updating the preview…'); const r = await renderPreview(); status(`Preview updated (${r.pages} page${r.pages === '1' ? '' : 's'}).`); } catch (e) { status(e.message, true); }
  });

  async function download() {
    try {
      status('Preparing your download…');
      const r = await renderPreview();
      const a = el('a', { href: previewUrl, download: r.name });
      document.body.append(a); a.click(); a.remove();
      saveCv(r.name);
      status(`Downloaded ${r.name}`);
    } catch (e) { status(e.message, true); }
  }
  $('fineBtn').addEventListener('click', download);
  $('downloadBtn').addEventListener('click', download);

  // ---------- interview prep ----------
  const PREP_KEY = 'rt.prep.v1';
  let prep = null;
  const prepStatus = (msg, isError) => { const s = $('prepStatus'); s.textContent = msg || ''; s.className = `status${isError ? ' error' : ''}`; };
  const noteKey = (id) => `${(prep.company || '').toLowerCase()}|${id}`;
  const flatQuestions = () => (prep ? prep.sections.flatMap((s) => s.items) : []);

  function evidenceBox(ev) {
    return ev ? el('blockquote', { class: 'ev' }, `“${ev.text}”`, el('small', {}, `From your CV: ${ev.source}`)) : null;
  }

  function drawPrep() {
    const out = $('prepOut');
    const m = prep.match;
    out.replaceChildren(
      el('p', { class: 'score' }, el('strong', {}, `${prep.total} questions`), ` · your CV matches ${m.score}% of what the job asks for`),
      el('details', { class: 'group' }, el('summary', {}, 'How to answer: the STAR method'),
        el('ul', {}, prep.star.map(([k, v]) => el('li', {}, el('strong', {}, `${k}: `), v)))),
      ...prep.sections.map((sec) => el('div', { class: 'qlist' },
        el('h3', {}, sec.title), el('p', { class: 'hint' }, sec.intro),
        ...sec.items.map((q) => {
          const ta = el('textarea', { rows: 5, maxlength: 3000, placeholder: 'Your answer in your own words: Situation, Task, Action, Result' });
          ta.value = load(PREP_KEY, {})[noteKey(q.id)] || '';
          ta.addEventListener('input', () => { const all = load(PREP_KEY, {}); all[noteKey(q.id)] = ta.value; save(PREP_KEY, all); });
          return el('details', { class: 'group' }, el('summary', {}, q.question), el('p', {}, q.tip), evidenceBox(q.evidence), el('label', {}, 'Your notes (saved in this browser)', ta));
        })))
    );
    $('practiceBtn').hidden = false; $('printBtn').hidden = false;
  }

  $('prepBtn').addEventListener('click', async () => {
    const company = $('company').value.trim();
    const job = $('job').value.trim();
    const cv = tailored || profile;
    if (job.length < 40) return prepStatus('Paste the job description in step 1 first.', true);
    if (!cv.basics.name.trim()) return prepStatus('Fill in your CV first (at least your name).', true);
    const btn = $('prepBtn'); btn.disabled = true; prepStatus('Preparing your questions…');
    try {
      prep = await (await api('/api/interview', { cv, job, company })).json();
      drawPrep(); prepStatus('');
      $('prepOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { prepStatus(e.message, true); } finally { btn.disabled = false; }
  });

  // practice mode: one question at a time with a timer
  let pIdx = 0; let pTimer = null; let pLeft = 120;
  const fmt = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  function stopTimer() { if (pTimer) { clearInterval(pTimer); pTimer = null; } }
  function showQ() {
    const qs = flatQuestions(); const q = qs[pIdx];
    stopTimer(); pLeft = 120;
    $('pCount').textContent = `Question ${pIdx + 1} of ${qs.length}`;
    $('pQ').textContent = q.question; $('pTimer').textContent = fmt(pLeft);
    $('pHint').hidden = true; $('pHint').replaceChildren(el('p', {}, q.tip), evidenceBox(q.evidence));
    $('pShow').textContent = 'Show hint'; $('pStart').textContent = 'Start 2 minute timer';
  }
  $('practiceBtn').addEventListener('click', () => { if (!prep) return; pIdx = 0; $('practice').hidden = false; showQ(); $('practice').scrollIntoView({ behavior: 'smooth' }); });
  $('pNext').addEventListener('click', () => { pIdx = (pIdx + 1) % flatQuestions().length; showQ(); });
  $('pPrev').addEventListener('click', () => { const n = flatQuestions().length; pIdx = (pIdx - 1 + n) % n; showQ(); });
  $('pClose').addEventListener('click', () => { stopTimer(); $('practice').hidden = true; });
  $('pShow').addEventListener('click', () => { const h = $('pHint'); h.hidden = !h.hidden; $('pShow').textContent = h.hidden ? 'Show hint' : 'Hide hint'; });
  $('pStart').addEventListener('click', () => {
    if (pTimer) { stopTimer(); $('pStart').textContent = 'Restart timer'; return; }
    pLeft = 120; $('pTimer').textContent = fmt(pLeft); $('pStart').textContent = 'Stop timer';
    pTimer = setInterval(() => { pLeft -= 1; $('pTimer').textContent = fmt(Math.max(pLeft, 0)); if (pLeft <= 0) { stopTimer(); $('pStart').textContent = 'Restart timer'; } }, 1000);
  });
  $('printBtn').addEventListener('click', () => { document.querySelectorAll('#prepOut details').forEach((d) => { d.open = true; }); window.print(); });

  // ---------- My CVs ----------
  function saveCv(fileName) {
    const list = load(SAVED_KEY, []).filter((x) => x.fileName !== fileName);
    list.unshift({ fileName, company: lastCompany, savedAt: new Date().toISOString(), cv: tailored });
    save(SAVED_KEY, list.slice(0, 50));
    drawSaved();
  }

  function drawSaved() {
    const list = load(SAVED_KEY, []);
    const ul = $('savedList');
    ul.replaceChildren();
    if (!list.length) { ul.append(el('li', {}, el('span', { class: 'hint' }, 'Nothing saved yet.'))); return; }
    list.forEach((item) => {
      ul.append(el('li', {},
        el('span', {}, el('strong', {}, item.fileName), ' ', el('span', { class: 'hint' }, new Date(item.savedAt).toLocaleDateString())),
        el('span', { class: 'row' },
          el('button', { type: 'button', class: 'small ghost', onclick: async () => {
            try {
              const res = await api('/api/render', { cv: item.cv, company: item.company });
              const url = URL.createObjectURL(await res.blob());
              const a = el('a', { href: url, download: item.fileName }); document.body.append(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 5000);
            } catch (e) { status(e.message, true); }
          } }, 'Download again'),
          el('button', { type: 'button', class: 'small danger', onclick: () => { save(SAVED_KEY, load(SAVED_KEY, []).filter((x) => x.fileName !== item.fileName)); drawSaved(); } }, 'Delete'))));
    });
  }
  drawSaved();
})();
