// Lab 01: Configuring a Virtual Private Network Server.
// A pfSense-style web GUI simulator: Cert Manager, IPsec (Phase 1 and 2), firewall rules and OpenVPN.
// Each checkpoint sends the whole configuration; the lab service checks it against your work order.
import { runLab, el } from '../assets/labkit.js';

let ctx = null, W = null, C = null, root = null, page = 'dash', tab = '', editing = null, notice = '';
const uid = p => p + Math.random().toString(36).slice(2, 8);
const blank = () => ({ cas: [], certs: [], p1: [], p2: [], ovpn: [], rules: { WAN: [], IPsec: [], OpenVPN: [] } });
const save = () => ctx.save('cfg', C);

const ws = {
  async init(c) { ctx = c; W = c.S.data.workOrder; C = c.load('cfg') || blank(); },
  element() { root = el('div', { class: 'ws card pf' }); draw(); return root; },
  answer: () => JSON.stringify(C)
};

// ------------------------------------------------------------------ form builder
function field(f, val) {
  let input; const id = 'f-' + f.k;
  if (f.type === 'select') input = el('select', { name: f.k, id }, f.options.map(([v, l]) => el('option', { value: v, selected: String(val) === String(v) }, l)));
  else if (f.type === 'checks') input = el('div', { class: 'pfchecks', role: 'group', 'aria-label': f.label }, f.options.map(([v, l]) => el('label', {}, el('input', { type: 'checkbox', name: f.k, value: v, checked: (val || []).includes(v) }), ' ' + l)));
  else if (f.type === 'check') input = el('label', {}, el('input', { type: 'checkbox', name: f.k, checked: !!val }), ' ' + (f.text || ''));
  else if (f.type === 'net') {
    const [a, m] = String(val || '').split('/');
    input = el('div', { class: 'row' }, el('input', { type: 'text', name: f.k + '__a', id, value: a || '', placeholder: '10.0.0.0', spellcheck: 'false' }),
      el('span', {}, '/'), el('select', { name: f.k + '__m', 'aria-label': f.label + ' mask', style: 'flex:0 0 80px' }, [32, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 16, 8].map(n => el('option', { value: n, selected: String(m || 24) === String(n) }, String(n)))));
  } else input = el('input', { type: f.type || 'text', name: f.k, id, value: val == null ? '' : val, placeholder: f.ph || '', spellcheck: 'false', autocomplete: 'off' });
  return el('div', { class: 'pfrow' + (f.hide ? ' hidden' : ''), 'data-k': f.k }, el('label', f.type === 'checks' || f.type === 'check' ? {} : { for: id }, f.label), el('div', {}, input, f.help ? el('div', { class: 'fine' }, f.help) : null, f.extra ? f.extra() : null));
}
function readForm(form, fields) {
  const o = {};
  for (const f of fields) {
    if (f.type === 'checks') o[f.k] = [...form.querySelectorAll('input[name="' + f.k + '"]:checked')].map(x => x.value);
    else if (f.type === 'check') o[f.k] = form.querySelector('input[name="' + f.k + '"]').checked;
    else if (f.type === 'net') { const a = form.querySelector('[name="' + f.k + '__a"]').value.trim(), m = form.querySelector('[name="' + f.k + '__m"]').value; o[f.k] = a ? a + '/' + m : ''; }
    else o[f.k] = form.querySelector('[name="' + f.k + '"]').value.trim();
  }
  return o;
}
function editor(title, fields, obj, onSave, onCancel, onChange) {
  const form = el('form', { class: 'pfform' }, el('h3', {}, title), fields.map(f => field(f, obj[f.k])),
    el('div', { class: 'row' }, el('button', { class: 'btn small', type: 'submit' }, 'Save'), el('button', { class: 'btn ghost small', type: 'button', onclick: onCancel }, 'Cancel')),
    el('p', { class: 'error', role: 'alert' }));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const v = readForm(form, fields);
    const err = onSave(Object.assign({}, obj, v));
    if (err) form.querySelector('.error').textContent = err;
  });
  if (onChange) { form.addEventListener('change', () => onChange(form)); setTimeout(() => onChange(form)); }
  return form;
}
const show = (form, k, on) => { const r = form.querySelector('[data-k="' + k + '"]'); if (r) r.classList.toggle('hidden', !on); };
function listTable(heads, rows) {
  return el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map(h => el('th', {}, h)))), el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', { colspan: heads.length, class: 'fine' }, 'None configured.')))));
}
const act = (label, fn) => el('button', { class: 'btn ghost small', type: 'button', onclick: fn }, label);
function done(msg, log) { notice = msg; editing = null; save(); if (log) ctx.log(log); draw(); }
function remove(list, item, what) { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); done(what + ' deleted.', 'gui delete ' + what.toLowerCase()); }

