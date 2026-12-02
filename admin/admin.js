// Instructor dashboard. Holds no data: everything is fetched from the lab service with the admin key,
// which arrives in the link fragment (never sent to this site) and is kept only for this tab.
import { api, el } from '../assets/common.js';

const m = /[#&]key=([A-Za-z0-9_-]+)/.exec(location.hash);
if (m) { sessionStorage.setItem('lab-admin-key', m[1]); history.replaceState(null, '', location.pathname); }
const key = sessionStorage.getItem('lab-admin-key');
const $ = id => document.getElementById(id);
let data = null, selected = null;

const fmt = iso => { const d = new Date(iso); return iso && !isNaN(d) ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
const mins = s => s == null ? '' : (s / 60).toFixed(1) + 'm';

async function load() {
  if (!key) { $('rows').replaceChildren(el('tr', {}, el('td', { colspan: 7 }, 'Open this page with the dashboard link from the grading app.'))); return; }
  $('msg').textContent = 'Loading...';
  try {
    data = await api({ action: 'admin.results', lab: $('lab').value, key });
    $('msg').textContent = '';
    $('gen').textContent = data.title + ' | updated ' + fmt(data.generatedAt);
    draw();
  } catch (e) { $('msg').textContent = e.message; }
}

function draw() {
  const list = data.students.filter(s => $('showTest').checked || !s.test);
  const c = k => list.filter(s => s.status === k).length;
  $('stats').replaceChildren(
    el('span', {}, 'Students ', el('b', {}, list.length)), el('span', {}, 'Finished ', el('b', {}, c('finished'))),
    el('span', {}, 'In progress ', el('b', {}, c('in progress'))), el('span', {}, 'Not started ', el('b', {}, c('not started'))),
    el('span', {}, 'Flagged ', el('b', {}, list.filter(s => s.flags.length).length)));
  $('rows').replaceChildren(...list.map(s => {
    const pill = s.flags.length ? el('span', { class: 'pill lock' }, 'Held') : s.status === 'finished' ? el('span', { class: 'pill ok' }, 'Finished')
      : el('span', { class: 'pill idle' }, s.status === 'in progress' ? 'In progress' : 'Not started');
    const tr = el('tr', { class: selected === s.uid ? 'sel' : '', onclick: () => detail(s) },
      el('td', {}, el('b', {}, s.name), el('div', { class: 'fine' }, s.login + (s.section ? ' | ' + s.section : '') + (s.test ? ' | TEST' : ''))),
      el('td', {}, pill), el('td', { class: 'mono' }, s.passed + '/' + s.of),
      el('td', { class: 'mono' }, s.score + '/' + s.max),
      el('td', { class: 'mono' }, mins(s.sections['1'] && s.sections['1'].seconds) + ' / ' + mins(s.sections['2'] && s.sections['2'].seconds)),
      el('td', {}, fmt(s.lastActivity) || 'never opened'),
      el('td', {}, el('div', { class: 'flags' }, s.flags.length ? s.flags.map(f => el('span', { class: 'flag ' + f.severity }, f.type.replace(/_/g, ' ').toLowerCase())) : 'none')));
    return tr;
  }));
}

async function detail(s) {
  selected = s.uid; draw();
  const box = $('detail'); box.hidden = false;
  box.replaceChildren(el('h2', {}, s.name + ' | ' + s.login), el('p', { class: 'fine' }, 'Loading timeline...'));
  const t = await api({ action: 'admin.timeline', lab: data.lab, uid: s.uid, key });
  box.replaceChildren(
    el('h2', {}, s.name + ' | ' + s.login),
    el('p', {}, 'Completion code: ', el('b', { class: 'mono' }, s.completionCode || 'not issued'), ' | check-in: ', s.checkinAt ? fmt(s.checkinAt) : 'not yet',
      ' | sessions: ', String(s.sessions), (s.keyFingerprint ? ' | key: ' : ''), s.keyFingerprint ? el('span', { class: 'mono' }, s.keyFingerprint) : ''),
    s.flags.length ? el('div', { class: 'flags' }, s.flags.map(f => el('div', { class: 'flag ' + f.severity }, el('b', {}, f.type.replace(/_/g, ' ') + ': '), f.text + (f.at ? ' (' + fmt(f.at) + ')' : '')))) : el('p', {}, 'No flags.'),
    el('h3', {}, 'Sessions'),
    el('div', { class: 'timeline' }, t.sessions.map(x => el('div', {}, el('time', {}, fmt(x.at)), el('span', {}, 'device ' + x.dev), el('span', {}, x.utsa ? 'UTSA' : ''), el('span', {}, x.browser + ' | ' + x.net)))),
    el('h3', {}, 'Activity'),
    el('div', { class: 'timeline' }, t.events.map(e => el('div', {}, el('time', {}, fmt(e.at)), el('span', {}, e.type + (e.step ? ' ' + e.step : '')),
      el('span', { class: e.ok === true ? 'good' : e.ok === false ? 'bad' : '' }, e.ok === true ? 'ok' : e.ok === false ? 'no' : ''), el('span', {}, e.detail)))));
}

$('reload').addEventListener('click', load);
$('showTest').addEventListener('change', () => data && draw());
$('lab').addEventListener('change', load);
load();
