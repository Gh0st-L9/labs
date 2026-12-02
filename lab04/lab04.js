// Lab 04: Penetration Testing a pfSense Firewall.
// Review the WAN rules, read an external vulnerability scan, remove the risky rule and rescan, then
// use nmap, traceroute and an OpenVAS report. Every answer is checked by the lab service, never here.
import { runLab, el } from '../assets/labkit.js';
import { makeWorkstation } from '../assets/workstation.js';

let D = null, ctx = null, rs = null, seen = {};
const once = (k, line) => { if (!seen[k]) { seen[k] = 1; ctx.log(line); } };
function rulesState() {
  if (!rs) rs = ctx.load('rules') || { removed: [], applied: [], scans: [] };
  return rs;
}
const saveRules = () => ctx.save('rules', rs);
const liveRules = list => D.rules.filter(r => !list.includes(r.id));

function firewallTab(ws) {
  D = ws.data; ctx = ws.ctx; const st = rulesState();
  once('rules', 'view rules WAN');
  const changed = st.removed.join() !== st.applied.join();
  const rows = D.rules.filter(r => !st.removed.includes(r.id)).map((r, i) => el('tr', {},
    el('td', {}, '✔'), el('td', {}, 'IPv4 ' + r.proto), el('td', {}, r.src), el('td', {}, '*'), el('td', { class: 'mono' }, r.dst), el('td', {}, r.port), el('td', {}, '*'), el('td', {}, r.desc),
    el('td', {}, el('button', { class: 'btn ghost small', title: 'Delete rule', 'aria-label': 'Delete rule ' + (i + 1), onclick: () => { st.removed.push(r.id); saveRules(); ctx.log('rule delete ' + r.id + ' ' + r.dst + ':' + r.p); ws.redraw(); } }, 'Delete'))));
  return el('div', { class: 'fwgui' },
    el('div', { class: 'fwbar' }, el('b', {}, 'Firewall / Rules / WAN'), el('span', { class: 'fine' }, 'pfSense-style simulator: fw.mvcu.example, WAN ' + D.wan)),
    changed ? el('div', { class: 'fwapply' }, 'The firewall rule configuration has been changed. You must apply the changes in order for them to take effect.',
      el('button', { class: 'btn small', onclick: () => { st.applied = st.removed.slice(); saveRules(); ctx.log('rule apply removed=' + st.applied.join(',')); ws.redraw(); } }, 'Apply Changes')) : null,
    el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ['', 'Protocol', 'Source', 'Port', 'Destination', 'Port', 'Gateway', 'Description', 'Actions'].map(h => el('th', {}, h)))),
      el('tbody', {}, rows, el('tr', {}, el('td', {}, '✖'), el('td', {}, 'IPv4 *'), el('td', {}, '*'), el('td', {}, '*'), el('td', {}, '*'), el('td', {}, '*'), el('td', {}, '*'), el('td', {}, 'Default deny rule (block everything else)'), el('td', {}))))),
    el('div', { class: 'row', style: 'padding:10px' }, el('button', { class: 'btn ghost small', onclick: () => { rs = { removed: [], applied: [], scans: st.scans }; saveRules(); ctx.log('rule reset'); ws.redraw(); } }, 'Restore original rules'),
      el('span', { class: 'fine' }, st.applied.length ? 'Applied: ' + st.applied.length + ' rule(s) removed.' : 'No changes applied.')));
}