// ------------------------------------------------------------------ pages
const NAV = [['dash', 'Dashboard'], ['certs', 'System / Cert Manager'], ['rules', 'Firewall / Rules'], ['ipsec', 'VPN / IPsec'], ['ovpn', 'VPN / OpenVPN']];
function draw() {
  if (!root) return;
  const nav = el('div', { class: 'pfnav' }, el('b', {}, 'pf', el('span', {}, 'Sim')), NAV.map(([id, label]) =>
    el('button', { class: page === id ? 'on' : '', onclick: () => { page = id; tab = ''; editing = null; notice = ''; ctx.log('gui view ' + id); draw(); } }, label)));
  const body = el('div', { class: 'pfbody' });
  if (notice) body.append(el('div', { class: 'pfnote', role: 'status' }, notice));
  ({ dash, certs, rules, ipsec, ovpn })[page](body);
  root.replaceChildren(nav, body);
}

function dash(b) {
  b.append(el('h2', {}, 'Work order: ' + W.org),
    el('p', {}, 'You administer the HQ firewall (pfSense-style simulator). Build a site-to-site IPsec tunnel to the branch office and an OpenVPN server for remote staff, using exactly these values:'),
    el('table', { class: 'pfwo' }, el('tbody', {}, [
      ['HQ firewall WAN address', W.wan], ['HQ LAN network', W.lan], ['Branch firewall (remote gateway)', W.remoteGw], ['Branch LAN network', W.remote],
      ['OpenVPN tunnel network', W.tunnel], ['Certificate authority Common Name', W.ca], ['Server certificate Common Name', W.serverCn], ['Remote user certificate Common Name', W.userCn]
    ].map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', { class: 'mono' }, v))))),
    el('p', { class: 'fine' }, 'Your configuration is saved in this browser as you work. Each checkpoint sends it to the lab service to be checked.'),
    el('div', { class: 'row' }, act('Erase my configuration and start over', () => { if (confirm('Erase your whole lab configuration?')) { C = blank(); done('Configuration erased.', 'gui reset'); } })));
}

const KEYLENS = [['1024', '1024'], ['2048', '2048'], ['3072', '3072'], ['4096', '4096']];
const DIGESTS = [['sha1', 'sha1'], ['sha224', 'sha224'], ['sha256', 'sha256'], ['sha384', 'sha384'], ['sha512', 'sha512']];
function certs(b) {
  const t = tab || 'cas';
  b.append(el('div', { class: 'pftabs' }, [['cas', 'CAs'], ['certs', 'Certificates']].map(([id, l]) => el('button', { class: t === id ? 'on' : '', onclick: () => { tab = id; editing = null; notice = ''; draw(); } }, l))));
  if (t === 'cas') {
    if (editing) {
      const f = [
        { k: 'descr', label: 'Descriptive name' },
        { k: 'method', label: 'Method', type: 'select', options: [['internal', 'Create an internal Certificate Authority'], ['import', 'Import an existing Certificate Authority'], ['intermediate', 'Create an intermediate Certificate Authority']] },
        { k: 'keytype', label: 'Key type', type: 'select', options: [['RSA', 'RSA'], ['ECDSA', 'ECDSA']] },
        { k: 'keylen', label: 'Key length (bits)', type: 'select', options: KEYLENS },
        { k: 'digest', label: 'Digest Algorithm', type: 'select', options: DIGESTS, help: 'The digest method used when the CA signs certificates.' },
        { k: 'lifetime', label: 'Lifetime (days)', type: 'number' },
        { k: 'cn', label: 'Common Name', ph: 'internal-ca' },
        { k: 'country', label: 'Country Code', ph: 'US' }, { k: 'state', label: 'State or Province', ph: 'Texas' }, { k: 'city', label: 'City', ph: 'San Antonio' }, { k: 'org', label: 'Organization', ph: 'Rio Bravo Outfitters' }
      ];
      b.append(editor(editing.id ? 'Edit Certificate Authority' : 'Add a new Certificate Authority', f, editing, o => {
        if (!o.descr || !o.cn) return 'Descriptive name and Common Name are required.';
        if (editing.id) Object.assign(editing, o); else C.cas.push(Object.assign(o, { id: uid('ca') }));
        done('Certificate authority ' + o.descr + ' saved.', 'gui save ca cn=' + o.cn + ' ' + o.keytype + o.keylen + ' ' + o.digest);
      }, () => { editing = null; draw(); }));
      return;
    }
    b.append(listTable(['Name', 'Internal', 'Issuer', 'Distinguished Name', 'Key', 'Actions'], C.cas.map(ca => el('tr', {},
      el('td', {}, ca.descr), el('td', {}, ca.method === 'internal' ? 'yes' : 'no'), el('td', {}, 'self-signed'), el('td', { class: 'mono' }, 'CN=' + ca.cn + (ca.org ? ', O=' + ca.org : '')), el('td', {}, ca.keytype + ' ' + ca.keylen + ', ' + ca.digest),
      el('td', {}, act('Edit', () => { editing = ca; draw(); }), act('Delete', () => remove(C.cas, ca, 'CA')))))),
      el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => { editing = { method: 'internal', keytype: 'RSA', keylen: '2048', digest: 'sha256', lifetime: 3650, country: 'US' }; draw(); } }, '+ Add')));
  } else {
    if (editing) {
      const f = [
        { k: 'method', label: 'Method', type: 'select', options: [['internal', 'Create an internal Certificate'], ['import', 'Import an existing Certificate'], ['csr', 'Create a Certificate Signing Request']] },
        { k: 'descr', label: 'Descriptive name' },
        { k: 'caref', label: 'Certificate authority', type: 'select', options: C.cas.length ? C.cas.map(ca => [ca.id, ca.descr]) : [['', 'No CA defined: add one first']] },
        { k: 'keytype', label: 'Key type', type: 'select', options: [['RSA', 'RSA'], ['ECDSA', 'ECDSA']] },
        { k: 'keylen', label: 'Key length (bits)', type: 'select', options: KEYLENS },
        { k: 'digest', label: 'Digest Algorithm', type: 'select', options: DIGESTS },
        { k: 'lifetime', label: 'Lifetime (days)', type: 'number' },
        { k: 'cn', label: 'Common Name', ph: 'www.example.com' },
        { k: 'type', label: 'Certificate Type', type: 'select', options: [['user', 'User Certificate'], ['server', 'Server Certificate']], help: 'Server certificates are for the VPN server itself; user certificates identify one remote user.' },
        { k: 'san', label: 'Alternative Names (optional)', ph: 'FQDN or IP' }
      ];
      b.append(editor(editing.id ? 'Edit Certificate' : 'Add/Sign a New Certificate', f, editing, o => {
        if (!o.descr || !o.cn) return 'Descriptive name and Common Name are required.';
        if (!o.caref) return 'Choose the certificate authority that signs it.';
        if (editing.id) Object.assign(editing, o); else C.certs.push(Object.assign(o, { id: uid('cert') }));
        done('Certificate ' + o.descr + ' saved.', 'gui save cert ' + o.type + ' cn=' + o.cn);
      }, () => { editing = null; draw(); }));
      return;
    }
    const caName = id => (C.cas.find(c => c.id === id) || {}).descr || '(missing CA)';
    b.append(listTable(['Name', 'Issuer', 'Distinguished Name', 'Type', 'Key', 'Actions'], C.certs.map(c => el('tr', {},
      el('td', {}, c.descr), el('td', {}, caName(c.caref)), el('td', { class: 'mono' }, 'CN=' + c.cn), el('td', {}, c.type === 'server' ? 'Server' : 'User'), el('td', {}, c.keytype + ' ' + c.keylen + ', ' + c.digest),
      el('td', {}, act('Edit', () => { editing = c; draw(); }), act('Delete', () => remove(C.certs, c, 'Certificate')))))),
      el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => { editing = { method: 'internal', caref: (C.cas[0] || {}).id || '', keytype: 'RSA', keylen: '2048', digest: 'sha256', lifetime: 398, type: 'user' }; draw(); } }, '+ Add/Sign')));
  }
}

