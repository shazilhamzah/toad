'use strict';

// Changes to the Budget sheet asked for in plain words, from chat, calls or tasks.
// plan() turns a request into an exact list against the sheet as it is now, and writes nothing.
// run() happens only after the owner's yes: it plans again, writes through WF5 and WF3, then reads the sheet back.

const crypto = require('node:crypto');

const MAX_CHANGES = 12;
// The same tables and columns as WF3 and WF6.
const TABLES = {
  expense: { code: 'e', list: 'recent_expenses', last: 124, cols: ['date', 'category', 'account', 'amount', 'item', 'notes'] },
  transfer: { code: 't', list: 'recent_transfers', last: 44, cols: ['from_account', 'to_account', 'amount', 'notes'] },
  lending: { code: 'l', list: 'recent_lending', last: 200, cols: ['date', 'month', 'person', 'lending_type', 'account', 'amount', 'notes'] },
  income: { code: 'i', list: 'income_rows', last: 12, cols: ['source', 'account', 'amount', 'notes'] },
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = 24 * 3600 * 1000;

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const rs = (n) => `${n < 0 ? '-' : ''}Rs ${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const low = (v) => String(v ?? '').trim().toLowerCase();
const cut = (v, n) => { const s = String(v ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const number = (v) => { const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; };
const hash = (cells) => crypto.createHash('sha1').update(JSON.stringify(cells)).digest('hex').slice(0, 6);
const given = (o, k) => o[k] !== undefined && o[k] !== null && String(o[k]).trim() !== '';
const monthOf = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
// "Dec 24, 2026" -> "2026-12-24"
const isoOf = (shown) => {
  const m = String(shown).match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
  return m && MONTHS.includes(m[1]) ? `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
};

function rowsOf(summary, type) {
  const t = TABLES[type];
  return (Array.isArray(summary[t.list]) ? summary[t.list] : []).filter((r) => Number.isInteger(r.row) && Array.isArray(r.cells)).map((r) => {
    const f = Object.fromEntries(t.cols.map((c, i) => [c, String(r.cells[i] ?? '')]));
    return { type, row: r.row, cells: r.cells, id: `${summary.month_tab}/${t.code}${r.row}/${hash(r.cells)}`, ...f, amount: number(f.amount), iso: isoOf(f.date) };
  });
}

// One entry in words. Everything on the card comes from here, so it is what the sheet holds, not what the AI says.
function describe(type, f) {
  const note = f.notes ? `, “${cut(f.notes, 90)}”` : '';
  const day = f.iso || f.date;
  const on = day ? `, ${/^\d{4}-/.test(day) ? `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}` : day}` : '';
  const amount = f.amount ? rs(f.amount) : 'an empty amount';
  if (type === 'transfer') return `${amount} moved from ${f.from_account || 'nowhere'} to ${f.to_account || 'nowhere'}${note}`;
  if (type === 'income') return `${f.source}: ${amount} into ${f.account}`;
  if (type === 'lending') {
    const who = f.person || 'someone';
    return `${{ Lent: `${amount} lent to ${who} from ${f.account}`, Borrowed: `${amount} borrowed from ${who} into ${f.account}`, 'Received Back': `${amount} back from ${who} into ${f.account}`, 'Repaid (I Paid Back)': `${amount} paid back to ${who} from ${f.account}` }[f.lending_type] || `${amount} with ${who}, ${f.account}`}${on}${note}`;
  }
  return `${amount} for ${f.item || 'no name'}, ${f.category || 'no category'}, from ${f.account || 'no account'}${on}${note}`;
}

// What an entry does to each account.
function effect(type, f, sign = 1) {
  const n = f.amount * sign;
  if (type === 'transfer') return [[f.from_account, -n], [f.to_account, n]];
  if (type === 'income') return [[f.account, n]];
  if (type === 'lending') return [[f.account, ['Borrowed', 'Received Back'].includes(f.lending_type) ? n : -n]];
  return [[f.account, -n]];
}

