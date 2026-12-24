'use strict';

// Reads the two inboxes (university Gmail, personal Outlook) through WF15.
// Money mail belongs to Budget Bot: it is dropped here, in code, before any AI sees it.

const { checkOutgoing } = require('../discord-bridge/outgoing.js');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const SORT_WAIT = 30 * 60 * 1000; // WF1 looks at new Outlook mail every 5 minutes and saves what kind it is
// By address, or by a name that can only be a bank or wallet. Habib, Faysal and Askari are also people, so those need "bank".
const MONEY_SENDER = /@[^\s>]*(?:bank|meezan|alfalah|mashreq|sadapay|nayapay|easypaisa|jazzcash|raast|paypal|payoneer|stripe|\b(?:hbl|ubl|mcb)\b)|\b(?:\w*bank(?:ing)?|hbl|ubl|mcb|meezan|alfalah|mashreq|standard ?chartered|sada ?pay|naya ?pay|easy ?paisa|jazz ?cash|raast|pay ?pal|payoneer|billing|payments?|invoices?|receipts?)\b/i;
const MONEY_TEXT = /\b(?:debited|credited|transaction (?:alert|of|id)|account statement|e-?statement|bank statement|available balance|card ending|payment (?:received|successful|of (?:pkr|rs))|(?:pkr|rs\.?) ?\d[\d,]*|invoice|receipt)\b/i;

const text = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const ADDRESS = /^[^\s<>@"(),;]+@[^\s<>@"(),;]+$/;
// Reads a From or To line once, left to right. Anyone can put someone else's address in their display name or in a
// (comment), so the one in <> counts, or a bare one that stands alone. `sure` is false if any of the line was unclear.
function readLine(s) {
  const list = [];
  let sure = true;
  let before = ''; // "Khan, " while reading "Khan, Ali <ali@uni.edu>"
  let name, found, quotes, extra; // of the person being read
  let quoted = false;
  let comment = 0;
  let inside = false; // between < and >
  let escaped = false;
  const fresh = () => { name = ''; found = []; quotes = false; extra = false; };
  const add = (who, a) => { list.push({ name: text(who, 60), address: a.toLowerCase() }); before = ''; };
  const end = () => {
    const bare = name.trim();
    const alone = bare.replace(/^'(.*)'$/, '$1');
    if (found.length === 1 && !extra && ADDRESS.test(found[0].trim())) add(before + name, found[0].trim());
    else if (!found.length && !quotes && ADDRESS.test(alone)) { sure &&= !before; add('', alone); }
    else if (!found.length) before += bare && `${bare}, `;
    else { sure = false; before = ''; }
    fresh();
  };
  fresh();
  for (const c of String(s || '')) {
    if (escaped) { escaped = false; if (!comment) name += c; }
    else if (c === '\\' && !inside) escaped = quoted || comment > 0;
    else if (quoted) { if (c === '"') quoted = false; else name += c; }
    else if (inside) { if (c === '>') inside = false; else found[found.length - 1] += c; }
    else if (c === '(') comment += 1;
    else if (comment) { if (c === ')') comment -= 1; else if (c === '@' || c === '<') sure = false; }
    else if (c === ',' || c === ';') end();
    else if (c === '<') { inside = true; found.push(''); }
    else {
      if (found.length && c.trim()) extra = true;
      if (c === '"') { quoted = true; quotes = true; } else name += c;
    }
  }
  if (quoted || comment || inside) return { list, sure: false };
  end();
  return { list, sure: sure && !before };
}
const people = (s) => readLine(s).list;
// Who wrote an email. Nobody, unless the line clearly names one person.
function writer(s) {
  const { list, sure } = readLine(s);
  return sure && list.length === 1 ? list[0] : null;
}
const address = (s) => people(s)[0]?.address || '';