const IFACES = [['WAN', 'WAN'], ['IPsec', 'IPsec'], ['OpenVPN', 'OpenVPN']];
const ADDR = [['any', 'any'], ['single', 'Single host or alias'], ['network', 'Network'], ['wanaddr', 'WAN address'], ['lan', 'LAN net']];
function addrText(t, v) { return { any: '*', single: v, network: v, wanaddr: 'WAN address', lan: 'LAN net' }[t] || '*'; }
function rules(b) {
  const t = tab || 'WAN';
  b.append(el('div', { class: 'pftabs' }, IFACES.map(([id, l]) => el('button', { class: t === id ? 'on' : '', onclick: () => { tab = id; editing = null; notice = ''; draw(); } }, l))));
  const list = C.rules[t];
  if (editing) {
    const f = [
      { k: 'action', label: 'Action', type: 'select', options: [['pass', 'Pass'], ['block', 'Block'], ['reject', 'Reject']] },
      { k: 'proto', label: 'Protocol', type: 'select', options: [['any', 'Any'], ['tcp', 'TCP'], ['udp', 'UDP'], ['tcpudp', 'TCP/UDP'], ['icmp', 'ICMP'], ['esp', 'ESP'], ['ah', 'AH']] },
      { k: 'srcType', label: 'Source', type: 'select', options: ADDR },
      { k: 'src', label: 'Source address', ph: '192.0.2.10', help: 'For Network, include the mask, for example 10.1.2.0/24.' },
      { k: 'dstType', label: 'Destination', type: 'select', options: ADDR },
      { k: 'dst', label: 'Destination address', ph: '10.1.2.0/24' },
      { k: 'dport', label: 'Destination port', ph: 'for example 500', help: 'Only for TCP or UDP.' },
      { k: 'descr', label: 'Description' }
    ];
    b.append(editor((editing.id ? 'Edit' : 'Add') + ' firewall rule (' + t + ')', f, editing, o => {
      if ((o.srcType === 'single' || o.srcType === 'network') && !o.src) return 'Enter the source address.';
      if ((o.dstType === 'single' || o.dstType === 'network') && !o.dst) return 'Enter the destination address.';
      if (/^(tcp|udp|tcpudp)$/.test(o.proto) && o.dport && !/^\d{1,5}(-\d{1,5})?$/.test(o.dport)) return 'Destination port must be a number or a range.';
      if (!/^(tcp|udp|tcpudp)$/.test(o.proto)) o.dport = '';
      if (o.srcType !== 'single' && o.srcType !== 'network') o.src = '';
      if (o.dstType !== 'single' && o.dstType !== 'network') o.dst = '';
      if (editing.id) Object.assign(editing, o); else list.push(Object.assign(o, { id: uid('r') }));
      done('Rule saved on ' + t + '. The changes have been applied.', 'gui save rule ' + t + ' ' + o.action + ' ' + o.proto + ' ' + addrText(o.srcType, o.src) + ' -> ' + addrText(o.dstType, o.dst) + (o.dport ? ':' + o.dport : ''));
    }, () => { editing = null; draw(); }, form => {
      const g = k => form.querySelector('[name="' + k + '"]').value;
      show(form, 'src', /single|network/.test(g('srcType'))); show(form, 'dst', /single|network/.test(g('dstType'))); show(form, 'dport', /^(tcp|udp|tcpudp)$/.test(g('proto')));
    }));
    return;
  }
  b.append(listTable(['Action', 'Protocol', 'Source', 'Destination', 'Port', 'Description', 'Actions'], list.map(x => el('tr', {},
    el('td', {}, x.action === 'pass' ? '✔ pass' : '✖ ' + x.action), el('td', {}, x.proto.toUpperCase()), el('td', { class: 'mono' }, addrText(x.srcType, x.src)), el('td', { class: 'mono' }, addrText(x.dstType, x.dst)),
    el('td', {}, x.dport || '*'), el('td', {}, x.descr), el('td', {}, act('Edit', () => { editing = x; draw(); }), act('Delete', () => remove(list, x, 'Rule')))))),
    el('p', { class: 'fine' }, t === 'WAN' ? 'Anything not passed here is blocked by the default deny rule.' : 'Rules on this tab filter traffic arriving through the ' + t + ' tunnel.'),
    el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => { editing = { action: 'pass', proto: 'tcp', srcType: 'any', dstType: t === 'WAN' ? 'wanaddr' : 'lan' }; draw(); } }, '+ Add rule')));
}

