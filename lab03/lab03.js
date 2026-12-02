// Lab 03: Attacking a Virtual Private Network.
// Email header forensics, ARP poisoning evidence, Punycode lookalikes, a real IKE pre-shared key crack
// (HMAC-SHA1 over a wordlist, computed in this browser), DMARC records and a phishing awareness test.
// Every answer is checked by the lab service, never here.
import { runLab } from '../assets/labkit.js';
import { makeWorkstation } from '../assets/workstation.js';

const hexBytes = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
const toHex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hmacSha1(key, msg) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

const ws = makeWorkstation({
  commands: {
    async 'psk-crack'(args, io) {
      let dict = '', file = '';
      for (let i = 0; i < args.length; i++) { if (args[i] === '-d' || args[i] === '--dictionary') dict = args[++i]; else if (!args[i].startsWith('-')) file = args[i]; }
      if (!dict || !file) throw new Error('usage: psk-crack -d wordlist.txt ike-aggressive.psk');
      const parts = io.file(file).trim().split(':');
      if (parts.length !== 9) throw new Error(file + ': not a psk-crack parameter file (expected 9 colon-separated fields)');
      const [gxr, gxi, ckyr, ckyi, sai, idir, ni, nr, hash] = parts;
      const nonces = hexBytes(ni + nr), body = cat(hexBytes(gxr), hexBytes(gxi), hexBytes(ckyr), hexBytes(ckyi), hexBytes(sai), hexBytes(idir));
      const words = io.file(dict).split('\n').map(w => w.replace(/\r$/, '')).filter(Boolean);
      io.out('Starting psk-crack [ike-scan 1.9.5] (https://github.com/royhills/ike-scan)\nRunning in dictionary cracking mode\n');
      const t0 = performance.now(); let n = 0, found = '';
      for (const w of words) {
        n++;
        const skeyid = await hmacSha1(new TextEncoder().encode(w), nonces);
        if (toHex(await hmacSha1(skeyid, body)) === hash) { found = w; break; }
      }
      const secs = ((performance.now() - t0) / 1000).toFixed(3);
      io.out(found ? 'key "' + found + '" matches SHA1 hash ' + hash + '\n' : 'no match found for SHA1 hash ' + hash + '\n');
      io.out('Ending psk-crack: ' + n + ' iterations in ' + secs + ' seconds (' + Math.round(n / Math.max(+secs, 0.001)) + ' iterations/sec)\n');
    },
    idn(args, io) {
      if (!args[0]) throw new Error('usage: idn DOMAIN (paste the domain from the link)');
      let host = args[0].replace(/^[a-z]+:\/\//i, '').replace(/[\/?#].*$/, '');
      let ascii; try { ascii = new URL('http://' + host).hostname; } catch { throw new Error('idn: not a valid domain name'); }
      const odd = [...host].filter(c => c.codePointAt(0) > 127).map(c => c + ' U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
      io.out('Unicode (what a person sees): ' + host + '\nASCII (what DNS really looks up): ' + ascii + '\n' +
        (odd.length ? 'Non-ASCII characters: ' + odd.join(', ') + '\n' : 'All characters are plain ASCII.\n'));
    }
  }
});

runLab({
  lab: '03', workspace: ws, wide: true,
  sections: [
    { n: 1, title: 'Section 1: Analyze the attack', pts: 50 },
    { n: 1.5, title: 'Check-in', pts: 0 },
    { n: 2, title: 'Section 2: Attack the VPN and defend email', pts: 30 }
  ],
  steps: [
    { id: 'C1', sec: 1, title: 'Who really sent the spear-phishing email?', placeholder: 'IP address',
      text: () => ['Read the scenario message in **Mail**, then open the VPN re-enrollment message. It looks like it came from the Halvorsen IT Service Desk.',
        'Press **Show original**. Received headers are added top-down by each server, so the top one was added by Halvorsen\'s own mail server and names the outside host that connected to it. Enter that **outside server\'s IP address**.'] },
    { id: 'C2', sec: 1, title: 'Why did SPF not stop it?', placeholder: 'domain',
      text: () => ['In the same headers, compare the visible **From** domain with the **Return-Path** and **smtp.mailfrom** values. SPF only checks the envelope sender.',
        'Enter the **domain SPF actually checked**. Then compare with the message in the **Quarantine** folder, where SPF did its job.'] },
    { id: 'C3', sec: 1, title: 'ARP poisoning: find the attacker', placeholder: 'aa:bb:cc:dd:ee:ff',
      text: () => ['A clinic workstation saved its ARP table before and after the strange behavior. Compare `arp-before.txt` and `arp-after.txt` (Files tab, or `cat` in the Terminal).',
        'After the attack, two IP addresses share one physical address. Enter the **attacker\'s MAC address**.'] },
    { id: 'C4', sec: 1, title: 'Which address was impersonated?', placeholder: 'IP address',
      text: () => ['The attacker answered ARP requests for another device so the workstation\'s traffic would flow through them (a man in the middle).',
        'Enter the **IP address the attacker impersonated**. What kind of device usually has that address?'] },
    { id: 'C5', sec: 1, title: 'Punycode: read the real link', placeholder: 'xn--...',
      text: () => ['Back in the phishing message, point at the link. It looks like halvorsenmed.example, but some letters may come from another alphabet.',
        'Copy the domain from "This link goes to" and run `idn <domain>` in the Terminal. Enter the **Punycode label** (it starts with `xn--`) that DNS would really look up.'] },
    { id: 'K', sec: 1.5, title: 'Check-in code', kind: 'checkin',
      text: () => ['Open your Lab 03 assignment in Canvas and find the comment that holds your lab link. Enter the check-in code from that comment.'] },
    { id: 'C6', sec: 2, title: 'Crack the VPN pre-shared key', placeholder: 'the pre-shared key',
      text: () => ['`ike-capture.txt` shows a remote worker connecting to the clinic VPN in IKEv1 **aggressive mode**, which sends a hash of the pre-shared key in the clear. The values are in `ike-aggressive.psk`.',
        'Run a real dictionary attack: `psk-crack -d wordlist.txt ike-aggressive.psk`. Enter the **pre-shared key** exactly as printed. Note how many guesses per second your browser managed.'] },
    { id: 'C7', sec: 2, title: 'Read the DMARC policy', placeholder: 'address@halvorsenmed.example',
      text: () => ['DMARC tells receivers what to do when SPF and DKIM do not align with the From domain. Look up Halvorsen\'s records: `dig txt halvorsenmed.example` (SPF) and `dig txt _dmarc.halvorsenmed.example` (DMARC).',
        'Enter the address in the DMARC **rua** tag, where aggregate reports are sent.'] },
    { id: 'C8', sec: 2, title: 'Grade the phishing awareness test', placeholder: '1, 4, 6',
      text: () => ['The **Awareness test** folder in Mail holds six numbered test messages sent to staff. Exactly three are phishing.',
        'Use what you learned: headers (SPF, DKIM, DMARC), sender and link domains, urgency, and requests for codes or gift cards. Enter the **numbers of the three phishing messages**.'] }
  ],
  section3: [
    { b: 'DKIM and DMARC.', t: 'Explain how DKIM and DMARC work together with SPF. Using the headers you examined, explain why the spear-phishing message reached the inbox while the payroll message was quarantined, and what DMARC policy (p=none, quarantine or reject) you would recommend for Halvorsen.' },
    { b: 'Punycode and the browser.', t: 'Explain how an internationalized domain name can look identical to a real one. Firefox can always show the Punycode form (network.IDN_show_punycode in about:config): research the setting and argue whether an organization should enforce it.' },
    { b: 'Fix the VPN.', t: 'Your browser cracked the pre-shared key from a single captured handshake. Recommend changes that would have prevented it (for example IKEv2, main mode, certificates instead of PSKs, key length and rotation) and explain how ARP poisoning on the clinic LAN raised the risk.' }
  ]
});
