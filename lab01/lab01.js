// Lab 01: Applying Encryption and Hashing Algorithms.
// A simulated Linux terminal with real cryptography: hashes come from WebCrypto (MD5 from md5.js),
// keys and messages from OpenPGP.js. Every answer is checked by the lab service, never here.
import { api, deviceSignals, publicIp, readToken, el, attestationForm, trackingBanner, agentNotice, watchInput, inputSignals } from '../assets/common.js';
import { md5Hex } from '../assets/md5.js';

const LAB = '01';
const app = document.getElementById('app');
const token = readToken();
let S = null, sid = '', device = null, ip = '', FS = null, openStep = null;
let pending = [];          // command lines not yet sent to the service
let lastSent = Date.now();

let P = null;
async function pgp() {
  if (!P) {
    P = await import('../assets/vendor/openpgp.min.mjs');
    P.config.aeadProtect = false;
  }
  return P;
}

// ------------------------------------------------------------------------------------- startup
document.getElementById('banner').append(trackingBanner());
boot().catch(e => fatal(e.message));

function fatal(msg) {
  app.replaceChildren(el('section', { class: 'card attest' }, el('h1', {}, 'This lab cannot open'), el('p', {}, msg),
    el('p', { class: 'fine' }, 'Use the personal link in the comment on your own Lab 01 assignment in Canvas. If it still fails, message your instructor in Canvas.')));
}

