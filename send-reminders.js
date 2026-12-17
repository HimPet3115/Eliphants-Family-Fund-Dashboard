// send-reminders.js
// Sends the monthly "time to contribute" pop-up on the 28th through OneSignal.
// Runs inside the GitHub Action (.github/workflows/reminders.yml). Node 18+, no npm install.
//
// Who gets what:
//  - Phones pinned to a member who is behind: a personal message with the amount due.
//  - Phones pinned to a member who is up to date: nothing.
//  - Phones with notifications on but no name pinned: a general reminder.
//
// Needs two repo secrets: ONESIGNAL_APP_ID and ONESIGNAL_API_KEY.

const MONTHLY = 300;  // Ksh per member per month (keep in step with index.html)
const SITE = 'https://himpet3115.github.io/Eliphants-Family-Fund-Dashboard/';
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const APP_ID = process.env.ONESIGNAL_APP_ID;
const API_KEY = process.env.ONESIGNAL_API_KEY;
const DRY_RUN = process.env.DRY_RUN === '1';
if (!DRY_RUN && (!APP_ID || !API_KEY)) {
  console.log('ONESIGNAL_APP_ID / ONESIGNAL_API_KEY secrets not set yet, so no reminders sent.');
  process.exit(0);
}

async function send(body) {
  if (DRY_RUN) { console.log('[dry run]', JSON.stringify(body)); return; }
  const res = await fetch('https://api.onesignal.com/notifications?c=push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${API_KEY}` },
    body: JSON.stringify({ app_id: APP_ID, url: SITE, ...body })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`OneSignal error ${res.status}: ${text}`);
  console.log('Sent:', text);
}

async function main() {
  const fs = await import('node:fs/promises');
  const d = JSON.parse(await fs.readFile('data.json', 'utf8'));
  // Nairobi time (UTC+3, no daylight saving)
  const now = new Date(Date.now() + 3 * 3600 * 1000);
  const year = now.getUTCFullYear(), monthsDue = now.getUTCMonth() + 1, monthName = MONTHS[now.getUTCMonth()];

  const paid = {};
  for (const c of d.contributions || []) {
    const f = c.fields || {};
    if (!f.Payment_Date || !f.Amount_KES) continue;
    const y = f.Fund_Year ? Number(f.Fund_Year) : new Date(f.Payment_Date).getFullYear();
    if (y !== year) continue;
    for (const id of f.Members || []) paid[id] = (paid[id] || 0) + Number(f.Amount_KES);
  }

  let behindCount = 0;
  for (const m of d.members || []) {
    const months = Math.min(Math.floor((paid[m.id] || 0) / MONTHLY), 12);
    const behind = Math.max(monthsDue - months, 0);
    if (!behind) continue;
    behindCount++;
    const first = (m.fields.Member_Name || '').split(' ')[0] || 'there';
    await send({
      headings: { en: `🐘 ${monthName} contribution` },
      contents: { en: `Hi ${first}, a gentle reminder: Ksh ${(behind * MONTHLY).toLocaleString('en-US')} gets you all caught up (${behind} month${behind > 1 ? 's' : ''}).` },
      filters: [{ field: 'tag', key: 'member', relation: '=', value: m.id }]
    });
  }

  await send({
    headings: { en: `🐘 ${monthName} contribution` },
    contents: { en: `A gentle reminder: this month's Family Fund contribution (Ksh ${MONTHLY}) is due by the end of ${monthName}.` },
    filters: [{ field: 'tag', key: 'member', relation: 'not_exists' }]
  });
  console.log(`Done: ${behindCount} personal reminders and 1 general reminder.`);
}

main().catch(err => { console.error(err); process.exit(1); });