function visible(f, applied) {
  const live = liveRules(applied);
  if (f.port === 0) return live.some(r => r.proto === 'ICMP');
  return live.some(r => r.dst === f.host && r.p === f.port);
}
const SEV = { Critical: 4, High: 3, Medium: 2, Low: 1, Info: 0 };
function scanTable(list) {
  const rows = list.slice().sort((a, b) => SEV[b.sev] - SEV[a.sev] || b.cvss - a.cvss).map(f => el('tr', {},
    el('td', {}, el('span', { class: 'sev ' + f.sev.toLowerCase() }, f.sev)), el('td', {}, f.cvss ? f.cvss.toFixed(1) : ''), el('td', { class: 'mono' }, String(f.plugin || 'n/a')),
    el('td', {}, f.name), el('td', { class: 'mono' }, f.host), el('td', {}, f.port ? f.port + '/tcp' : 'icmp')));
  const c = s => list.filter(f => f.sev === s).length;
  return el('div', {}, el('p', { class: 'fine', style: 'padding:0 12px' }, 'Critical ' + c('Critical') + ', High ' + c('High') + ', Medium ' + c('Medium') + ', Low ' + c('Low') + ', Info ' + c('Info')),
    el('div', { class: 'tablewrap' }, el('table', {}, el('thead', {}, el('tr', {}, ['Severity', 'CVSS', 'Plugin ID', 'Name', 'Host', 'Port'].map(h => el('th', {}, h)))), el('tbody', {}, rows))));
}
let scanView = 0, scanning = false;
function scannerTab(ws) {
  D = ws.data; ctx = ws.ctx; const st = rulesState();
  once('scan', 'view scan external-1');
  const scans = [{ title: 'Scan 1: External scan of ' + D.wan + ' (Mar 22, 2027)', applied: [] }, ...st.scans.map((s, i) => ({ title: 'Scan ' + (i + 2) + ': Rescan (' + new Date(s.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ')', applied: s.applied }))];
  if (scanView >= scans.length) scanView = scans.length - 1;
  const cur = scans[scanView];
  return el('div', { class: 'fwgui' },
    el('div', { class: 'fwbar' }, el('b', {}, 'Vulnerability scanner (Nessus-style report)'), el('span', { class: 'fine' }, 'Scans run from the internet against the firewall WAN address.')),
    el('div', { class: 'row', style: 'padding:8px 12px' },
      el('select', { 'aria-label': 'Choose a scan', onchange: e => { scanView = +e.target.value; ws.redraw(); } }, scans.map((s, i) => el('option', { value: i, selected: i === scanView }, s.title))),
      el('button', { class: 'btn small', disabled: scanning, onclick: async () => {
        scanning = true; ws.redraw();
        await new Promise(r => setTimeout(r, 3000));
        st.scans.push({ at: Date.now(), applied: st.applied.slice() }); saveRules();
        ctx.log('rescan external removed=' + (st.applied.join(',') || 'none'));
        scanning = false; scanView = st.scans.length; ws.redraw();
      } }, scanning ? 'Scanning...' : 'Launch rescan')),
    scanTable(D.findings.filter(f => visible(f, cur.applied))));
}

function parseNmap(args) {
  const o = { sV: false, O: false, sn: false, ports: null, target: '' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-sV') o.sV = true; else if (a === '-O') o.O = true; else if (a === '-A') { o.sV = o.O = true; } else if (a === '-sn') o.sn = true;
    else if (a === '-p') o.ports = args[++i]; else if (a.startsWith('-p') && a.length > 2) o.ports = a.slice(2);
    else if (!a.startsWith('-')) o.target = a;
  }
  return o;
}
function portSet(spec) {
  if (!spec) return null; if (spec === '-') return 'all';
  const s = new Set(); for (const part of spec.split(',')) { const [a, b] = part.split('-').map(Number); for (let p = a; p <= (b || a); p++) s.add(p); } return s;
}
async function nmap(args, io) {
  const o = parseNmap(args), H = D.nethosts;
  if (!o.target) throw new Error('usage: nmap [-sV] [-O] [-A] [-sn] [-p PORTS] TARGET');
  let targets;
  if (o.target === D.cidr || o.target === D.cidr.replace(/\.0\/24$/, '.*')) targets = H;
  else if (/\/\d+$/.test(o.target)) throw new Error('nmap: this lab only scans ' + D.cidr + ' (see scope.txt)');
  else targets = H.filter(h => h.ip === o.target || h.name === o.target);
  if (o.target === D.wan) { io.out('Starting Nmap 7.94 ( https://nmap.org )\nNote: the test box is inside the DMZ. Test the WAN address from the internet with the Scanner tab.\n'); return; }
  io.out('Starting Nmap 7.94 ( https://nmap.org ) at 2027-03-29 10:' + String(new Date().getMinutes()).padStart(2, '0') + ' CDT\n');
  await new Promise(r => setTimeout(r, targets.length > 1 ? 2500 : 1200));
  if (!targets.length) { io.out('Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn\nNmap done: 1 IP address (0 hosts up) scanned\n'); return; }
  const ps = portSet(o.ports);
  for (const h of targets) {
    io.out('Nmap scan report for ' + (h.name ? h.name + ' (' + h.ip + ')' : h.ip) + '\nHost is up (0.00' + (2 + h.ip.length % 7) + 's latency).\n');
    if (o.sn) continue;
    const open = h.ports.filter(p => !ps || ps === 'all' || ps.has(p[0]));
    if (!open.length) { io.out('All scanned ports on ' + h.ip + ' are in ignored states.\n\n'); continue; }
    io.out('Not shown: ' + (ps && ps !== 'all' ? ps.size - open.length : 1000 - open.length) + ' closed tcp ports (reset)\nPORT      STATE SERVICE' + (o.sV ? '        VERSION' : '') + '\n');
    for (const p of open) io.out((p[0] + '/' + p[1]).padEnd(10) + 'open  ' + (o.sV ? p[2].padEnd(15) + p[3] : p[2]) + '\n');
    if (o.O) io.out('OS details: ' + h.os + '\nNetwork Distance: 1 hop\n');
    io.out('\n');
  }
  io.out('Nmap done: ' + (targets.length > 1 ? '256 IP addresses (' + targets.length + ' hosts up)' : '1 IP address (1 host up)') + ' scanned in ' + (targets.length > 1 ? '28.41' : '6.12') + ' seconds\n');
}

const ws = makeWorkstation({
  tabs: [{ id: 'fw', label: 'Firewall', render: firewallTab }, { id: 'scan', label: 'Scanner', render: scannerTab }],
  commands: {
    nmap: (a, io) => { D = io.ws.data; return nmap(a, io); },
    traceroute: (a, io) => {
      D = io.ws.data;
      if (!a[0]) throw new Error('usage: traceroute HOST');
      if (a[0] !== 'www.mvcu.example' && a[0] !== D.wan) throw new Error('traceroute: in this lab trace www.mvcu.example (it runs from the internet probe)');
      io.dim('[running from the external internet probe]\n'); io.out(D.trace + '\n');
    },
    ping: (a, io) => {
      D = io.ws.data; const h = D.nethosts.find(x => x.ip === a[a.length - 1] || x.name === a[a.length - 1]);
      if (!h) throw new Error('ping: unknown host (in scope: ' + D.cidr + ')');
      io.out('PING ' + h.ip + ' 56(84) bytes of data.\n' + [1, 2, 3, 4].map(i => '64 bytes from ' + h.ip + ': icmp_seq=' + i + ' ttl=64 time=0.' + (3 + i) + '1 ms').join('\n') + '\n--- ' + h.ip + ' ping statistics ---\n4 packets transmitted, 4 received, 0% packet loss\n');
    }
  }
});

runLab({
  lab: '04', workspace: ws, wide: true,
  sections: [
    { n: 1, title: 'Section 1: Test the firewall', pts: 50 },
    { n: 1.5, title: 'Check-in', pts: 0 },
    { n: 2, title: 'Section 2: Assess the DMZ', pts: 30 }
  ],
  steps: [
    { id: 'C1', sec: 1, title: 'Review the WAN rules', placeholder: 'IP address',
      text: () => ['Mesquite Valley Credit Union (fictional) hired you to test its pfSense firewall and DMZ. Read `scope.txt` in the **Files** tab first.',
        'Open the **Firewall** tab: these WAN rules decide what the internet can reach. One rule exposes a remote administration service that should never face the internet. Enter that rule\'s **destination IP address**.'] },
    { id: 'C2', sec: 1, title: 'Read the vulnerability scan', placeholder: 'Plugin ID',
      text: () => ['Open the **Scanner** tab. Scan 1 tested the firewall\'s WAN address from the internet, so it only sees what the rules allow.',
        'Enter the **Plugin ID of the Critical finding on port 3389**. Read its name: what could an attacker do with it?'] },
    { id: 'C3', sec: 1, title: 'Fingerprint the exposed host', placeholder: 'operating system',
      text: () => ['From the DMZ test box, fingerprint the host from checkpoint 1: `nmap -O <address>` in the **Terminal**.',
        'Enter the **operating system** nmap reports. Is it still supported by Microsoft?'] },
    { id: 'C4', sec: 1, title: 'Trace the path from the internet', placeholder: 'router name',
      text: () => ['Run `traceroute www.mvcu.example`. Each line is one router hop between the internet probe and the credit union.',
        'Enter the **name of the last router before the credit union\'s firewall** (the ISP edge router that hands traffic to fw.mvcu.example).'] },
    { id: 'C5', sec: 1, title: 'Remove the rule and rescan', placeholder: 'number',
      text: () => ['In the **Firewall** tab, delete only the risky rule from checkpoint 1 and press **Apply Changes**. In the **Scanner** tab, press **Launch rescan**.',
        'Enter how many **High plus Critical** findings remain in the rescan. Take screenshots of the rules before and after, and of both scans.'] },
    { id: 'K', sec: 1.5, title: 'Check-in code', kind: 'checkin',
      text: () => ['Open your Lab 04 assignment in Canvas and find the comment that holds your lab link. Enter the check-in code from that comment.'] },
    { id: 'C6', sec: 2, title: 'Find the outdated service', placeholder: 'version number',
      text: () => ['Run a version scan of the web server: `nmap -sV www.mvcu.example` (add `-p-` to scan every port).',
        'One service runs an outdated, vulnerable version. Enter that **version number**.'] },
    { id: 'C7', sec: 2, title: 'Read the OpenVAS report', placeholder: 'CVE-YYYY-NNNNN',
      text: () => ['Open `openvas-web.txt`: an authenticated OpenVAS scan of the web server from inside the DMZ.',
        'Enter the **CVE of the highest-severity result**. Does it match the version you found in checkpoint 6?'] },
    { id: 'C8', sec: 2, title: 'Find what nobody documented', placeholder: 'address:port',
      text: () => ['Sweep the whole DMZ: `nmap -sV ' + '<DMZ network>/24` (the network is in `scope.txt`).',
        'Compare what you find with the documented hosts. Enter the **address and open port of the undocumented device**, for example `172.16.5.200:23`.'] }
  ],
  section3: [
    { b: 'DMZ best practices.', t: 'Research DMZ design best practices (for example NIST SP 800-41). Explain why management services such as RDP should never be reachable from the internet, and what to use instead (VPN, a bastion host, MFA).' },
    { b: 'Prioritize the findings.', t: 'Rank every High and Critical finding you saw (scanner, nmap and OpenVAS) by risk, and give a specific fix for each, including the outdated web service and the undocumented device.' },
    { b: 'Recommend DMZ changes.', t: 'Propose a revised WAN and DMZ rule set for the credit union (a short table is fine). Include a process that keeps "temporary" rules from becoming permanent.' }
  ]
});