const DH = [['1', '1 (768 bit)'], ['2', '2 (1024 bit)'], ['5', '5 (1536 bit)'], ['14', '14 (2048 bit)'], ['15', '15 (3072 bit)'], ['16', '16 (4096 bit)'], ['19', '19 (nist ecp256)'], ['20', '20 (nist ecp384)'], ['21', '21 (nist ecp521)']];
const HASH = [['md5', 'MD5'], ['sha1', 'SHA1'], ['sha256', 'SHA256'], ['sha384', 'SHA384'], ['sha512', 'SHA512']];
function ipsec(b) {
  if (editing && editing._kind === 'p1') {
    const f = [
      { k: 'descr', label: 'Description' },
      { k: 'iketype', label: 'Key Exchange version', type: 'select', options: [['ikev1', 'IKEv1'], ['ikev2', 'IKEv2'], ['auto', 'Auto']] },
      { k: 'iface', label: 'Interface', type: 'select', options: [['wan', 'WAN'], ['lan', 'LAN']] },
      { k: 'remoteGw', label: 'Remote Gateway', ph: '192.0.2.1', help: 'The public address of the other end of the tunnel.' },
      { k: 'auth', label: 'Authentication Method', type: 'select', options: [['psk', 'Mutual PSK'], ['cert', 'Mutual Certificate']] },
      { k: 'psk', label: 'Pre-Shared Key', help: 'Use a long random key.', extra: () => act('Generate new Pre-Shared Key', e => { const a = new Uint8Array(30); crypto.getRandomValues(a); e.target.closest('.pfrow').querySelector('input').value = btoa(String.fromCharCode(...a)).replace(/[+/=]/g, ''); }) },
      { k: 'enc', label: 'Encryption Algorithm', type: 'select', options: [['aes', 'AES'], ['aes128gcm', 'AES128-GCM'], ['aes256gcm', 'AES256-GCM'], ['3des', '3DES']] },
      { k: 'keylen', label: 'Key length', type: 'select', options: [['128', '128 bits'], ['192', '192 bits'], ['256', '256 bits']] },
      { k: 'hash', label: 'Hash Algorithm', type: 'select', options: HASH },
      { k: 'dh', label: 'DH Group', type: 'select', options: DH },
      { k: 'lifetime', label: 'Life Time (seconds)', type: 'number' },
      { k: 'mobike', label: 'MOBIKE', type: 'check', text: 'Enable MOBIKE (mobility and multihoming)' }
    ];
    b.append(editor('VPN / IPsec / Tunnels / Edit Phase 1', f, editing, o => {
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(o.remoteGw)) return 'Enter the remote gateway as an IPv4 address.';
      if (o.auth === 'psk' && !o.psk) return 'Enter or generate a pre-shared key.';
      delete o._kind;
      if (editing.id) { Object.assign(editing, o); delete editing._kind; } else C.p1.push(Object.assign(o, { id: uid('p1') }));
      done('Phase 1 saved. The changes have been applied.', 'gui save p1 ' + o.iketype + ' gw=' + o.remoteGw + ' ' + o.enc + o.keylen + ' ' + o.hash + ' dh' + o.dh);
    }, () => { editing = null; draw(); }, form => { show(form, 'psk', form.querySelector('[name=auth]').value === 'psk'); show(form, 'keylen', form.querySelector('[name=enc]').value === 'aes'); }));
    return;
  }
  if (editing && editing._kind === 'p2') {
    const f = [
      { k: 'descr', label: 'Description' },
      { k: 'mode', label: 'Mode', type: 'select', options: [['tunnel', 'Tunnel IPv4'], ['transport', 'Transport'], ['vti', 'Routed (VTI)']] },
      { k: 'localType', label: 'Local Network', type: 'select', options: [['lan', 'LAN subnet'], ['network', 'Network']] },
      { k: 'localNet', label: 'Local address', type: 'net' },
      { k: 'remote', label: 'Remote Network', type: 'net', help: 'The branch LAN, for example 10.1.2.0 / 24.' },
      { k: 'proto', label: 'Protocol', type: 'select', options: [['esp', 'ESP'], ['ah', 'AH']], help: 'ESP is encryption, AH is authentication only.' },
      { k: 'enc', label: 'Encryption Algorithms', type: 'checks', options: [['aes128', 'AES 128'], ['aes256', 'AES 256'], ['aes128gcm', 'AES128-GCM'], ['aes256gcm', 'AES256-GCM'], ['3des', '3DES']] },
      { k: 'hash', label: 'Hash Algorithms', type: 'select', options: HASH },
      { k: 'pfs', label: 'PFS key group', type: 'select', options: [['0', 'off'], ...DH] },
      { k: 'lifetime', label: 'Life Time (seconds)', type: 'number' }
    ];
    b.append(editor('VPN / IPsec / Tunnels / Edit Phase 2', f, editing, o => {
      o.local = o.localType === 'lan' ? W.lan : o.localNet;
      if (!o.local || !o.remote) return 'Enter the local and remote networks.';
      if (!o.enc.length) return 'Select at least one encryption algorithm.';
      delete o._kind;
      if (editing.id) { Object.assign(editing, o); delete editing._kind; } else C.p2.push(Object.assign(o, { id: uid('p2') }));
      done('Phase 2 saved. The changes have been applied.', 'gui save p2 ' + o.mode + ' ' + o.local + ' <-> ' + o.remote + ' ' + o.proto + ' ' + o.enc.join('+') + ' pfs' + o.pfs);
    }, () => { editing = null; draw(); }, form => show(form, 'localNet', form.querySelector('[name=localType]').value === 'network')));
    return;
  }
  b.append(el('h3', {}, 'VPN / IPsec / Tunnels'));
  if (!C.p1.length) b.append(el('p', { class: 'fine' }, 'No IPsec tunnels are configured.'));
  for (const p of C.p1) {
    const kids = C.p2.filter(x => x.p1 === p.id);
    b.append(el('div', { class: 'pfp1' },
      el('div', { class: 'row' }, el('b', {}, 'Phase 1: ' + (p.descr || p.remoteGw)), el('span', { class: 'fine mono' }, p.iketype.toUpperCase() + ' ' + p.iface.toUpperCase() + ' -> ' + p.remoteGw + ', ' + (p.enc === 'aes' ? 'AES ' + p.keylen : p.enc.toUpperCase()) + ', ' + p.hash.toUpperCase() + ', DH ' + p.dh),
        act('Edit', () => { editing = Object.assign(p, { _kind: 'p1' }); draw(); }), act('Delete', () => { C.p2 = C.p2.filter(x => x.p1 !== p.id); remove(C.p1, p, 'Phase 1'); })),
      listTable(['Mode', 'Local subnet', 'Remote subnet', 'P2 Protocol', 'Encryption', 'Actions'], kids.map(k => el('tr', {}, el('td', {}, k.mode), el('td', { class: 'mono' }, k.localType === 'lan' ? 'LAN subnet (' + k.local + ')' : k.local), el('td', { class: 'mono' }, k.remote), el('td', {}, k.proto.toUpperCase()), el('td', {}, k.enc.join(', ') + ' / ' + k.hash.toUpperCase() + ' / PFS ' + k.pfs),
        el('td', {}, act('Edit', () => { editing = Object.assign(k, { _kind: 'p2' }); draw(); }), act('Delete', () => remove(C.p2, k, 'Phase 2')))))),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost small', onclick: () => { editing = { _kind: 'p2', p1: p.id, mode: 'tunnel', localType: 'lan', proto: 'esp', enc: ['aes128'], hash: 'sha1', pfs: '0', lifetime: 3600 }; draw(); } }, '+ Add P2'))));
  }
  b.append(el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => { editing = { _kind: 'p1', iketype: 'ikev1', iface: 'wan', auth: 'psk', enc: 'aes', keylen: '128', hash: 'sha1', dh: '2', lifetime: 28800 }; draw(); } }, '+ Add P1')));
}

