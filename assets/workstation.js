// Investigation workstation for the artifact labs (03, 04, 05): a browser for the fictional sites,
// a mail client with "show original", a terminal and a file viewer. The lab service sends the
// student's own artifacts; nothing here knows the answers. Every action is logged as activity.
import { el } from './common.js';

/**
 * makeWorkstation({ commands, tabs, onForm, host })
 *   commands: { name: async (args, io) => void }  extra terminal commands (io.out, io.file, io.files)
 *   tabs:     [{ id, label, render: (ws) => Element }]  extra tabs (for example a rule editor)
 *   onForm:   (formName, fields, ws) => string|void  handles <form data-form="..."> submits in the browser
 */
export function makeWorkstation(opts = {}) {
  let ctx = null, D = null, root = null, body = null, tab = '', revealed = {}, extraFiles = {};
  const hist = [], term = { el: null, input: null, prompt: null, history: [], hi: -1, busy: false };
  let page = { url: '', source: false }, back = [], mailSel = null, mailRaw = false, folder = 'Inbox', fileSel = '';

  const ws = {
    get ctx() { return ctx; }, get data() { return D; },
    async init(c) {
      ctx = c; D = c.S.data || {};
      const saved = c.load('ws') || {};
      revealed = saved.revealed || {}; extraFiles = saved.files || {};
      page.url = (D.site && D.site.home) || '';
      tab = D.site ? 'browser' : D.mail ? 'mail' : 'terminal';
    },
    element() {
      root = el('div', { class: 'ws card' });
      draw();
      return root;
    },
    update(S) { if (S.data) D = S.data; },
    reveal(key) { revealed[key] = Date.now(); persist(); if (tab !== 'browser') draw(); },
    isRevealed: key => !!revealed[key],
    addFile(name, text) { extraFiles[name] = text; persist(); },
    files: () => Object.assign({}, D.files || {}, extraFiles),
    go: (t) => { tab = t; draw(); },
    redraw: () => draw(),
    log: line => ctx.log(line)
  };
  function persist() { ctx.save('ws', { revealed, files: extraFiles }); }

  const tabList = () => [
    D.site && ['browser', 'Browser'], D.mail && ['mail', 'Mail'], ['terminal', 'Terminal'], ['files', 'Files'],
    ...(opts.tabs || []).map(t => [t.id, t.label])
  ].filter(Boolean);

  function draw() {
    if (!root) return;
    const bar = el('div', { class: 'wstabs', role: 'tablist' }, tabList().map(([id, label]) =>
      el('button', { role: 'tab', 'aria-selected': String(tab === id), class: tab === id ? 'on' : '', onclick: () => { tab = id; draw(); if (id === 'terminal') term.input.focus(); } }, label)));
    body = el('div', { class: 'wsbody' });
    if (tab === 'browser') body.append(browserView());
    else if (tab === 'mail') body.append(mailView());
    else if (tab === 'terminal') body.append(termView());
    else if (tab === 'files') body.append(filesView());
    else { const t = (opts.tabs || []).find(x => x.id === tab); if (t) body.append(t.render(ws)); }
    root.replaceChildren(bar, body);
  }

  // ------------------------------------------------------------------ browser
  function pageAt(url) {
    const P = D.site.pages, u = url.replace(/#.*$/, '');
    return P[u] || P[u.replace(/\/$/, '')] || P[u + '/'] || null;
  }
  function resolve(href, base) { try { return new URL(href, base).href; } catch { return href; } }
  function navigate(url, push = true) {
    if (push && page.url) back.push(page.url);
    page = { url, source: false };
    ctx.log('view ' + url);
    draw();
  }
  function browserView() {
    const addr = el('input', { type: 'text', value: page.url, 'aria-label': 'Address', spellcheck: 'false' });
    addr.addEventListener('keydown', e => { if (e.key === 'Enter') navigate(fixUrl(addr.value)); });
    const p = pageAt(page.url);
    const bar = el('div', { class: 'addr' },
      el('button', { class: 'btn ghost small', disabled: !back.length, onclick: () => { const u = back.pop(); if (u) navigate(u, false); }, 'aria-label': 'Back' }, '←'),
      addr,
      el('button', { class: 'btn ghost small', onclick: () => navigate(fixUrl(addr.value)) }, 'Go'),
      el('button', { class: 'btn ghost small', disabled: !p, onclick: () => { page.source = !page.source; if (page.source) ctx.log('view-source ' + page.url); draw(); } }, page.source ? 'Show page' : 'View source'));
    const marks = el('div', { class: 'marks' }, (D.site.bookmarks || []).map(([label, u]) => el('button', { class: 'linkish', onclick: () => navigate(u) }, label)));
    let view;
    if (!p) view = el('div', { class: 'page404' }, el('h3', {}, 'Server not found'), el('p', {}, 'This lab browser only reaches the sites in your scenario. Check the address.'));
    else if (page.source) view = el('pre', { class: 'source' }, p.html);
    else {
      view = el('iframe', { class: 'page', sandbox: 'allow-same-origin allow-forms', title: p.title || page.url });
      view.srcdoc = p.html;
      view.addEventListener('load', () => wirePage(view, page.url));
    }
    return el('div', { class: 'browser' }, bar, marks, view);
  }
  function fixUrl(v) { v = v.trim(); return /^[a-z]+:\/\//i.test(v) ? v : 'https://' + v; }
  function wirePage(frame, base) {
    const doc = frame.contentDocument; if (!doc) return;
    doc.addEventListener('click', e => {
      const a = e.target.closest('a[href]'); if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (/^mailto:/i.test(href)) return;
      navigate(resolve(href, base));
    });
    doc.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target, name = f.getAttribute('data-form') || 'form';
      const fields = Object.fromEntries(new FormData(f).entries());
      ctx.log('form ' + name);
      const msg = opts.onForm ? opts.onForm(name, fields, ws) : '';
      const note = doc.createElement('p'); note.className = 'formmsg'; note.textContent = msg || 'Submitted.';
      f.replaceWith(note);
    });
  }

  // ------------------------------------------------------------------ mail
  function mails() { return (D.mail || []).filter(m => !m.after || revealed[m.after]); }
  function mailView() {
    const folders = [...new Set((D.mail || []).map(m => m.folder || 'Inbox'))];
    const list = mails().filter(m => (m.folder || 'Inbox') === folder);
    const sel = list.find(m => m.id === mailSel) || null;
    const side = el('div', { class: 'mlist' },
      folders.length > 1 ? el('div', { class: 'folders' }, folders.map(f => el('button', { class: 'linkish' + (f === folder ? ' on' : ''), onclick: () => { folder = f; mailSel = null; draw(); } }, f))) : null,
      list.length ? list.map(m => el('button', { class: 'mrow' + (m.id === mailSel ? ' on' : ''), onclick: () => { mailSel = m.id; mailRaw = false; ctx.log('mail open ' + m.id); draw(); } },
        el('b', {}, m.fromName || m.from), el('span', {}, m.subject), el('small', {}, m.date))) : el('p', { class: 'fine' }, 'No messages.'));
    let view = el('div', { class: 'mview fine' }, 'Select a message.');
    if (sel) {
      const head = el('div', { class: 'mhead' },
        el('div', {}, el('b', {}, sel.subject)),
        el('div', { class: 'fine' }, 'From: ' + (sel.fromName ? sel.fromName + ' <' + sel.from + '>' : sel.from)),
        el('div', { class: 'fine' }, 'To: ' + sel.to + '   Date: ' + sel.date),
        el('div', { class: 'row' }, el('button', { class: 'btn ghost small', onclick: () => { mailRaw = !mailRaw; if (mailRaw) ctx.log('mail original ' + sel.id); draw(); } }, mailRaw ? 'Show message' : 'Show original (headers)')));
      let content;
      if (mailRaw) content = el('pre', { class: 'source' }, sel.raw);
      else {
        content = el('iframe', { class: 'page mailbody', sandbox: 'allow-same-origin', title: 'Message' });
        content.srcdoc = '<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 system-ui,sans-serif;margin:14px;color:#1a2230}a{color:#1a5fb4}</style>' + sel.html;
        const hover = el('p', { class: 'linkto fine' }, 'Point at or click a link to see where it really goes.');
        content.addEventListener('load', () => {
          const doc = content.contentDocument; if (!doc) return;
          const show = a => { hover.textContent = 'This link goes to: ' + a.getAttribute('href'); };
          doc.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a) { e.preventDefault(); show(a); ctx.log('mail link ' + sel.id); } });
          doc.addEventListener('mouseover', e => { const a = e.target.closest('a[href]'); if (a) show(a); });
        });
        view = el('div', { class: 'mview' }, head, content, hover);
        return el('div', { class: 'mail' }, side, view);
      }
      view = el('div', { class: 'mview' }, head, content);
    }
    return el('div', { class: 'mail' }, side, view);
  }

  // ------------------------------------------------------------------ files
  function filesView() {
    const F = ws.files(), names = Object.keys(F).sort();
    const list = el('div', { class: 'mlist' }, names.map(n => el('button', { class: 'mrow' + (n === fileSel ? ' on' : ''), onclick: () => { fileSel = n; ctx.log('open file ' + n); draw(); } }, el('span', { class: 'mono' }, n))));
    const view = fileSel && F[fileSel] != null ? el('pre', { class: 'source' }, F[fileSel]) : el('p', { class: 'fine mview' }, 'Select a file. You can also read files in the Terminal with cat.');
    return el('div', { class: 'mail' }, list, view);
  }

  // ------------------------------------------------------------------ terminal
  const host = () => (D.host || 'lab') ;
  function termView() {
    if (!term.el) {
      term.el = el('div', { class: 'term', role: 'log', 'aria-label': 'Lab terminal', onclick: () => { if (!window.getSelection().toString()) term.input.focus(); } });
      term.prompt = el('span', { class: 'p' });
      term.input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Command line' });
      term.el.append(el('span', { class: 'dim' }, (D.motd || 'Lab terminal.') + ' Type help to see the commands.\n'), el('div', { class: 'line' }, term.prompt, term.input));
      term.prompt.textContent = ctx.S.login + '@' + host() + ':~$ ';
      term.input.addEventListener('keydown', onKey);
    }
    return el('div', { class: 'termwrap2' }, term.el);
  }
  function out(text, cls) {
    term.el.insertBefore(el('span', cls ? { class: cls } : {}, text), term.el.lastChild);
    term.el.scrollTop = term.el.scrollHeight;
  }
  async function onKey(e) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); const h = term.history; if (!h.length) return;
      term.hi = e.key === 'ArrowUp' ? (term.hi < 0 ? h.length - 1 : Math.max(0, term.hi - 1)) : (term.hi < 0 ? -1 : term.hi + 1);
      if (term.hi >= h.length) term.hi = -1;
      term.input.value = term.hi < 0 ? '' : h[term.hi]; return;
    }
    if (e.key === 'Tab') {
      e.preventDefault(); const v = term.input.value, m = /(\S*)$/.exec(v), part = m[1];
      const hits = Object.keys(ws.files()).filter(n => n.startsWith(part));
      if (hits.length === 1) term.input.value = v.slice(0, v.length - part.length) + hits[0]; else if (hits.length > 1) out(hits.join('  ') + '\n', 'dim');
      return;
    }
    if (e.key !== 'Enter' || term.busy) return;
    e.preventDefault();
    const v = term.input.value; term.input.value = ''; term.hi = -1;
    out(term.prompt.textContent, 'p'); out(v + '\n');
    const line = v.trim(); if (!line) return;
    term.history.push(line); ctx.log(line);
    term.busy = true; term.prompt.textContent = '';
    try { await run(line); } catch (err) { out(String(err.message || err) + '\n', 'err'); }
    term.busy = false; term.prompt.textContent = ctx.S.login + '@' + host() + ':~$ '; term.input.focus();
  }
  function words(line) { return (line.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(w => w.replace(/^["']|["']$/g, '')); }
  function file(name) { const F = ws.files(); if (F[name] == null) throw new Error(name + ': No such file or directory'); return F[name]; }
  const io = { out: t => out(t), err: t => out(t, 'err'), dim: t => out(t, 'dim'), file, files: () => ws.files(), ws };
  const BUILTIN = {
    help: () => out('Commands: ls, cat FILE, head [-n N] FILE, tail [-n N] FILE, grep [-i] TEXT FILE, wc -l FILE, history, clear' +
      (D.help ? '\n' + D.help : '') + '\n'),
    ls: () => out(Object.keys(ws.files()).sort().join('  ') + '\n'),
    cat: a => a.forEach(n => out(file(n).replace(/\n?$/, '\n'))),
    head: a => { const n = a[0] === '-n' ? +a[1] : 10; const f = a[a[0] === '-n' ? 2 : 0]; out(file(f).split('\n').slice(0, n).join('\n') + '\n'); },
    tail: a => { const n = a[0] === '-n' ? +a[1] : 10; const f = a[a[0] === '-n' ? 2 : 0]; out(file(f).replace(/\n$/, '').split('\n').slice(-n).join('\n') + '\n'); },
    grep: a => {
      const i = a[0] === '-i'; if (i) a = a.slice(1);
      const [pat, ...fs] = a; if (!pat || !fs.length) throw new Error('usage: grep [-i] TEXT FILE');
      for (const f of fs) for (const l of file(f).split('\n')) if ((i ? l.toLowerCase().includes(pat.toLowerCase()) : l.includes(pat))) out((fs.length > 1 ? f + ':' : '') + l + '\n');
    },
    wc: a => { const f = a[a.length - 1]; out(file(f).replace(/\n$/, '').split('\n').length + ' ' + f + '\n'); },
    history: () => out(term.history.map((h, i) => String(i + 1).padStart(4) + '  ' + h).join('\n') + '\n'),
    clear: () => { while (term.el.childNodes.length > 1) term.el.removeChild(term.el.firstChild); },
    echo: a => out(a.join(' ') + '\n')
  };
  async function run(line) {
    if (/[|>]/.test(line) && !/^echo\b/.test(line)) { out('Pipes and redirection are not available in this lab terminal. Run one command at a time.\n', 'dim'); }
    const w = words(line.split('|')[0]), cmd = w[0], args = w.slice(1);
    for (const o of D.outputs || []) {
      if (new RegExp(o.re, 'i').test(line.trim())) { if (o.delay) await new Promise(r => setTimeout(r, o.delay)); out(o.out.replace(/\n?$/, '\n')); return; }
    }
    if (opts.commands && opts.commands[cmd]) return opts.commands[cmd](args, io, line);
    if (BUILTIN[cmd]) return BUILTIN[cmd](args);
    const hint = (D.usage || {})[cmd];
    if (hint) { out(hint.replace(/\n?$/, '\n'), 'dim'); return; }
    throw new Error(cmd + ': command not found (type help)');
  }

  return ws;
}
