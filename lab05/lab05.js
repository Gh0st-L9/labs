// Lab 05: Using Social Engineering Techniques to Plan an Attack.
// OSINT on a fictional company generated for each student, then a data-leak investigation.
// Every answer is checked by the lab service, never here.
import { runLab } from '../assets/labkit.js';
import { makeWorkstation } from '../assets/workstation.js';

const ws = makeWorkstation({
  onForm(name, f, w) {
    if (name === 'signup') { w.reveal('signup'); return 'Thanks, ' + (f.name || 'friend') + '. Check your Mail tab: we sent a confirmation to ' + (f.email || 'your address') + '.'; }
    if (name === 'portal-login') return 'Sign-in is disabled in this lab. Do not type real passwords into lab pages.';
    return '';
  }
});

runLab({
  lab: '05', workspace: ws, wide: true,
  sections: [
    { n: 1, title: 'Section 1: Open-source intelligence (OSINT)', pts: 50 },
    { n: 1.5, title: 'Check-in', pts: 0 },
    { n: 2, title: 'Section 2: Investigate a data leak', pts: 30 }
  ],
  steps: [
    { id: 'C1', sec: 1, title: 'Whois: who runs the domain?', placeholder: 'name@corvanefreight.example',
      text: () => ['Read the **Mail** tab first: the message from ISC 3423 Lab sets up your scenario. Corvane Freight Systems hired you to see what an attacker can learn about it.',
        'In the **Terminal**, run `whois corvanefreight.example`. Registration records often name real employees. Enter the **Admin Email** address. Take a screenshot for your report.'] },
    { id: 'C2', sec: 1, title: 'Identify a high-value target', placeholder: 'First Last',
      text: () => ['In the **Browser**, open www.corvanefreight.example and find the **Leadership** page.',
        'Attackers who want a fraudulent wire transfer target the person who approves payments. Enter the full name of the **Chief Financial Officer**.'] },
    { id: 'C3', sec: 1, title: 'Security question answers in public', placeholder: 'pet name',
      text: () => ['The admin you found with whois appears on the company **News** blog. Follow the story to that person\'s **staff profile**.',
        '"What was the name of your first pet?" is a common password reset question. Enter the answer the profile gives away. Careful: the blog and the profile mention different animals.'] },
    { id: 'C4', sec: 1, title: 'What the job ad reveals', placeholder: 'product and version',
      text: () => ['Open the **Careers** page. Job ads often describe the exact technology a company runs.',
        'Enter the VPN or firewall **product and version** the ad names. An attacker would look this version up in vulnerability databases next.'] },
    { id: 'C5', sec: 1, title: 'Spot the malicious confirmation email', placeholder: 'lookalike.example',
      text: () => ['Sign up for the company newsletter on the **Newsletter** page (the form fills in your UTSA address). Then open the **Mail** tab.',
        'Three messages arrive. One is a phishing message from a domain that only looks like Corvane\'s. Use **Show original** to compare senders and authentication results. Enter the **malicious sender\'s domain**. Do not click its link; point at it to see where it goes.'] },
    { id: 'K', sec: 1.5, title: 'Check-in code', kind: 'checkin',
      text: () => ['Open your Lab 05 assignment in Canvas and find the comment that holds your lab link. Enter the check-in code from that comment.'] },
    { id: 'C6', sec: 2, title: 'Page source: what developers left behind', placeholder: 'file name',
      text: () => ['Read `leak-report.txt` in the **Files** tab or with `cat leak-report.txt`. Customer data from Corvane is for sale online.',
        'Open the **Customer Portal** in the Browser and press **View source**. Developers sometimes leave notes in HTML comments. Enter the **name of the backup file** the comment mentions.'] },
    { id: 'C7', sec: 2, title: 'Scan the portal server', placeholder: 'address:port',
      text: () => ['You are authorized to scan the portal server. Run `nmap -sV portal.corvanefreight.example`.',
        'One open port should not be there: it serves a directory listing of the backup folder. Enter the server\'s **address and that port**, for example `192.0.2.10:8080`.'] },
    { id: 'C8', sec: 2, title: 'Follow the data out', placeholder: 'address:port',
      text: () => ['Open `capture-summary.txt`: TCP conversations recorded on the portal server the night before the leak.',
        'Find the conversation that moved the large export to an outside host. Enter that **external address and port**, for example `192.0.2.10:40000`.'] }
  ],
  section3: [
    { b: 'Plan the attack.', t: 'Using only what you found in Section 1 (the admin from whois, the CFO, the first pet, the VPN version and the lookalike domain), describe how an attacker would plan a spear phishing or pretexting attack against Corvane. Which single finding is the most dangerous, and why?' },
    { b: 'Reconstruct the leak.', t: 'Put the evidence from Section 2 in order (the HTML comment, the open port, the outbound transfer). Explain how the data most likely left the company, and list the first three containment and forensic steps you would take.' },
    { b: 'Recommendations.', t: 'Recommend changes that combine policy and training: what Corvane should remove or change in its public footprint (whois, staff profiles, job ads), which email protections (SPF, DKIM, DMARC) would help, and how to train staff and customers to catch the malicious confirmation email.' }
  ]
});