function ovpn(b) {
  if (editing) {
    const f = [
      { k: 'descr', label: 'Description' },
      { k: 'mode', label: 'Server mode', type: 'select', options: [['p2p_tls', 'Peer to Peer ( SSL/TLS )'], ['p2p_shared', 'Peer to Peer ( Shared Key )'], ['remote_ssl', 'Remote Access ( SSL/TLS )'], ['remote_user', 'Remote Access ( User Auth )'], ['remote_ssl_user', 'Remote Access ( SSL/TLS + User Auth )']] },
      { k: 'proto', label: 'Protocol', type: 'select', options: [['udp4', 'UDP on IPv4 only'], ['tcp4', 'TCP on IPv4 only'], ['udp6', 'UDP on IPv6 only']] },
      { k: 'iface', label: 'Interface', type: 'select', options: [['wan', 'WAN'], ['lan', 'LAN']] },
      { k: 'port', label: 'Local port', type: 'number' },
      { k: 'caref', label: 'Peer Certificate Authority', type: 'select', options: C.cas.length ? C.cas.map(c => [c.id, c.descr]) : [['', 'No CA defined']] },
      { k: 'certref', label: 'Server certificate', type: 'select', options: C.certs.length ? C.certs.map(c => [c.id, c.descr + ' (' + (c.type === 'server' ? 'Server' : 'User') + ')']) : [['', 'No certificates defined']] },
      { k: 'dh', label: 'DH Parameter Length', type: 'select', options: [['1024', '1024 bit'], ['2048', '2048 bit'], ['4096', '4096 bit']] },
      { k: 'ciphers', label: 'Data Encryption Algorithms', type: 'checks', options: [['AES-256-GCM', 'AES-256-GCM'], ['AES-128-GCM', 'AES-128-GCM'], ['CHACHA20-POLY1305', 'CHACHA20-POLY1305'], ['AES-256-CBC', 'AES-256-CBC'], ['BF-CBC', 'BF-CBC']], help: 'The first one checked is preferred.' },
      { k: 'digest', label: 'Auth digest algorithm', type: 'select', options: [['SHA1', 'SHA1 (160-bit)'], ['SHA256', 'SHA256 (256-bit)'], ['SHA512', 'SHA512 (512-bit)']] },
      { k: 'tunnel', label: 'IPv4 Tunnel Network', ph: '10.0.8.0/24', help: 'Clients get addresses from this network (CIDR).' },
      { k: 'local', label: 'IPv4 Local network(s)', ph: '10.0.0.0/24', help: 'Networks clients can reach (CIDR).' }
    ];
    b.append(editor('VPN / OpenVPN / Servers / Edit', f, editing, o => {
      if (!/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(o.tunnel) || !/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(o.local)) return 'Enter the tunnel and local networks in CIDR form, for example 10.0.8.0/24.';
      if (!o.ciphers.length) return 'Select at least one data encryption algorithm.';
      if (editing.id) Object.assign(editing, o); else C.ovpn.push(Object.assign(o, { id: uid('ov') }));
      done('OpenVPN server saved. The changes have been applied.', 'gui save openvpn ' + o.mode + ' ' + o.proto + ':' + o.port + ' ' + o.ciphers.join('+') + ' tun=' + o.tunnel);
    }, () => { editing = null; draw(); }));
    return;
  }
  const cn = id => (C.certs.find(c => c.id === id) || {}).descr || '(none)';
  b.append(el('h3', {}, 'VPN / OpenVPN / Servers'),
    listTable(['Interface', 'Protocol / Port', 'Tunnel Network', 'Crypto', 'Certificate', 'Actions'], C.ovpn.map(s => el('tr', {},
      el('td', {}, s.iface.toUpperCase()), el('td', {}, s.proto.toUpperCase() + ' / ' + s.port), el('td', { class: 'mono' }, s.tunnel), el('td', {}, s.ciphers.join(', ') + ' / ' + s.digest), el('td', {}, cn(s.certref)),
      el('td', {}, act('Edit', () => { editing = s; draw(); }), act('Delete', () => remove(C.ovpn, s, 'OpenVPN server')))))),
    el('div', { class: 'row' }, el('button', { class: 'btn small', onclick: () => { editing = { mode: 'p2p_tls', proto: 'udp4', iface: 'wan', port: 1194, caref: (C.cas[0] || {}).id || '', certref: (C.certs[0] || {}).id || '', dh: '2048', ciphers: ['AES-128-GCM'], digest: 'SHA1' }; draw(); } }, '+ Add')));
}