async function boot() {
  if (!token) return fatal('This page needs your personal lab link.');
  const ipP = publicIp();
  device = await deviceSignals();
  watchInput();
  const info = await api({ action: 'open', lab: LAB, t: token, device });
  agentNotice(info);
  document.getElementById('who').textContent = info.login;
  const { start, err } = await attestationForm(app, info);
  ip = await ipP;
  try {
    S = await api({ action: 'attest', lab: LAB, t: token, device, ip, attest: [true, true, true, true] });
  } catch (e) {
    err.textContent = e.message; start.disabled = false; start.textContent = 'Start the lab'; return;
  }
  sid = S.sid;
  await loadFS();
  render();
  setInterval(heartbeat, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') heartbeat(true); });
}

async function heartbeat(force) {
  if (!sid) return;
  if (document.visibilityState !== 'visible' && !force) return;
  if (!pending.length && !force && Date.now() - lastSent < 120000) return;
  const cmds = pending.splice(0);
  lastSent = Date.now();
  try { await api({ action: 'beat', lab: LAB, t: token, sid, cmds, auto: inputSignals() }, { timeoutMs: 30000 }); }
  catch { pending.unshift(...cmds); }
}

// ------------------------------------------------------------------------------------- files
const storeKey = () => 'isc-lab01:' + token;
const enc = s => new TextEncoder().encode(s);
const dec = b => new TextDecoder().decode(b);
const b64 = b => btoa(String.fromCharCode(...b));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function originals() {
  const instructor = await (await fetch('instructor.asc', { cache: 'no-store' })).text();
  return {
    'hashlab.txt': S.files.hashlab, 'send.txt': S.files.send, 'secret.txt': S.files.secret, 'instructor.asc': instructor
  };
}
async function loadFS() {
  try { FS = JSON.parse(localStorage.getItem(storeKey()) || 'null'); } catch { FS = null; }
  if (!FS || !FS.files) {
    FS = { files: {}, keys: { secret: null, pub: null, imported: [] }, history: [] };
    const o = await originals();
    for (const [n, t] of Object.entries(o)) FS.files[n] = { t };
  }
  syncReply();
  saveFS();
}
function syncReply() {
  if (S.reply && (!FS.files['from-instructor.asc'] || FS.files['from-instructor.asc'].t !== S.reply)) {
    FS.files['from-instructor.asc'] = { t: S.reply, m: Date.now() };
    return true;
  }
  return false;
}
function saveFS() { try { localStorage.setItem(storeKey(), JSON.stringify(FS)); } catch { /* storage full or blocked */ } }
function fileBytes(name) {
  const f = FS.files[name];
  if (!f) return null;
  return f.b != null ? unb64(f.b) : enc(f.t);
}
function writeFile(name, data, append) {
  if (data instanceof Uint8Array) { FS.files[name] = { b: b64(data), m: Date.now() }; return; }
  const prev = append && FS.files[name] ? (FS.files[name].t ?? dec(unb64(FS.files[name].b))) : '';
  FS.files[name] = { t: prev + data, m: Date.now() };
}
const isText = name => FS.files[name] && FS.files[name].t != null;

// ------------------------------------------------------------------------------------- steps
const L = () => S.login;
const STEPS = [
  { id: 'C1', sec: 1, title: 'MD5 hash of hashlab.txt', kind: 'hex',
    text: () => [`Your home folder holds **hashlab.txt**, a file made for you alone. Read it with \`cat hashlab.txt\`, then compute its MD5 hash with \`md5sum hashlab.txt\`.`,
      `Paste the 32-character hash below. Take a screenshot of the terminal for your report.`] },
  { id: 'C2', sec: 1, title: 'SHA-1 hash of hashlab.txt', kind: 'hex',
    text: () => [`Compute the SHA-1 hash of the same file: \`sha1sum hashlab.txt\`. SHA-1 produces 160 bits (40 hex characters).`] },
  { id: 'C3', sec: 1, title: 'SHA-256 hash of hashlab.txt', kind: 'hex',
    text: () => [`Compute the SHA-256 hash: \`sha256sum hashlab.txt\`. Save it to a checksum file too: \`sha256sum hashlab.txt > hashlab.sha256\`.`,
      `Compare the lengths: MD5 is 128 bits, SHA-1 is 160 bits, SHA-256 is 256 bits.`] },
  { id: 'C4', sec: 1, title: 'Change the file and hash it again', kind: 'hex',
    text: () => [`Add one line to the file: \`echo "${S.files.appendLine}" >> hashlab.txt\`. Check it with \`cat hashlab.txt\`.`,
      `Now verify the saved checksum with \`sha256sum -c hashlab.sha256\` (it should report FAILED), then run \`sha256sum hashlab.txt\` and paste the new hash. Notice how little of it matches the old one.`,
      `Made a mistake? \`restore hashlab.txt\` puts the original file back.`] },
  { id: 'C5', sec: 1, title: 'Generate your GnuPG key pair', kind: 'file', file: 'mykey.asc',
    text: () => [`Create your key pair: \`gpg --full-generate-key\`. Choose **(1) RSA and RSA**, keysize **3072**, no expiration, then your real name and the email **${L()}@my.utsa.edu**. Pick a passphrase you will remember for this lab (not a real password).`,
      `List your keys with \`gpg --list-keys\`, then export your public key: \`gpg --export --armor ${L()}@my.utsa.edu > mykey.asc\`.`,
      `Submit mykey.asc. This sends your public key to the instructor, who will reply with a message only your private key can open.`] },
  { id: 'K', sec: 1.5, title: 'Check-in code', kind: 'checkin',
    text: () => [`Open your Lab 01 assignment in Canvas and find the comment that holds your lab link. Enter the check-in code from that comment.`] },
  { id: 'C6', sec: 2, title: 'Encrypt a file for the instructor', kind: 'file', file: 'send.txt.asc',
    text: () => [`Import the instructor's public key: \`gpg --import instructor.asc\`. Check it with \`gpg --fingerprint instructor@lab.invalid\` and compare to the published fingerprint:`,
      { code: (S.instructorFingerprint || '').replace(/(.{4})/g, '$1 ').trim() },
      `Encrypt send.txt so only the instructor can read it: \`gpg --encrypt --armor -r instructor@lab.invalid send.txt\`. GnuPG warns that the key is not certified; answer y. This creates send.txt.asc. Submit it.`] },
  { id: 'C7', sec: 2, title: 'Decrypt the instructor\'s reply', kind: 'text', placeholder: 'word-word-1234',
    text: () => [S.reply ? `The instructor's reply is in **from-instructor.asc**, encrypted to your public key. Decrypt it: \`gpg --decrypt from-instructor.asc\` and enter your key passphrase.`
      : `This unlocks after checkpoint 5: the instructor replies to the public key you submit.`,
    `Type the secret phrase from the decrypted message.`] },
  { id: 'C8', sec: 2, title: 'Symmetric encryption with AES-256', kind: 'filepass', file: 'secret.txt.asc',
    text: () => [`Encrypt secret.txt with a passphrase only (no keys) using AES-256: \`gpg --symmetric --cipher-algo AES256 --armor secret.txt\`. Then prove it opens: \`gpg --decrypt secret.txt.asc\`.`,
      `Submit secret.txt.asc and the passphrase you chose. Use a throwaway passphrase: it is used once to check the file and is not saved.`] }
];
const SECTIONS = [
  { n: 1, title: 'Section 1: Hashing and keys', pts: 50 },
  { n: 1.5, title: 'Check-in', pts: 0 },
  { n: 2, title: 'Section 2: Key exchange and symmetric encryption', pts: 30 }
];

function md(s) {
  // `code` and **bold** only; everything else is text.
  const out = []; const re = /`([^`]+)`|\*\*([^*]+)\*\*/g; let i = 0, m;
  while ((m = re.exec(s))) { if (m.index > i) out.push(s.slice(i, m.index)); out.push(m[1] != null ? el('code', {}, m[1]) : el('b', {}, m[2])); i = re.lastIndex; }
  if (i < s.length) out.push(s.slice(i));
  return out;
}
const done = id => id === 'K' ? S.checkin : !!S.passed[id];

// ------------------------------------------------------------------------------------- render
let termEl = null, inputEl = null, promptEl = null;
function render() {
  const left = el('div', {});
  if (S.completion) left.append(completionCard());
  if (!openStep || done(openStep)) openStep = (STEPS.find(s => !done(s.id)) || {}).id || null;
  for (const sec of SECTIONS) {
    const steps = STEPS.filter(s => s.sec === sec.n);
    const got = steps.filter(s => s.id !== 'K' && done(s.id)).length * 10;
    left.append(el('div', { class: 'sechead' }, el('h2', {}, sec.title), sec.pts ? el('span', {}, got + ' of ' + sec.pts + ' points') : el('span', {}, S.checkin ? 'done' : 'required before Section 2')));
    const list = el('div', { class: 'steps' });
    steps.forEach(s => list.append(stepCard(s)));
    left.append(list);
  }
  left.append(section3());
  if (!termEl) buildTerminal();
  const right = el('div', { class: 'termwrap' },
    el('div', { class: 'termbar' }, el('span', {}, 'Terminal'), el('span', { class: 'files', id: 'filelist' }),
      el('button', { class: 'btn ghost small', onclick: () => inputEl.focus() }, 'Focus terminal')),
    termEl);
  app.replaceChildren(el('div', { class: 'layout' }, left, right));
  updateFileList();
}

function stepCard(s) {
  const label = s.id === 'K' ? 'K' : String(s.id.slice(1));
  const locked = s.sec === 2 && !S.checkin;
  const isOpen = openStep === s.id;
  const state = done(s.id) ? el('span', { class: 'pill ok' }, s.id === 'K' ? 'Done' : 'Verified')
    : locked ? el('span', { class: 'pill lock' }, 'Needs check-in') : el('span', { class: 'pill idle' }, s.id === 'K' ? 'Required' : '10 pts');
  const card = el('div', { class: 'step' + (done(s.id) ? ' done' : '') + (isOpen ? ' open' : '') });
  card.append(el('button', { 'aria-expanded': String(isOpen), onclick: () => { openStep = isOpen ? '' : s.id; render(); } },
    el('span', { class: 'num' }, label), el('span', {}, s.title), state));
  if (isOpen) card.append(stepBody(s, locked));
  return card;
}

function stepBody(s, locked) {
  const body = el('div', { class: 'body' });
  for (const t of s.text()) body.append(typeof t === 'string' ? el('p', {}, md(t)) : el('p', {}, el('code', {}, t.code)));
  if (done(s.id) && s.id !== 'C5') { body.append(el('p', { class: 'result ok' }, 'Verified ' + when(S.passed[s.id] || ''))); return body; }
  if (locked) { body.append(el('p', { class: 'result bad' }, 'Enter your check-in code first.')); return body; }
  const res = el('div', { role: 'status' });
  const ans = el('div', { class: 'ans' });
  const btn = el('button', { class: 'btn' }, s.id === 'K' ? 'Check in' : 'Check answer');
  let get;
  if (s.kind === 'hex' || s.kind === 'text' || s.kind === 'checkin') {
    const inp = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: s.placeholder || (s.kind === 'checkin' ? 'ABC-123' : 'paste the hash'), 'aria-label': s.title });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
    ans.append(el('div', { class: 'row' }, inp, btn));
    get = () => ({ answer: inp.value });
  } else {
    const names = Object.keys(FS.files).sort();
    const sel = el('select', { 'aria-label': 'File to submit' }, el('option', { value: '' }, 'Choose a file from your terminal'), names.map(n => el('option', { value: n, selected: n === s.file }, n)));
    sel.dataset.want = s.file || '';
    const ta = el('textarea', { placeholder: 'or paste the -----BEGIN PGP ... block here', spellcheck: 'false', 'aria-label': 'Paste instead' });
    ans.append(el('label', { class: 'fine' }, 'File'), sel, ta);
    let pass = null;
    if (s.kind === 'filepass') { pass = el('input', { type: 'password', autocomplete: 'off', placeholder: 'the passphrase you used', 'aria-label': 'Passphrase' }); ans.append(pass); }
    ans.append(el('div', { class: 'row' }, btn));
    get = async () => {
      const a = ta.value.trim() || (sel.value ? await asArmored(sel.value) : '');
      return { answer: a, extra: pass ? pass.value : undefined };
    };
  }
  btn.addEventListener('click', async () => {
    btn.disabled = true; res.replaceChildren(el('p', { class: 'fine' }, 'Checking...'));
    try {
      const a = await get();
      if (!a.answer) throw new Error(s.kind === 'hex' ? 'Paste the hash first.' : 'Choose or paste your answer first.');
      const cmds = pending.splice(0);
      let r;
      try {
        r = s.id === 'K' ? await api({ action: 'checkin', lab: LAB, t: token, sid, code: a.answer, cmds, auto: inputSignals() })
          : await api({ action: 'check', lab: LAB, t: token, sid, step: s.id, answer: a.answer, extra: a.extra, cmds, auto: inputSignals() });
      } catch (e) { pending.unshift(...cmds); throw e; }
      if (s.id === 'K') { if (r.ok) S.checkin = true; }
      else if (r.state) { S = Object.assign(S, r.state); }
      if (r.extra && r.extra.reply) { S.reply = r.extra.reply; }
      const newReply = syncReply(); saveFS();
      if (newReply) out('\n[The instructor replied: from-instructor.asc is now in your home folder.]\n', 'dim');
      if (r.ok) { openStep = null; render(); flash(s.id, r.msg); }
      else res.replaceChildren(el('p', { class: 'result bad' }, r.msg));
    } catch (e) {
      res.replaceChildren(el('p', { class: 'result bad' }, e.message));
    } finally { btn.disabled = false; }
  });
  body.append(ans, res);
  return body;
}
function flash(id, msg) {
  const card = [...document.querySelectorAll('.step')][STEPS.findIndex(s => s.id === id)];
  if (card) card.after(el('p', { class: 'result ok', role: 'status' }, msg));
}
function when(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }

async function asArmored(name) {
  if (isText(name)) return FS.files[name].t;
  const bytes = fileBytes(name), p = await pgp();
  try { return (await p.readKey({ binaryKey: bytes })).armor(); } catch { /* not a key */ }
  try { return (await p.readMessage({ binaryMessage: bytes })).armor(); } catch { /* not a message */ }
  throw new Error(name + ' is not a key or an encrypted message.');
}

function completionCard() {
  return el('section', { class: 'card done-card' },
    el('p', { class: 'kicker' }, 'Sections 1 and 2 complete'),
    el('div', {}, 'Your completion code. Put it on the first page of your report:'),
    el('div', { class: 'code' }, S.completion.code),
    el('p', { class: 'fine' }, 'The code is signed for you alone. A code from anyone else fails verification and is flagged.'));
}
function section3() {
  return el('section', { class: 'card report', style: 'margin-top:18px' },
    el('div', { class: 'sechead' }, el('h2', {}, 'Section 3: Challenge and analysis (in your report)'), el('span', {}, '20 points')),
    el('ol', {},
      el('li', {}, el('b', {}, 'RSA and ECDSA. '), 'Research and compare RSA and ECDSA. Explain the hard math problem each relies on, compare key sizes for similar security (for example RSA 3072 and a 256-bit curve), and recommend one for a new system with your reasons.'),
      el('li', {}, el('b', {}, 'Hashing and integrity. '), 'Explain why one added line produced a completely different SHA-256 hash. What does that let a defender prove, and why are MD5 and SHA-1 no longer trusted for it?'),
      el('li', {}, el('b', {}, 'Symmetric and public key. '), 'Compare the AES-256 passphrase encryption in checkpoint 8 with the key exchange in checkpoints 5 to 7. Which one solves the key distribution problem, and how do real systems such as TLS or PGP combine the two?')),
    el('p', { class: 'fine' }, 'Your PDF report: put the completion code on page 1, then write one continuous narrative with a short introduction, each checkpoint with its screenshot beneath the paragraph that describes it, your Section 3 answers, and a personal conclusion about what you learned. No section headings or appendices. If any tool touched your writing, disclose it in both your report and your Canvas submission comment. Upload it to the Lab 01 assignment in Canvas.'));
}

// ------------------------------------------------------------------------------------- terminal
let promptResolve = null, histIdx = -1;
function buildTerminal() {
  termEl = el('div', { class: 'term', role: 'log', 'aria-label': 'Lab terminal', onclick: e => { if (!window.getSelection().toString()) inputEl.focus(); } });
  promptEl = el('span', { class: 'p' });
  inputEl = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Command line' });
  termEl.append(el('span', { class: 'dim' }, 'ISC 3423 Lab 01 terminal. Type help to see the commands. Your files: ' + Object.keys(FS.files).join('  ') + '\n'),
    el('div', { class: 'line' }, promptEl, inputEl));
  setPrompt();
  inputEl.addEventListener('keydown', onKey);
}
function setPrompt(q) { promptEl.textContent = q != null ? q : L() + '@lab01:~$ '; }
function out(text, cls) {
  const span = el('span', cls ? { class: cls } : {}, text);
  termEl.insertBefore(span, termEl.lastChild);
  termEl.scrollTop = termEl.scrollHeight;
}
function ask(question, secret) {
  return new Promise(res => {
    promptResolve = res; setPrompt(question); inputEl.type = secret ? 'password' : 'text'; inputEl.value = ''; inputEl.focus();
  });
}
let busy = false;
async function onKey(e) {
  if (e.key === 'Tab') { e.preventDefault(); complete(); return; }
  if (!promptResolve && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    const h = FS.history; if (!h.length) return;
    histIdx = e.key === 'ArrowUp' ? (histIdx < 0 ? h.length - 1 : Math.max(0, histIdx - 1)) : (histIdx < 0 ? -1 : histIdx + 1);
    if (histIdx >= h.length) histIdx = -1;
    inputEl.value = histIdx < 0 ? '' : h[histIdx]; return;
  }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const v = inputEl.value; inputEl.value = '';
  if (promptResolve) {
    out(promptEl.textContent, 'p'); out((inputEl.type === 'password' ? '' : v) + '\n');
    const r = promptResolve; promptResolve = null; inputEl.type = 'text'; setPrompt(''); r(v); return;
  }
  if (busy) return;
  out(promptEl.textContent, 'p'); out(v + '\n');
  histIdx = -1;
  const line = v.trim();
  if (!line) return;
  FS.history.push(line); if (FS.history.length > 300) FS.history.shift();
  pending.push(line);
  busy = true; setPrompt('');
  try { await runLine(line); } catch (err) { out(String(err.message || err) + '\n', 'err'); }
  busy = false; setPrompt(); saveFS(); updateFileList(); inputEl.focus();
}
function complete() {
  const v = inputEl.value, m = /(\S*)$/.exec(v), part = m[1];
  const hits = Object.keys(FS.files).filter(n => n.startsWith(part));
  if (hits.length === 1) inputEl.value = v.slice(0, v.length - part.length) + hits[0];
  else if (hits.length > 1) out(hits.join('  ') + '\n', 'dim');
}
function updateFileList() {
  const f = document.getElementById('filelist'); if (f) f.textContent = Object.keys(FS.files).sort().join('  ');
  // Keep open file pickers in step with the terminal (files appear after the step was opened).
  for (const sel of document.querySelectorAll('.ans select')) {
    const keep = sel.value, names = Object.keys(FS.files).sort();
    sel.replaceChildren(el('option', { value: '' }, 'Choose a file from your terminal'), ...names.map(n => el('option', { value: n }, n)));
    sel.value = keep && FS.files[keep] ? keep : (FS.files[sel.dataset.want] ? sel.dataset.want : '');
  }
}

function tokenize(line) {
  const toks = []; let cur = null, i = 0;
  const push = () => { if (cur !== null) { toks.push(cur); cur = null; } };
  while (i < line.length) {
    const c = line[i];
    if (c === '"' || c === "'") {
      const j = line.indexOf(c, i + 1);
      if (j < 0) throw new Error('Unclosed quote.');
      cur = (cur || '') + line.slice(i + 1, j); i = j + 1; continue;
    }
    if (/\s/.test(c)) { push(); i++; continue; }
    if (c === '>') { push(); if (line[i + 1] === '>') { toks.push({ op: '>>' }); i += 2; } else { toks.push({ op: '>' }); i++; } continue; }
    if (c === '|') { push(); toks.push({ op: '|' }); i++; continue; }
    cur = (cur || '') + c; i++;
  }
  push();
  return toks;
}

async function runLine(line) {
  const toks = tokenize(line);
  if (toks.some(t => t.op === '|')) throw new Error('Pipes are not available in this lab terminal. Run each command on its own.');
  let redirect = null;
  const ri = toks.findIndex(t => t.op);
  let args = toks;
  if (ri >= 0) {
    const target = toks[ri + 1];
    if (!target || typeof target !== 'string') throw new Error('Missing file name after ' + toks[ri].op);
    redirect = { mode: toks[ri].op, file: target };
    args = toks.slice(0, ri).concat(toks.slice(ri + 2));
  }
  const [cmd, ...rest] = args;
  const fn = COMMANDS[cmd];
  if (!fn) throw new Error(cmd + ': command not found (type help)');
  const res = await fn(rest);
  if (res == null) return;
  if (redirect) {
    if (!/^[\w.-]+$/.test(redirect.file)) throw new Error('Use a simple file name like notes.txt');
    writeFile(redirect.file, res, redirect.mode === '>>');
  } else {
    if (res instanceof Uint8Array) out('gpg: WARNING: binary output can mess up your terminal; add --armor\n', 'err');
    else out(res.endsWith('\n') || !res ? res : res + '\n');
  }
}

function need(name) { if (!FS.files[name]) throw new Error(name + ': No such file'); return name; }
function textOf(name) { need(name); return isText(name) ? FS.files[name].t : dec(fileBytes(name)); }
async function shaHex(alg, bytes) { return [...new Uint8Array(await crypto.subtle.digest(alg, bytes))].map(b => b.toString(16).padStart(2, '0')).join(''); }
const hashers = { md5sum: async b => md5Hex(b), sha1sum: b => shaHex('SHA-1', b), sha256sum: b => shaHex('SHA-256', b) };

const COMMANDS = {
  help: () => [
    'Commands in this lab terminal:',
    '  ls [-l]                 list files          cat FILE            show a file',
    '  echo "TEXT" >> FILE     add a line          cp A B / mv A B / rm FILE',
    '  md5sum FILE             sha1sum FILE        sha256sum FILE      sha256sum -c FILE.sha256',
    '  gpg --full-generate-key gpg --gen-key       gpg --list-keys     gpg --list-secret-keys',
    '  gpg --fingerprint [ID]  gpg --export --armor ID > FILE          gpg --import FILE',
    '  gpg --encrypt --armor -r ID FILE            gpg --decrypt FILE  gpg --symmetric --cipher-algo AES256 --armor FILE',
    '  restore FILE            put an original lab file back            clear  history  whoami  pwd  date',
    'Redirect output with > or >>. Up and down arrows recall commands; Tab completes file names.'].join('\n'),
  clear: () => { [...termEl.childNodes].slice(0, -1).forEach(n => n.remove()); return null; },
  history: () => FS.history.map((h, i) => String(i + 1).padStart(4) + '  ' + h).join('\n'),
  whoami: () => L(),
  pwd: () => '/home/' + L(),
  date: () => new Date().toString(),
  ls: a => {
    const names = Object.keys(FS.files).sort();
    if (!a.includes('-l')) return names.join('  ');
    return 'total ' + names.length + '\n' + names.map(n => {
      const f = FS.files[n], size = fileBytes(n).length, d = new Date(f.m || Date.now());
      return '-rw-r--r-- 1 ' + L() + ' ' + L() + ' ' + String(size).padStart(6) + ' ' + d.toLocaleString('en-US', { month: 'short' }) + ' ' + String(d.getDate()).padStart(2) + ' ' + d.toTimeString().slice(0, 5) + ' ' + n;
    }).join('\n');
  },
  cat: a => {
    if (!a.length) throw new Error('cat: give a file name');
    return a.map(n => { need(n); if (!isText(n)) return '[' + n + ' is a binary file. Use --armor to make text output.]\n'; return FS.files[n].t; }).join('');
  },
  echo: a => a.join(' ') + '\n',
  cp: ([x, y]) => { if (!x || !y) throw new Error('cp: usage cp SOURCE DEST'); need(x); FS.files[y] = { ...FS.files[x], m: Date.now() }; return null; },
  mv: ([x, y]) => { if (!x || !y) throw new Error('mv: usage mv SOURCE DEST'); need(x); FS.files[y] = { ...FS.files[x], m: Date.now() }; delete FS.files[x]; return null; },
  rm: a => { a.filter(n => !n.startsWith('-')).forEach(n => { need(n); delete FS.files[n]; }); return null; },
  restore: async ([n]) => {
    const o = await originals(); if (S.reply) o['from-instructor.asc'] = S.reply;
    if (!n || !o[n]) throw new Error('restore: one of ' + Object.keys(o).join(', '));
    FS.files[n] = { t: o[n], m: Date.now() }; return 'restored ' + n;
  },
  nano: () => { throw new Error('Editors are not available here. Add a line with: echo "TEXT" >> FILE'); },
  vi: () => COMMANDS.nano(), vim: () => COMMANDS.nano(),
  md5sum: a => hashCmd('md5sum', a), sha1sum: a => hashCmd('sha1sum', a), sha256sum: a => hashCmd('sha256sum', a),
  gpg: a => gpgCmd(a)
};

async function hashCmd(name, a) {
  if (a[0] === '-c') {
    const lines = textOf(need(a[1] || '')).split('\n').filter(Boolean);
    let bad = 0; const outL = [];
    for (const ln of lines) {
      const m = /^([0-9a-f]+)\s+\*?(.+)$/i.exec(ln.trim());
      if (!m) continue;
      if (!FS.files[m[2]]) { outL.push(m[2] + ': FAILED open or read'); bad++; continue; }
      const ok = (await hashers[name](fileBytes(m[2]))) === m[1].toLowerCase();
      outL.push(m[2] + ': ' + (ok ? 'OK' : 'FAILED')); if (!ok) bad++;
    }
    if (bad) outL.push(name + ': WARNING: ' + bad + ' computed checksum' + (bad > 1 ? 's' : '') + ' did NOT match');
    return outL.join('\n');
  }
  if (!a.length) throw new Error(name + ': give a file name');
  const lines = [];
  for (const n of a) { need(n); lines.push((await hashers[name](fileBytes(n))) + '  ' + n); }
  return lines.join('\n');
}

// ------------------------------------------------------------------------------------- gpg
function parseGpg(a) {
  const o = { ops: [], recipients: [], armor: false, output: null, cipher: null, args: [], batch: false };
  const takes = { '-r': 'recipients', '--recipient': 'recipients', '-o': 'output', '--output': 'output', '--cipher-algo': 'cipher', '-u': 'skip', '--local-user': 'skip', '--passphrase': 'skip' };
  const opMap = { e: '--encrypt', d: '--decrypt', c: '--symmetric', k: '--list-keys', K: '--list-secret-keys', a: '--armor', s: '--sign', h: '--help' };
  for (let i = 0; i < a.length; i++) {
    let t = a[i];
    const eq = t.startsWith('--') && t.includes('=') ? t.split('=') : null;
    if (eq) { t = eq[0]; a.splice(i + 1, 0, eq.slice(1).join('=')); }
    if (takes[t]) { const v = a[++i]; if (v == null) throw new Error('gpg: missing argument for option "' + t + '"'); if (takes[t] === 'recipients') o.recipients.push(v); else if (takes[t] !== 'skip') o[takes[t]] = v; continue; }
    if (t === '--armor') { o.armor = true; continue; }
    if (t === '--batch' || t === '--yes' || t === '--verbose' || t === '-v') { continue; }
    if (t.startsWith('--')) { o.ops.push(t); continue; }
    if (/^-[a-zA-Z]+$/.test(t)) {
      for (const ch of t.slice(1)) {
        if (ch === 'a') o.armor = true;
        else if (ch === 'r' || ch === 'o') { const v = a[++i]; if (v == null) throw new Error('gpg: missing argument for option "-' + ch + '"'); if (ch === 'r') o.recipients.push(v); else o.output = v; }
        else if (opMap[ch]) o.ops.push(opMap[ch]);
        else throw new Error('gpg: invalid option "-' + ch + '"');
      }
      continue;
    }
    o.args.push(t);
  }
  return o;
}

const OP_ALIASES = { '--full-gen-key': '--full-generate-key', '--generate-key': '--gen-key', '--quick-gen-key': '--gen-key', '--quick-generate-key': '--gen-key', '--list-public-keys': '--list-keys', '--export-secret-key': '--export-secret-keys', '--fingerprints': '--fingerprint', '--sign': '--sign' };

async function gpgCmd(a) {
  const o = parseGpg(a.slice());
  const op = OP_ALIASES[o.ops[0]] || o.ops[0];
  const p = await pgp();
  switch (op) {
    case '--version': return 'gpg (GnuPG) 2.4 lab simulation\nlibrary: OpenPGP.js\nPubkey: RSA, ECDH, ECDSA, EDDSA\nCipher: AES, AES192, AES256\nHash: SHA1, SHA224, SHA256, SHA384, SHA512';
    case '--help': case undefined: return COMMANDS.help();
    case '--full-generate-key': return genKey(p, true);
    case '--gen-key': return genKey(p, false);
    case '--list-keys': return listKeys(p, false, o.args[0]);
    case '--list-secret-keys': return listKeys(p, true, o.args[0]);
    case '--fingerprint': return listKeys(p, false, o.args[0], true);
    case '--export': return exportKey(p, o);
    case '--export-secret-keys': throw new Error('This lab terminal never exports private keys. Your private key stays in your keyring; share only the public key.');
    case '--import': return importKey(p, o);
    case '--encrypt': return encryptCmd(p, o);
    case '--decrypt': return decryptCmd(p, o);
    case '--symmetric': return symmetricCmd(p, o);
    case '--sign': case '--clearsign': case '--detach-sign': throw new Error('Signing is not part of this lab. See gpg --help for the steps it uses.');
    default: throw new Error('gpg: ' + op + ' is not available in this lab terminal (type help).');
  }
}

async function keyInfo(p, armored) {
  const k = await p.readKey({ armoredKey: armored });
  const pk = k.keyPacket, sub = k.subkeys[0];
  const bits = (await k.getAlgorithmInfo()).bits;
  return {
    key: k, fpr: k.getFingerprint().toUpperCase(), keyId: k.getKeyID().toHex().toUpperCase(), created: pk.created,
    algo: 'rsa' + bits, uids: k.getUserIDs(), sub: sub ? { keyId: sub.getKeyID().toHex().toUpperCase(), created: sub.keyPacket.created, algo: 'rsa' + (await sub.getAlgorithmInfo()).bits } : null
  };
}
const ymd = d => new Date(d).toISOString().slice(0, 10);
async function allKeys(p) {
  const list = [];
  if (FS.keys.pub) list.push({ ...(await keyInfo(p, FS.keys.pub)), own: true, armored: FS.keys.pub });
  for (const a of FS.keys.imported) list.push({ ...(await keyInfo(p, a)), own: false, armored: a });
  return list;
}
function matches(k, q) {
  if (!q) return true;
  const s = q.toLowerCase().replace(/\s/g, '').replace(/^0x/, '');
  return k.uids.some(u => u.toLowerCase().includes(q.toLowerCase())) || k.fpr.toLowerCase().endsWith(s) || (k.sub && k.sub.keyId.toLowerCase() === s);
}
async function findKey(p, q) {
  const hits = (await allKeys(p)).filter(k => matches(k, q));
  if (!hits.length) throw new Error('gpg: ' + q + ': skipped: No public key');
  return hits[0];
}

async function genKey(p, full) {
  if (FS.keys.secret) {
    out('gpg: You already have a key pair. Making a new one replaces it, and you must submit the new public key again.\n', 'err');
    if (!/^y/i.test(await ask('Replace your key pair? (y/N) '))) return 'gpg: Key generation canceled.';
  }
  let bits = 3072;
  if (full) {
    out('Please select what kind of key you want:\n   (1) RSA and RSA\n   (2) DSA and Elgamal\n   (3) DSA (sign only)\n   (4) RSA (sign only)\n   (9) ECC (sign and encrypt) *default*\n');
    const kind = (await ask('Your selection? ')).trim() || '9';
    if (kind !== '1') return 'This lab uses RSA so the instructor can reply to your key. Run gpg --full-generate-key again and choose 1.';
    const ks = (await ask('RSA keys may be between 1024 and 4096 bits long.\nWhat keysize do you want? (3072) ')).trim() || '3072';
    if (!['2048', '3072', '4096'].includes(ks)) return 'Choose 2048, 3072 or 4096 for this lab. Run the command again.';
    bits = Number(ks); out('Requested keysize is ' + bits + ' bits\n');
    out('Please specify how long the key should be valid.\n         0 = key does not expire\n      <n>  = key expires in n days\n');
    await ask('Key is valid for? (0) ');
    out('Key does not expire at all\n');
    if (!/^y/i.test(await ask('Is this correct? (y/N) '))) return 'gpg: Key generation canceled.';
    out('\nGnuPG needs to construct a user ID to identify your key.\n\n');
  } else {
    out('Note: Use "gpg --full-generate-key" for a full featured key generation dialog.\n\nGnuPG needs to construct a user ID to identify your key.\n\n');
  }
  const name = (await ask('Real name: ')).trim();
  if (name.length < 5) return 'gpg: Name must be at least 5 characters long. Run the command again.';
  const email = (await ask('Email address: ')).trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'gpg: Not a valid email address. Run the command again.';
  const comment = full ? (await ask('Comment: ')).trim() : '';
  const uid = name + (comment ? ' (' + comment + ')' : '') + ' <' + email + '>';
  out('You selected this USER-ID:\n    "' + uid + '"\n\n');
  const ok = (await ask('Change (N)ame, ' + (full ? '(C)omment, ' : '') + '(E)mail or (O)kay/(Q)uit? ')).trim().toUpperCase();
  if (ok !== 'O') return 'gpg: Key generation canceled.';
  const pass = await ask('Enter passphrase to protect your new key: ', true);
  if (pass.length < 4) return 'gpg: Passphrase too short (at least 4 characters for this lab). Run the command again.';
  const again = await ask('Please re-enter this passphrase: ', true);
  if (again !== pass) return 'gpg: Passphrases do not match. Run the command again.';
  out('We need to generate a lot of random bytes. It is a good idea to perform\nsome other action (type on the keyboard, move the mouse, utilize the\ndisks) during the prime generation; this gives the random number\ngenerator a better chance to gain enough entropy.\n', 'dim');
  const k = await p.generateKey({ type: 'rsa', rsaBits: bits, userIDs: [{ name: name + (comment ? ' (' + comment + ')' : ''), email }], passphrase: pass, format: 'armored' });
  FS.keys.secret = k.privateKey; FS.keys.pub = k.publicKey;
  const i = await keyInfo(p, k.publicKey);
  return 'gpg: key ' + i.keyId + ' marked as ultimately trusted\n' +
    "gpg: revocation certificate stored as '/home/" + L() + '/.gnupg/openpgp-revocs.d/' + i.fpr + ".rev'\n" +
    'public and secret key created and signed.\n\n' +
    'pub   ' + i.algo + ' ' + ymd(i.created) + ' [SC]\n      ' + i.fpr + '\nuid                      ' + i.uids[0] + '\n' +
    (i.sub ? 'sub   ' + i.sub.algo + ' ' + ymd(i.sub.created) + ' [E]\n' : '');
}

async function listKeys(p, secret, q, fingerprint) {
  let keys = (await allKeys(p)).filter(k => matches(k, q));
  if (secret) keys = keys.filter(k => k.own && FS.keys.secret);
  if (!keys.length) return q ? 'gpg: error reading key: No ' + (secret ? 'secret' : 'public') + ' key' : '';
  const head = '/home/' + L() + '/.gnupg/' + (secret ? 'pubring.kbx' : 'pubring.kbx') + '\n' + '-'.repeat(24 + L().length) + '\n';
  return head + keys.map(k => {
    const fp = fingerprint ? k.fpr.replace(/(.{4})/g, '$1 ').trim().replace(/^((?:\S+ ){5})/, '$1 ') : k.fpr;
    return (secret ? 'sec   ' : 'pub   ') + k.algo + ' ' + ymd(k.created) + ' [SC]\n      ' + fp + '\n' +
      'uid           [' + (k.own ? 'ultimate' : ' unknown') + '] ' + k.uids[0] + '\n' +
      (k.sub ? (secret ? 'ssb   ' : 'sub   ') + k.sub.algo + ' ' + ymd(k.sub.created) + ' [E]\n' : '');
  }).join('\n');
}

async function exportKey(p, o) {
  const keys = (await allKeys(p)).filter(k => matches(k, o.args[0]));
  if (!keys.length) throw new Error('gpg: WARNING: nothing exported');
  const k = keys[0];
  let data;
  if (o.armor) data = k.armored;
  else data = (await p.readKey({ armoredKey: k.armored })).write();
  if (o.output) { writeFile(o.output, data); return null; }
  return data;
}

async function importKey(p, o) {
  const n = o.args[0]; if (!n) throw new Error('gpg: give the file to import');
  need(n);
  let key;
  try { key = isText(n) ? await p.readKey({ armoredKey: FS.files[n].t }) : await p.readKey({ binaryKey: fileBytes(n) }); }
  catch { throw new Error('gpg: no valid OpenPGP data found.'); }
  if (key.isPrivate()) throw new Error('gpg: this lab terminal only imports public keys.');
  const fpr = key.getFingerprint().toUpperCase();
  if (FS.keys.pub && (await keyInfo(p, FS.keys.pub)).fpr === fpr) return 'gpg: key ' + key.getKeyID().toHex().toUpperCase() + ': "' + key.getUserIDs()[0] + '" not changed\ngpg: Total number processed: 1\ngpg:              unchanged: 1';
  for (const a of FS.keys.imported) if ((await keyInfo(p, a)).fpr === fpr) return 'gpg: key ' + key.getKeyID().toHex().toUpperCase() + ': "' + key.getUserIDs()[0] + '" not changed\ngpg: Total number processed: 1\ngpg:              unchanged: 1';
  FS.keys.imported.push(key.armor());
  return 'gpg: key ' + key.getKeyID().toHex().toUpperCase() + ': public key "' + key.getUserIDs()[0] + '" imported\ngpg: Total number processed: 1\ngpg:               imported: 1';
}

async function encryptCmd(p, o) {
  const n = o.args[0]; if (!n) throw new Error('gpg: give the file to encrypt');
  need(n);
  if (!o.recipients.length) {
    const r = (await ask('You did not specify a user ID. (you may use "-r")\n\nCurrent recipients:\n\nEnter the user ID.  End with an empty line: ')).trim();
    if (!r) throw new Error('gpg: no valid addressees');
    o.recipients.push(r);
  }
  const keys = [];
  for (const r of o.recipients) {
    const k = await findKey(p, r);
    if (!k.own) {
      out('gpg: ' + k.sub.keyId + ': There is no assurance this key belongs to the named user\n\n' +
        'sub  ' + k.sub.algo + '/' + k.sub.keyId + ' ' + ymd(k.sub.created) + ' ' + k.uids[0] + '\n' +
        ' Primary key fingerprint: ' + k.fpr.replace(/(.{4})/g, '$1 ').trim() + '\n\n' +
        'It is NOT certain that the key belongs to the person named\nin the user ID.  If you *really* know what you are doing,\nyou may answer the next question with yes.\n\n');
      if (!/^y/i.test(await ask('Use this key anyway? (y/N) '))) throw new Error('gpg: ' + n + ': encryption failed: Unusable public key');
    }
    keys.push(k.key);
  }
  const msg = await p.createMessage({ binary: fileBytes(n), filename: n });
  const data = await p.encrypt({ message: msg, encryptionKeys: keys, format: o.armor ? 'armored' : 'binary' });
  const outName = o.output || n + (o.armor ? '.asc' : '.gpg');
  if (FS.files[outName] && !(await confirmOverwrite(outName))) return 'gpg: signing failed: Operation cancelled';
  writeFile(outName, data);
  return null;
}
async function confirmOverwrite(name) { return /^y/i.test(await ask("File '" + name + "' exists. Overwrite? (y/N) ")); }

async function decryptCmd(p, o) {
  const n = o.args[0]; if (!n) throw new Error('gpg: give the file to decrypt');
  need(n);
  let message;
  try { message = isText(n) ? await p.readMessage({ armoredMessage: FS.files[n].t }) : await p.readMessage({ binaryMessage: fileBytes(n) }); }
  catch { throw new Error('gpg: no valid OpenPGP data found.\ngpg: decrypt_message failed: Unknown system error'); }
  const ids = message.getEncryptionKeyIDs().map(k => k.toHex().toUpperCase());
  let data;
  if (ids.length) {
    if (!FS.keys.secret) throw new Error('gpg: encrypted with RSA key, ID ' + ids[0] + '\ngpg: decryption failed: No secret key');
    const me = await keyInfo(p, FS.keys.pub);
    if (!me.sub || !ids.includes(me.sub.keyId)) {
      throw new Error('gpg: encrypted with RSA key, ID ' + ids[0] + '\ngpg: decryption failed: No secret key' +
        (n === 'from-instructor.asc' ? '\n(This reply was made for the public key you submitted. If you made a new key since then, submit the new mykey.asc again.)' : ''));
    }
    const pass = await ask('Enter passphrase to unlock the OpenPGP secret key "' + me.uids[0] + '": ', true);
    let priv;
    try { priv = await p.decryptKey({ privateKey: await p.readPrivateKey({ armoredKey: FS.keys.secret }), passphrase: pass }); }
    catch { throw new Error('gpg: public key decryption failed: Bad passphrase\ngpg: decryption failed: No secret key'); }
    out('gpg: encrypted with ' + me.sub.algo + ' key, ID ' + me.sub.keyId + ', created ' + ymd(me.sub.created) + '\n      "' + me.uids[0] + '"\n');
    data = (await p.decrypt({ message, decryptionKeys: priv, format: 'binary' })).data;
  } else {
    const pass = await ask('Enter passphrase: ', true);
    try { data = (await p.decrypt({ message, passwords: [pass], format: 'binary' })).data; }
    catch { throw new Error('gpg: decryption failed: Bad session key (wrong passphrase)'); }
    out('gpg: AES encrypted data\ngpg: encrypted with 1 passphrase\n');
  }
  if (o.output) { writeFile(o.output, textOrBytes(data)); return null; }
  return textOrBytes(data);
}
function textOrBytes(b) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return b; }
}

async function symmetricCmd(p, o) {
  const n = o.args[0]; if (!n) throw new Error('gpg: give the file to encrypt');
  need(n);
  const algos = { AES: 'aes128', AES128: 'aes128', AES192: 'aes192', AES256: 'aes256' };
  const want = (o.cipher || 'AES128').toUpperCase();
  if (!algos[want]) throw new Error('gpg: selected cipher algorithm is invalid (this lab supports AES, AES192, AES256)');
  const pass = await ask('Enter passphrase: ', true);
  if (!pass) throw new Error('gpg: symmetric encryption of \'' + n + '\' failed: No passphrase given');
  const again = await ask('Repeat passphrase: ', true);
  if (again !== pass) throw new Error('gpg: passphrases do not match');
  const msg = await p.createMessage({ binary: fileBytes(n), filename: n });
  const data = await p.encrypt({ message: msg, passwords: [pass], format: o.armor ? 'armored' : 'binary',
    config: { preferredSymmetricAlgorithm: p.enums.symmetric[algos[want]], s2kIterationCountByte: 96, aeadProtect: false } });
  const outName = o.output || n + (o.armor ? '.asc' : '.gpg');
  if (FS.files[outName] && !(await confirmOverwrite(outName))) return 'gpg: canceled';
  writeFile(outName, data);
  return null;
}