function createMail({ db, n8n, now = () => Date.now() }) {
  let find;
  // What the budget workflows decided about an Outlook email.
  function sorted(id) {
    try {
      find ||= {
        email: db.prepare('SELECT status, metadata_json FROM emails WHERE email_id = ?'),
        asked: db.prepare('SELECT 1 FROM pending_clarifications WHERE email_message_id = ?'),
      };
      if (find.asked.get(id)) return { type: 'money' };
      const row = find.email.get(id);
      return row && { type: row.status === 'ignored' ? 'spam' : JSON.parse(row.metadata_json || '{}')?.type || '' };
    } catch {
      return undefined; // no such table yet
    }
  }
  const notOurs = (id) => {
    const type = sorted(id)?.type;
    return Boolean(type) && type !== 'non_financial';
  };
  const refuse = () => new Error('That is a bank, payment or security email. Those stay with Budget Bot');
  function allowed(m) {
    const body = m.text || m.snippet || '';
    if (checkOutgoing(m.subject, body).blocked.length) return false; // codes, passwords, card numbers
    if (m.box !== 'outlook') return true;
    if (notOurs(m.id)) return false;
    if (!sorted(m.id) && !(now() - Date.parse(m.date) > SORT_WAIT)) return false; // not sorted yet
    return !MONEY_SENDER.test(`${m.from} ${m.to || ''} ${m.subject}`) && !MONEY_TEXT.test(`${m.subject} ${body}`);
  }

  // WF15 gives UTC times without saying so.
  const utc = (d) => (/T\d\d:\d\d$/.test(d) ? `${d}Z` : String(d || ''));
  const list = (rows) => { if (!Array.isArray(rows)) throw new Error('The answer had no list'); return rows; };
  const uni = (rows) => list(rows).map((m) => ({ box: 'university', id: m.id, from: m.from, to: m.to || '', subject: m.subject, date: utc(m.date), snippet: m.snippet }));
  const outlook = (rows) => list(rows).map((m) => ({ box: 'outlook', ...m, date: utc(m.date) }));
  const newest = (list) => list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  // One inbox being down shouldn't hide the other. Both down is an error.
  async function both(a, b) {
    const done = await Promise.allSettled([a, b]);
    if (done.every((r) => r.status === 'rejected')) throw done[0].reason;
    return {
      list: newest(done.flatMap((r) => r.value || []).filter(allowed)),
      missing: ['university Gmail', 'Outlook'].filter((_, i) => done[i].status === 'rejected'),
    };
  }
  const epoch = (ms) => Math.floor(ms / 1000);

  const mail = {
    allowed,
    async newMail(sinceMs) {
      return both(
        n8n('search_uni_email', { query: `in:inbox after:${epoch(sinceMs)} -from:classroom.google.com -category:promotions -category:social`, limit: 50 }).then(uni),
        n8n('list_outlook_mail', { folder: 'inbox', since: new Date(sinceMs).toISOString() }).then(outlook),
      );
    },
    async sent(sinceMs) {
      return both(
        n8n('search_uni_email', { query: `in:sent after:${epoch(sinceMs)}`, limit: 50 }).then(uni),
        n8n('list_outlook_mail', { folder: 'sent', since: new Date(sinceMs).toISOString() }).then(outlook),
      );
    },
    // Sent 3 to 14 days ago, with nothing back from that person since. Pass `sent` if it is already loaded.
    async unanswered(sent) {
      const list = sent || (await mail.sent(now() - 14 * DAY)).list;
      const people = new Map(); // the last email to each person
      for (const m of list) {
        const to = address(m.to);
        if (to && to !== address(m.from) && !/no-?reply|do-?not-?reply/i.test(to) && !people.has(to)) people.set(to, m);
      }
      const waiting = [...people].filter(([, m]) => now() - Date.parse(m.date) > 3 * DAY).slice(0, 8);
      const checked = await Promise.all(waiting.map(async ([to, m]) => {
        const after = Date.parse(m.date);
        const back = m.box === 'outlook'
          ? (await n8n('search_outlook_email', { query: `from:${to}` })).some((x) => Date.parse(utc(x.date)) > after)
          : (await n8n('search_uni_email', { query: `from:${to} after:${epoch(after)}`, limit: 1 })).length > 0;
        return back ? null : { ...m, days: Math.floor((now() - after) / DAY) };
      }).map((p) => p.catch(() => null))); // couldn't tell: say nothing rather than guess
      return checked.filter(Boolean);
    },
    async searchOutlook(query) {
      return newest(outlook(await n8n('search_outlook_email', { query })).filter(allowed));
    },
    async read(m) {
      if (m.box !== 'outlook') return n8n('read_uni_email', { id: m.id });
      if (notOurs(m.id)) throw refuse(); // not even fetched
      const full = await n8n('read_outlook_email', { id: m.id });
      if (!allowed({ ...full, date: utc(full.date), box: 'outlook', text: full.body })) throw refuse();
      return full;
    },
    // Recent email about an event, for the prep note.
    async related(subject, people = []) {
      const words = [...new Set(text(subject, 200).match(/[\p{L}\p{N}]{4,}/gu) || [])].filter((w) => !/^(meeting|call|class|lecture|with|weekly|sync|session|event|online|zoom|teams)$/i.test(w)).slice(0, 4);
      const from = people.map(address).filter(Boolean).slice(0, 3);
      if (!words.length && !from.length) return [];
      const about = [words.length ? `subject:(${words.join(' ')})` : '', ...from.map((a) => `from:${a}`)].filter(Boolean);
      const { list } = await both(
        n8n('search_uni_email', { query: `newer_than:21d {${about.join(' ')}}`, limit: 5 }).then(uni),
        n8n('search_outlook_email', { query: words.length ? words.join(' ') : `from:${from[0]}` }).then(outlook),
      );
      return list.filter((m) => now() - Date.parse(m.date) < 21 * DAY).slice(0, 5);
    },
  };
  return mail;
}

module.exports = { createMail, address, people, writer, clean: text, DAY, HOUR };