runLab({
  lab: '01', workspace: ws, wide: true,
  sections: [
    { n: 1, title: 'Section 1: Site-to-site IPsec VPN', pts: 50 },
    { n: 1.5, title: 'Check-in', pts: 0 },
    { n: 2, title: 'Section 2: OpenVPN for remote users', pts: 30 }
  ],
  steps: [
    { id: 'C1', sec: 1, title: 'Create a certificate authority', kind: 'config',
      text: () => ['Read your **Dashboard** work order first. Every value you need is there and it is different for every student.',
        'Go to **System / Cert Manager**, CAs tab, and add an **internal** certificate authority. Common Name: your work order\'s CA name. Use RSA 2048 or longer and sha256. Screenshot the CA list, then press the button below.'] },
    { id: 'C2', sec: 1, title: 'Create the VPN server certificate', kind: 'config',
      text: () => ['On the **Certificates** tab, add an internal certificate signed by your CA. Certificate Type: **Server Certificate**; Common Name: the server name from your work order.'] },
    { id: 'C3', sec: 1, title: 'IPsec Phase 1 to the branch', kind: 'config',
      text: () => ['Go to **VPN / IPsec** and add a Phase 1. Use **IKEv2** on the **WAN**, the branch firewall as the remote gateway, **Mutual PSK** with a generated key, **AES 256**, **SHA256** and **DH group 14** or stronger.',
        'The defaults the form starts with are weak on purpose. Every choice you change is one you can explain in your report.'] },
    { id: 'C4', sec: 1, title: 'IPsec Phase 2 networks', kind: 'config',
      text: () => ['Add a Phase 2 under your tunnel: **Tunnel IPv4** mode, local network = **LAN subnet**, remote network = the branch LAN, protocol **ESP**, **AES 256**, **SHA256** and **PFS group 14** or stronger.'] },
    { id: 'C5', sec: 1, title: 'Firewall rules for IPsec', kind: 'config',
      text: () => ['In **Firewall / Rules**, WAN tab, pass **UDP 500** (IKE), **UDP 4500** (NAT traversal) and **ESP** from the branch gateway (Single host) to the **WAN address**.',
        'On the **IPsec** tab, pass traffic from the branch LAN (Network) to **LAN net**. Screenshot both tabs.'] },
    { id: 'K', sec: 1.5, title: 'Check-in code', kind: 'checkin',
      text: () => ['Open your Lab 01 assignment in Canvas and find the comment that holds your lab link. Enter the check-in code from that comment.'] },
    { id: 'C6', sec: 2, title: 'OpenVPN remote access server', kind: 'config',
      text: () => ['Go to **VPN / OpenVPN** and add a server: **Remote Access (SSL/TLS)** or **SSL/TLS + User Auth**, **UDP on IPv4**, **WAN**, port **1194**, your CA and your server certificate, **AES-256-GCM** first, **SHA256**, and the tunnel and local networks from the work order.'] },
    { id: 'C7', sec: 2, title: 'Firewall rules for OpenVPN', kind: 'config',
      text: () => ['On the **WAN** tab, pass **UDP 1194** to the WAN address. On the **OpenVPN** tab, pass traffic from the tunnel network (Network) to **LAN net**.'] },
    { id: 'C8', sec: 2, title: 'Certificate for a remote user', kind: 'config',
      text: () => ['Each remote user needs their own certificate from your CA. Add a **User Certificate** whose Common Name is your UTSA ID (see the work order). Screenshot the certificate list.'] }
  ],
  section3: [
    { b: 'MOBIKE.', t: 'Phase 1 has a MOBIKE option. Research what MOBIKE (RFC 4555) does for IKEv2 tunnels, when you would enable it (for example a laptop moving between Wi-Fi and cellular), and whether the HQ to branch tunnel needs it.' },
    { b: 'Explicit rules instead of automatic ones.', t: 'pfSense can add hidden automatic rules for IPsec. Explain why an administrator would disable them and write explicit rules instead, using the WAN rules you built (sources, destinations, protocols) as your example.' },
    { b: 'IPsec or OpenVPN.', t: 'Compare the site-to-site IPsec tunnel and the OpenVPN remote access server you built: authentication (PSK versus certificates), the ports they need, and which you would choose for each use. Explain what would happen if a pre-shared key leaked.' }
  ]
});
