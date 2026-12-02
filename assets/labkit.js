// Shared page frame for the ISC 3423 browser labs: personal link, attestation, checkpoint panel,
// check-in, completion code, activity log and Section 3. Each lab supplies its steps and a workspace.
// This file holds no answers. Every answer is checked by the lab service.
import { api, deviceSignals, publicIp, readToken, el, attestationForm, trackingBanner, agentNotice, watchInput, inputSignals } from './common.js';

export { el };

/** `code` and **bold** only; everything else is text. */
export function md(s) {
  const out = []; const re = /`([^`]+)`|\*\*([^*]+)\*\*/g; let i = 0, m;
  while ((m = re.exec(s))) { if (m.index > i) out.push(s.slice(i, m.index)); out.push(m[1] != null ? el('code', {}, m[1]) : el('b', {}, m[2])); i = re.lastIndex; }
  if (i < s.length) out.push(s.slice(i));
  return out;
}
export function when(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }

/**
 * runLab({ lab, steps, sections, section3, report, workspace })
 *   steps:    [{ id, sec, title, kind: 'text'|'checkin'|'config', placeholder, text: S => [string | {code}] }]
 *   sections: [{ n, title, pts }]  (use n 1.5 for the check-in row)
 *   section3: [{ b, t }]           written questions shown at the bottom
 *   workspace: { init(ctx), element(), update?(S), answer?(stepId) }
 * ctx gives the workspace: S (state from the service), log(line) for activity, token, lab.
 */
export function runLab(cfg) {
  const LAB = cfg.lab, token = readToken(), app = document.getElementById('app');
  let S = null, sid = '', device = null, ip = '', openStep = null, pending = [], lastSent = Date.now(), wsEl = null;
  const ctx = {
    lab: LAB, token,
    get S() { return S; },
    log(line) { pending.push(String(line).slice(0, 300)); },
    save(key, v) { try { localStorage.setItem('isc-lab' + LAB + ':' + key + ':' + token, JSON.stringify(v)); } catch { /* storage blocked */ } },
    load(key) { try { return JSON.parse(localStorage.getItem('isc-lab' + LAB + ':' + key + ':' + token) || 'null'); } catch { return null; } },
    rerender: () => render()
  };

  document.getElementById('banner').append(trackingBanner());
  boot().catch(e => fatal(e.message));

  function fatal(msg) {
    app.replaceChildren(el('section', { class: 'card attest' }, el('h1', {}, 'This lab cannot open'), el('p', {}, msg),
      el('p', { class: 'fine' }, 'Use the personal link in the comment on your own Lab ' + LAB + ' assignment in Canvas. If it still fails, message your instructor in Canvas.')));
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
    await cfg.workspace.init(ctx);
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

  const done = id => id === 'K' ? S.checkin : !!S.passed[id];

  function render() {
    const left = el('div', { class: 'steps-col' });
    if (S.completion) left.append(completionCard());
    if (!openStep || done(openStep)) openStep = (cfg.steps.find(s => !done(s.id)) || {}).id || null;
    for (const sec of cfg.sections) {
      const steps = cfg.steps.filter(s => s.sec === sec.n);
      const got = steps.filter(s => s.id !== 'K' && done(s.id)).reduce((a, s) => a + (S.points[s.id] || 0), 0);
      left.append(el('div', { class: 'sechead' }, el('h2', {}, sec.title),
        sec.pts ? el('span', {}, got + ' of ' + sec.pts + ' points') : el('span', {}, S.checkin ? 'done' : 'required before Section 2')));
      const list = el('div', { class: 'steps' });
      steps.forEach(s => list.append(stepCard(s)));
      left.append(list);
    }
    left.append(section3());
    if (!wsEl) wsEl = cfg.workspace.element();
    if (cfg.workspace.update) cfg.workspace.update(S);
    app.replaceChildren(el('div', { class: 'layout' + (cfg.wide ? ' wide' : '') }, left, el('div', { class: 'wswrap' }, wsEl)));
  }

  function stepCard(s) {
    const label = s.id === 'K' ? 'K' : String(s.id.slice(1));
    const locked = s.sec === 2 && !S.checkin;
    const isOpen = openStep === s.id;
    const state = done(s.id) ? el('span', { class: 'pill ok' }, s.id === 'K' ? 'Done' : 'Verified')
      : locked ? el('span', { class: 'pill lock' }, 'Needs check-in') : el('span', { class: 'pill idle' }, s.id === 'K' ? 'Required' : (S.points[s.id] || 10) + ' pts');
    const card = el('div', { class: 'step' + (done(s.id) ? ' done' : '') + (isOpen ? ' open' : ''), 'data-step': s.id });
    card.append(el('button', { 'aria-expanded': String(isOpen), onclick: () => { openStep = isOpen ? '' : s.id; render(); } },
      el('span', { class: 'num' }, label), el('span', {}, s.title), state));
    if (isOpen) card.append(stepBody(s, locked));
    return card;
  }

  function stepBody(s, locked) {
    const body = el('div', { class: 'body' });
    for (const t of s.text(S)) body.append(typeof t === 'string' ? el('p', {}, md(t)) : el('p', {}, el('code', {}, t.code)));
    if (done(s.id)) { body.append(el('p', { class: 'result ok' }, 'Verified ' + when(S.passed[s.id] || ''))); return body; }
    if (locked) { body.append(el('p', { class: 'result bad' }, 'Enter your check-in code first.')); return body; }
    const res = el('div', { role: 'status' });
    const ans = el('div', { class: 'ans' });
    const btn = el('button', { class: 'btn' }, s.id === 'K' ? 'Check in' : s.kind === 'config' ? 'Check my configuration' : 'Check answer');
    let get;
    if (s.kind === 'config') {
      ans.append(el('div', { class: 'row' }, btn));
      get = () => cfg.workspace.answer(s.id);
    } else {
      const inp = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: s.placeholder || (s.kind === 'checkin' ? 'ABC-123' : 'your answer'), 'aria-label': s.title });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
      ans.append(el('div', { class: 'row' }, inp, btn));
      get = () => inp.value;
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true; res.replaceChildren(el('p', { class: 'fine' }, 'Checking...'));
      try {
        const a = await get();
        if (!a) throw new Error('Enter your answer first.');
        const cmds = pending.splice(0);
        let r;
        try {
          r = s.id === 'K' ? await api({ action: 'checkin', lab: LAB, t: token, sid, code: a, cmds, auto: inputSignals() })
            : await api({ action: 'check', lab: LAB, t: token, sid, step: s.id, answer: a, cmds, auto: inputSignals() });
        } catch (e) { pending.unshift(...cmds); throw e; }
        if (s.id === 'K') { if (r.ok) S.checkin = true; }
        else if (r.state) { S = Object.assign(S, r.state); }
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
    const card = document.querySelector('.step[data-step="' + id + '"]');
    if (card) card.after(el('p', { class: 'result ok', role: 'status' }, msg));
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
      el('ol', {}, cfg.section3.map(q => el('li', {}, el('b', {}, q.b + ' '), md(q.t)))),
      el('p', { class: 'fine' }, cfg.report || ('Your PDF report: put the completion code on page 1, then write one continuous narrative with a short introduction, each checkpoint with its screenshot beneath the paragraph that describes it, your Section 3 answers, and a personal conclusion about what you learned. No section headings or appendices. If any tool touched your writing, disclose it in both your report and your Canvas submission comment. Upload it to the Lab ' + LAB + ' assignment in Canvas.')));
  }
}