const same = (a, b) => Math.round(a) === Math.round(b);
const sameAccounts = (type, a, b) => (type === 'transfer' ? ['from_account', 'to_account'] : ['account']).every((k) => low(a[k]) === low(b[k]));
// Item and notes are left out: the sheet may show them in its own way.
const mark = (type, f) => JSON.stringify([type, Math.round(f.amount), f.iso || '', ...TABLES[type].cols.filter((k) => !['date', 'month', 'amount', 'item', 'notes'].includes(k)).map((k) => low(f[k]))]);
const signature = (op) => JSON.stringify(op.op === 'add' ? ['add', op.type, Math.round(op.f.amount), low(op.f.account), low(op.f.from_account), low(op.f.to_account), low(op.f.lending_type)] : [op.op, op.id]);

// read(month): the month from the sheet right now, or an error. clean(entry): the same checks as the entry form.
// account(name): the exact account name, or an error. waiting(): payments that still need sorting. cards(except): signatures on budget cards that wait for a yes.
// save({ key, entry, pending_id, change }): one write through WF5, answers { saved, error }.
function createBudgetChanges({ read, clean, account, waiting, cards, save, today }) {
  async function plan(input, { except = '' } = {}) {
    const list = Array.isArray(input) ? input.filter((c) => c && typeof c === 'object') : [];
    if (!list.length) throw fail(400, '"changes" needs at least one change');
    if (list.length > MAX_CHANGES) throw fail(400, `At most ${MAX_CHANGES} changes at once`);
    const sheets = new Map();
    const sheet = async (month) => {
      if (!sheets.has(month)) sheets.set(month, await read(month));
      return sheets.get(month);
    };
    const payments = waiting();
    const ops = [];

    const target = async (id) => {
      const m = String(id || '').match(/^([A-Z][a-z]{2} 20\d\d)\/([etli])(\d{1,3})\/([0-9a-f]{6})$/);
      if (!m) throw fail(400, '"id" must be one from find_budget_entries');
      const type = Object.keys(TABLES).find((t) => TABLES[t].code === m[2]);
      const found = rowsOf(await sheet(m[1]), type).find((r) => r.id === id);
      if (!found) throw fail(409, 'That entry is not in the sheet like that any more. Look it up again');
      if (ops.some((o) => o.id === id)) throw fail(400, 'The same entry is in there twice');
      return { month: m[1], type, found };
    };
    const rowOp = (month, type, found, next, values) => ({ op: 'change', type, month, id: found.id, row: found.row, before: found.cells, was: found, f: next, values });

    for (const c of list) {
      const what = low(c.do);
      if (what === 'remove') {
        const { month, type, found } = await target(c.id);
        if (type === 'income') throw fail(400, 'An income row stays in the sheet. Change its amount to 0 instead');
        ops.push({ op: 'remove', type, month, id: found.id, row: found.row, before: found.cells, was: found, f: found, input: { do: 'remove', id: found.id } });
      } else if (what === 'change') {
        const { month, type, found } = await target(c.id);
        const set = c.set && typeof c.set === 'object' ? c.set : {};
        const { cols } = TABLES[type];
        const keys = Object.keys(set).filter((k) => set[k] !== undefined && set[k] !== null);
        const wrong = keys.find((k) => !cols.includes(k) || k === 'month' || k === 'source');
        if (wrong) throw fail(400, `"${cut(wrong, 30)}" can't be changed here. This entry has: ${cols.filter((k) => k !== 'month' && k !== 'source').join(', ')}`);
        let next;
        if (type === 'income') {
          const amount = given(set, 'amount') ? Number(set.amount) : found.amount;
          if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) throw fail(400, 'Write an amount');
          next = { ...found, amount, account: given(set, 'account') ? account(set.account) : found.account, notes: 'notes' in set ? cut(String(set.notes).replace(/^[=+@-]+\s*/, ''), 300) : found.notes };
        } else {
          const date = found.iso || (type === 'transfer' ? `${month.slice(4)}-${String(MONTHS.indexOf(month.slice(0, 3)) + 1).padStart(2, '0')}-01` : '');
          const e = clean({ ...found, date, ...set, entry_type: type });
          if (type === 'expense' && e.month_tab !== month) throw fail(400, `That date is in another month's page. Remove it from ${month} and add it to ${e.month_tab} instead`);
          next = { ...e, amount: e.amount_pkr, iso: type === 'transfer' ? '' : e.date };
        }
        const shown = (f, k) => (k === 'date' ? f.iso : k === 'amount' ? f.amount : String(f[k] ?? '').trim());
        const changed = keys.filter((k) => shown(next, k) !== shown(found, k));
        if (!changed.length) throw fail(400, 'That entry already says exactly that');
        ops.push({ ...rowOp(month, type, found, next, cols.map((k) => (!changed.includes(k) ? null : k === 'date' ? next.date_display : next[k]))), changed, input: { do: 'change', id: found.id, set: Object.fromEntries(changed.map((k) => [k, k === 'date' ? next.iso : next[k]])) } });
      } else if (what === 'add' && low(c.type) === 'income') {
        const iso = given(c, 'date') ? String(c.date) : today();
        if (!/^20\d\d-(0[1-9]|1[0-2])-\d\d$/.test(iso)) throw fail(400, 'Choose a date');
        const amount = Math.round(Number(c.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) throw fail(400, 'Write an amount above zero');
        const month = monthOf(iso);
        const all = rowsOf(await sheet(month), 'income');
        const found = all.find((r) => low(r.source) === low(c.source));
        if (!found) throw fail(400, `The ${month} page has no income row called "${cut(c.source, 40)}". It has: ${[...new Set(all.map((r) => r.source))].join(', ') || 'none'}. Ask the user how to record it, or whether it is money someone paid back (lending, Received Back)`);
        if (all.filter((r) => low(r.source) === low(c.source)).length > 1) throw fail(400, `The ${month} page only holds starting balances, so it has no place for new income. Ask the user how to record it`);
        const into = given(c, 'account') ? account(c.account) : found.account;
        if (found.amount && low(into) !== low(found.account)) throw fail(400, `${found.source} already holds ${rs(found.amount)} in ${found.account}, and one row can't be in two accounts. Ask the user what to do`);
        if (ops.some((o) => o.id === found.id)) throw fail(400, 'The same income row is in there twice. Add the amounts together');
        const next = { ...found, account: into, amount: found.amount + amount };
        const moved = low(into) !== low(found.account);
        // Kept as a change of this exact row, so sending it again can't add the money twice.
        ops.push({ ...rowOp(month, 'income', found, next, [null, moved ? into : null, next.amount, null]), changed: ['amount', ...(moved ? ['account'] : [])], input: { do: 'change', id: found.id, set: { amount: next.amount, account: into } } });
      } else if (what === 'add') {
        const pay = given(c, 'payment_id') ? payments.find((p) => p.id === String(c.payment_id)) : null;
        if (given(c, 'payment_id') && !pay) throw fail(404, 'No payment with that payment_id is waiting. Look it up again');
        if (pay && ops.some((o) => o.pay?.id === pay.id)) throw fail(400, 'One waiting payment can only become one entry. Leave payment_id out of the others');
        const raw = { ...(pay ? { amount: pay.amount, date: pay.date, notes: pay.notes, item: pay.item } : {}), date: undefined, ...Object.fromEntries(['type', 'amount', 'date', 'item', 'category', 'account', 'from_account', 'to_account', 'person', 'lending_type', 'notes'].filter((k) => given(c, k)).map((k) => [k, c[k]])) };
        raw.date = given(c, 'date') ? c.date : pay?.date || today();
        const e = clean({ ...raw, entry_type: raw.type });
        const type = e.entry_type;
        const all = rowsOf(await sheet(e.month_tab), type);
        if (all.some((r) => r.row >= TABLES[type].last)) throw fail(409, `That table in the sheet is full (${e.month_tab}). Tell the user`);
        const f = { ...e, amount: e.amount_pkr, iso: type === 'transfer' ? '' : e.date };
        const input = { do: 'add', type, amount: e.amount_pkr, date: e.date, notes: e.notes, ...(type === 'transfer' ? { from_account: e.from_account, to_account: e.to_account } : { account: e.account }), ...(type === 'lending' ? { person: e.person, lending_type: e.lending_type } : {}), ...(type === 'expense' ? { item: e.item, category: e.category } : {}), ...(pay ? { payment_id: pay.id } : {}), ...(c.separate === true ? { separate: true } : {}) };
        ops.push({ op: 'add', type, month: e.month_tab, f, pay, separate: c.separate === true, input });
      } else throw fail(400, '"do" must be add, change or remove');
    }

    /* Could this already be there? */
    const notes = [];
    const targeted = new Set(ops.map((o) => o.id).filter(Boolean));
    const adds = ops.filter((o) => o.op === 'add');
    const near = (a, b, days = 1) => !a || !b || Math.abs(Date.parse(a) - Date.parse(b)) <= days * DAY;
    const already = (text, op, how) => {
      if (!op.separate) throw fail(409, `${text} ${how} If the user clearly said this is another one, add "separate": true`);
      notes.push(`Looks like one that is already there: ${text}`);
    };
    for (const op of adds) {
      if (adds.some((o) => o !== op && mark(o.type, o.f) === mark(op.type, op.f) && !o.separate && !op.separate)) throw fail(400, 'The same entry is in there twice. If it really happened twice, add "separate": true to both');
      const twin = rowsOf(await sheet(op.month), op.type).find((r) => !targeted.has(r.id) && same(r.amount, op.f.amount) && sameAccounts(op.type, r, op.f) && near(r.iso, op.f.iso) && (op.type !== 'lending' || (low(r.lending_type) === low(op.f.lending_type) && low(r.person) === low(op.f.person))));
      if (twin) already(`The sheet already has ${describe(op.type, twin)}.`, op, `Its id is ${twin.id}. Change that one if something is wrong, or tell the user it is already there.`);
      const pay = !op.pay && payments.find((p) => !ops.some((o) => o.pay?.id === p.id) && same(p.amount, op.f.amount) && near(p.date, op.f.date, 3) && (op.type === 'transfer' || !p.account || low(p.account) === low(op.f.account)));
      if (pay) already(`A payment of ${rs(pay.amount)} (${cut(pay.item || pay.from, 80)}, ${pay.date}) is already waiting to be sorted.`, op, `If it is the same money, use "payment_id": "${pay.id}".`);
    }
    // A shared cost is split into parts. Together they may be one payment that is already there.
    for (const from of new Set(adds.map((o) => low(o.f.account)).filter(Boolean))) {
      const parts = adds.filter((o) => !o.pay && low(o.f.account) === from && (o.type === 'expense' || o.f.lending_type === 'Lent'));
      if (parts.length < 2) continue;
      const total = parts.reduce((n, o) => n + o.f.amount, 0);
      const [op] = parts;
      const whole = rowsOf(await sheet(op.month), 'expense').find((r) => !targeted.has(r.id) && low(r.account) === from && same(r.amount, total) && near(r.iso, op.f.iso));
      if (whole) already(`These parts add up to ${describe('expense', whole)}, which is already in the sheet.`, op, `If it is the same payment, change that entry (id ${whole.id}) to the user's own share and add only the rest.`);
      const pay = payments.find((p) => !ops.some((o) => o.pay?.id === p.id) && low(p.account) === from && same(p.amount, total) && near(p.date, op.f.date, 3));
      if (pay) already(`These parts add up to a waiting payment of ${rs(pay.amount)} (${cut(pay.item || pay.from, 80)}, ${pay.date}).`, op, `If it is the same money, put "payment_id": "${pay.id}" on one of the parts.`);
    }
    const open = new Set(cards(except));
    if (ops.some((o) => open.has(signature(o)))) throw fail(409, 'A card with one of these changes is already waiting for the user. They can say yes or no to that one first');

    // Entries that look like the chosen one. They are named on the card, so the owner sees which one stays.
    const similar = [];
    for (const op of ops.filter((o) => o.op !== 'add' && o.type !== 'income')) {
      for (const r of rowsOf(await sheet(op.month), op.type)) {
        if (!targeted.has(r.id) && same(r.amount, op.was.amount) && sameAccounts(op.type, r, op.was)) similar.push(describe(op.type, r));
      }
    }
    for (const s of new Set(similar)) notes.push(`Looks alike and stays as it is: ${s}`);

    const label = { date: (f) => f.iso, amount: (f) => rs(f.amount) };
    const lines = ops.map((o) => {
      if (o.op === 'remove') return `Remove ${describe(o.type, o.was)}`;
      if (o.op === 'change') return `Change ${describe(o.type, o.was)}: ${o.changed.map((k) => `${k.replace('_', ' ')} becomes ${(label[k] || ((f) => cut(f[k], 90) || 'empty'))(o.f)}`).join(', ')}`;
      const paid = o.pay ? ` (sorts the waiting payment “${cut(o.pay.item || o.pay.from, 60)}”${same(o.pay.amount, o.f.amount) ? '' : ` of ${rs(o.pay.amount)}`})` : '';
      return `Add ${describe(o.type, o.f)}${paid}`;
    });

    // Balances after, when it all happens on one month's page.
    const months = [...new Set(ops.map((o) => (o.type === 'lending' ? monthOf(o.f.iso || o.was?.iso || today()) : o.month)))];
    const balances = [];
    if (months.length === 1) {
      const move = new Map();
      const add = (pairs) => pairs.forEach(([a, n]) => move.set(low(a), (move.get(low(a)) || 0) + n));
      for (const o of ops) {
        if (o.op !== 'add') add(effect(o.type, o.was, -1));
        if (o.op !== 'remove') add(effect(o.type, o.f));
      }
      for (const a of (await sheet(months[0])).accounts_list || []) {
        const n = move.get(low(a.name));
        if (n && Math.abs(n) >= 0.01) balances.push(`${a.name}: ${rs(a.balance_num)} becomes ${rs(a.balance_num + n)}`);
      }
    }
    return { ops, lines, notes, similar, balances, month: months.length === 1 ? months[0] : '', changes: ops.map((o) => o.input), sheets };
  }

  const marksIn = (summary, type) => {
    const n = new Map();
    for (const r of rowsOf(summary, type)) n.set(mark(type, r), (n.get(mark(type, r)) || 0) + 1);
    return (m) => n.get(m) || 0;
  };

  // Answers { ok, text }. An error with statusCode 502 means nothing was sent, so it can be tried again.
  async function run(stored, key) {
    const p = await plan(stored.changes, { except: key });
    if (JSON.stringify(p.lines) !== JSON.stringify(stored.lines)) throw fail(409, 'The sheet has changed since you saw this');
    // Rows first: if one of them is not as expected, nothing gets added either.
    const order = [...p.ops.filter((o) => o.op !== 'add'), ...p.ops.filter((o) => o.op === 'add')];
    let stopped = false;
    for (const o of order) {
      if (stopped) { o.why = 'not tried, because the one before it did not go through'; o.refused = true; continue; }
      const id = `${key}-${p.ops.indexOf(o) + 1}`;
      try {
        const r = await save(o.op === 'add'
          ? { ...(o.pay ? { pending_id: o.pay.id } : { key: id }), entry: { ...o.input, entry_type: o.type } }
          : { key: id, change: { entry_type: o.type, row_op: o.op, month_tab: o.month, row: o.row, expected: o.before, values: o.values || [], amount_pkr: o.f.amount, summary: p.lines[p.ops.indexOf(o)] } });
        if (!r.saved) o.why = r.error || 'n8n did not confirm it';
        o.refused = Boolean(r.error);
      } catch (err) {
        o.why = err.message;
      }
      stopped = Boolean(o.why);
    }

    // What the sheet says now decides what is reported, not what n8n answered.
    const after = new Map();
    for (const month of p.sheets.keys()) {
      after.set(month, await read(month).catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => read(month))).catch(() => null));
    }
    const sum = (type, month, m) => p.ops.filter((o) => o.type === type && o.month === month && !o.why).reduce((n, o) => n + (o.op !== 'remove' && mark(type, o.f) === m ? 1 : 0) - (o.op !== 'add' && mark(type, o.was) === m ? 1 : 0), 0);
    for (const o of p.ops) {
      const now = after.get(o.month);
      // Told no, or never sent: someone else's edit must not make it look done.
      if (o.refused) { o.done = false; continue; }
      if (!now) { o.done = null; continue; }
      const [had, has] = [marksIn(p.sheets.get(o.month), o.type), marksIn(now, o.type)];
      if (o.op === 'change') {
        const r = rowsOf(now, o.type).find((x) => x.row === o.row);
        o.done = Boolean(r) && mark(o.type, r) === mark(o.type, o.f) && r.id !== o.id;
      } else {
        const m = mark(o.type, o.f);
        const want = sum(o.type, o.month, m) + (o.why ? (o.op === 'add' ? 1 : -1) : 0);
        // A new entry may already sit in the emptied row.
        const there = rowsOf(now, o.type).find((x) => x.row === o.row);
        o.done = o.op === 'add' ? has(m) - had(m) >= want : has(m) - had(m) <= want && (!there || p.ops.some((a) => a.op === 'add' && mark(a.type, a.f) === mark(o.type, there)));
      }
    }
    const past = (o) => p.lines[p.ops.indexOf(o)].replace(/^Add /, 'Added ').replace(/^Remove /, 'Removed ').replace(/^Change /, 'Changed ');
    const yes = p.ops.filter((o) => o.done);
    const no = p.ops.filter((o) => !o.done);
    const bullets = (list, show) => list.map((o) => `- ${show(o)}`).join('\n');
    const shown = after.get(p.month) || [...after.values()].find(Boolean);
    const now = shown ? `\n\nBalances now (${shown.month_tab}): ${(shown.accounts_list || []).map((a) => `${a.name} ${rs(a.balance_num)}`).join(', ')}.` : '';
    if (!no.length) return { ok: true, text: `It's in your sheet, I checked:\n${bullets(yes, past)}${now}` };
    if (no.some((o) => o.done === null)) return { ok: false, text: `I sent this, but I couldn't read the sheet back, so I can't say it worked. Please check it before asking again:\n${bullets(no, (o) => p.lines[p.ops.indexOf(o)])}` };
    return { ok: false, text: `${yes.length ? `Only part of this is in your sheet:\n${bullets(yes, past)}\n\nNot done:` : 'Nothing was changed in your sheet:'}\n${bullets(no, (o) => `${p.lines[p.ops.indexOf(o)]} (${o.why || 'it is not in the sheet'})`)}${now}` };
  }

  // Everything that can be changed, with the ids plan() accepts.
  async function find(month, query = '') {
    const s = await read(month || monthOf(today()));
    const words = low(query).split(/[\s,]+/).filter(Boolean);
    const hit = (text) => words.every((w) => low(text).replace(/,/g, '').includes(w));
    const list = (rows, show) => rows.filter((r) => hit(show(r))).map((r) => `- ${show(r)}`).join('\n') || '- none';
    const entry = (type) => list(rowsOf(s, type), (r) => `[${r.id}] ${describe(type, r)}`);
    return [
      `Page: ${s.month_tab}${words.length ? `, only what matches "${cut(query, 60)}"` : ''}. The text in [ ] is the id. Newest first.`,
      `Spending:\n${entry('expense')}`,
      `Moves between accounts:\n${entry('transfer')}`,
      `Lent, borrowed and paid back (all months):\n${entry('lending')}`,
      `Income rows on this page:\n${entry('income')}`,
      `Payments waiting to be sorted, not in the sheet yet:\n${list(waiting(), (w) => `[payment_id ${w.id}] ${rs(w.amount)}, ${cut(w.item || w.from, 80)}, ${w.date}, ${w.account || 'account unknown'}${w.notes ? `, “${cut(w.notes, 90)}”` : ''}`)}`,
    ].join('\n');
  }

  return { plan, run, find };
}

module.exports = { createBudgetChanges, rowsOf, describe, signature, TABLES };
