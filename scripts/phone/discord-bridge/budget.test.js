'use strict';

// Budget changes from start to finish: the real bridge, the real code from WF3, WF5 and WF6, and a pretend sheet.
// Needs discord.js installed. Run: node --test --test-force-exit budget.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const flows = [process.env.WORKFLOWS_DIR, path.join(__dirname, '../workflows'), path.join(__dirname, '../../../workflows')].find((d) => d && fs.existsSync(path.join(d, '03-sheets-writer-cleanup.json')));
const flow = (file) => JSON.parse(fs.readFileSync(path.join(flows, file), 'utf8')).nodes;
const [WF3, WF5, WF6] = ['03-sheets-writer-cleanup.json', '05-clarification-resolver-agent.json', '06-budget-balance-reader.json'].map(flow);
// Runs one Code node as n8n does. seen: what earlier nodes gave.
const code = (nodes, name, input, seen = {}) => {
  const $ = (n) => ({ first: () => ({ json: seen[n] }) });
  return new Function('$', '$input', nodes.find((n) => n.name === name).parameters.jsCode)($, { first: () => ({ json: input }), all: () => [{ json: input }] })[0].json;
};

/* The sheet */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pkt = new Date(Date.now() + 5 * 3600 * 1000);
const M = `${MONTHS[pkt.getUTCMonth()]} ${pkt.getUTCFullYear()}`; // this month's page
const ISO = pkt.toISOString().slice(0, 10);
const DAY = `${MONTHS[pkt.getUTCMonth()]} ${pkt.getUTCDate()}, ${pkt.getUTCFullYear()}`;
const LEND = 'Lending & Borrowing';
let tabs;
let writes = [];
const num = (v) => Number(String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0] || 0);
const col = (c) => c.charCodeAt(0) - 65;
const show = (tab, r, c) => {
  const v = tabs[tab]?.[r]?.[c] ?? '';
  if (String(v).startsWith('=IF(A')) return tabs[tab][r][0] ? String(tabs[tab][r][0]).replace(/^(\w{3}) \d+, (\d{4})$/, '$1 $2') : '';
  return typeof v === 'number' ? `${v.toLocaleString('en-US')} PKR` : v;
};
const put = (tab, r, from, cells) => {
  tabs[tab][r] ??= [];
  cells.forEach((v, i) => { if (v !== null) tabs[tab][r][col(from) + i] = v; });
};
const area = (range) => {
  const m = decodeURIComponent(range).match(/^'(.+)'!([A-Z])(\d+):([A-Z])(\d+)$/);
  return { tab: m[1], c1: m[2], r1: +m[3], c2: m[4], r2: +m[5] };
};
function values(range) {
  const { tab, c1, r1, c2, r2 } = area(range);
  if (!tabs[tab]) return null;
  const rows = [];
  for (let r = r1; r <= r2; r += 1) {
    const cells = [];
    for (let c = col(c1); c <= col(c2); c += 1) cells.push(show(tab, r, c));
    while (cells.length && cells.at(-1) === '') cells.pop();
    rows.push(cells);
  }
  while (rows.length && !rows.at(-1).length) rows.pop();
  return rows;
}
const NAMES = ['Savings / Investment', 'Current Account', 'Online Wallets', 'Cash'];
function balances(tab) {
  const sum = (t, r1, r2, c, test) => { let n = 0; for (let r = r1; r <= r2; r += 1) if (tabs[t][r] && test(tabs[t][r])) n += num(tabs[t][r][c]); return n; };
  NAMES.forEach((a, i) => {
    const lend = (...types) => sum(LEND, 9, 200, 5, (r) => r[4] === a && types.includes(r[3]));
    const total = sum(tab, 9, 12, 2, (r) => r[1] === a) + sum(tab, 25, 44, 9, (r) => r[8] === a) - sum(tab, 25, 44, 9, (r) => r[7] === a) + lend('Borrowed', 'Received Back') - lend('Lent', 'Repaid (I Paid Back)') - sum(tab, 25, 124, 3, (r) => r[2] === a);
    tabs[tab][17 + i] = [a, '', '', '', '', total];
  });
}
const balance = (a) => { balances(M); return tabs[M].find((r, i) => i >= 17 && i <= 20 && r?.[0] === a)[5]; };
function fresh() {
  tabs = { [M]: [], [LEND]: [], 'Jan 2030': [] };
  NAMES.forEach((a, i) => put(M, 9 + i, 'A', ['Initial Money', a, [50000, 10000, 5000, 1000][i], '']));
  [['Salary', NAMES[1]], ['Pocket Money', NAMES[3]], ['Profits', NAMES[0]], ['Others', NAMES[3]]].forEach(([s, a], i) => put('Jan 2030', 9 + i, 'A', [s, a, 0, '']));
  put(M, 25, 'H', ['Current Account', 'Online Wallets', 570, '']);
  put(M, 26, 'H', ['Savings / Investment', 'Online Wallets', 3000, 'Transaction ID: TXN0001; Sender Bank: BANK-0000']);
  put(M, 27, 'H', ['Savings / Investment', 'Online Wallets', 3000, 'From account ********0000 to *******1111.']);
  put(M, 25, 'A', [DAY, 'Dining Out & Snacks', 'Cash', 110, 'oreo', '']);
  put(LEND, 9, 'A', [DAY, '=IF(A9="","",TEXT(A9,"mmm yyyy"))', 'Saad', 'Borrowed', 'Online Wallets', 500, 'Barber']);
  writes = [];
}

/* n8n. mode: ok | lost (writes, never confirms) | gone (never writes nor confirms) | off */
let mode = 'ok';
let beforeWrite = null; // someone else touching the sheet just before WF3 does
let base;
function summary(month) {
  if (!tabs[month]) return null;
  balances(month);
  const cfg = { budget_spreadsheet_id: 'sheet' };
  const urls = code(WF6, 'Build batchGet URL', {}, { 'Webhook (Budget Summary)': { query: { month } }, 'Config (Secret & Budget Sheet)': cfg });
  const ranges = [...new URL(urls.batch_url).searchParams.getAll('ranges')];
  return code(WF6, 'Format Budget Summary JSON', { valueRanges: ranges.map((r) => ({ values: values(r) })) }, { 'Build batchGet URL': urls });
}
function writer(tx) {
  const built = code(WF3, 'Build Budget Sheet Payload', {}, { 'Execute Workflow Trigger': tx, 'Config (Bridge & Budget Sheet)': { budget_spreadsheet_id: 'sheet' } });
  const seen = { 'Build Budget Sheet Payload': built };
  if (built.row_change) {
    assert.ok(built.row_url.endsWith(encodeURIComponent(built.sheet_range)));
    const checked = code(WF3, 'Check Row Is The Same', { values: values(built.sheet_range) }, seen);
    if (!checked.row_ok) return checked;
    const { tab, c1, r1 } = area(built.sheet_range);
    put(tab, r1, c1, built.values[0]);
    writes.push(built.sheet_range);
    return code(WF3, 'Row Result', { updatedRange: built.sheet_range });
  }
  assert.equal(built.should_write, true);
  const { tab, c1, r1 } = area(built.sheet_range);
  const at = r1 + Math.max(1, values(built.sheet_range).length);
  put(tab, at, c1, built.values[0]);
  writes.push(`${tab}!${c1}${at}`);
  return {};
}
const n8n = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', async () => {
    if (mode === 'off') return res.writeHead(500).end('{}');
    if (req.method === 'GET') {
      const s = summary(new URL(req.url, 'http://x').searchParams.get('month'));
      return s ? res.writeHead(200).end(JSON.stringify(s)) : res.writeHead(500).end('{}');
    }
    if (req.url !== '/reply') return res.writeHead(200).end('{}');
    res.writeHead(200).end('{}');
    if (mode === 'gone') return;
    const body = JSON.parse(raw);
    beforeWrite?.();
    const entry = code(WF5, 'Pass Structured UI Entry', {}, { 'Webhook (Discord Reply)': { body } });
    const out = writer(entry);
    if (mode === 'lost') return;
    const expr = WF5.find((n) => n.name === 'POST /discord/resolve (Resolved)').parameters.jsonBody.slice(3, -2);
    await call('/discord/resolve', JSON.parse(new Function('$json', '$', `return ${expr}`)(out, () => ({ first: () => ({ json: entry }) }))));
  });
});
const agentServer = http.createServer((req, res) => { req.resume(); res.writeHead(200).end('{"ok":true,"verdict":"match","reason":"Same"}'); });

const SECRET = 'test-secret';
async function call(route, body) {
  const res = await fetch(base + route, { method: body ? 'POST' : 'GET', headers: { 'X-Bridge-Secret': SECRET, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { http: res.status, ...(await res.json()) };
}
const until = async (fn, what) => {
  for (let i = 0; i < 200; i += 1) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out: ${what}`);
};
const card = (changes) => call('/discord/assistant-approve', { action_type: 'budget_change', title: 'x', payload: { changes }, request: 'please' });
const decide = async (id, action = 'yes') => {
  const r = await call(`/app/approvals/${id}`, { action });
  if (r.status === 'failed') r.said = (await chat()).at(-1).text;
  return r;
};
const chat = async () => (await call('/app/state')).messages;
const stored = async (id) => (await call('/app/state')).approvals.find((a) => a.id === id);
const idOf = async (text) => (await call('/budget/entries')).text.split('\n').find((l) => l.includes(text)).match(/\[(?:payment_id )?([^\]]+)\]/)[1];
const add = (type, amount, rest) => ({ do: 'add', type, amount, ...rest });
const food = { item: 'Food with Hina', category: 'Dining Out & Snacks', account: 'Online Wallets' };
const back = { person: 'Hina', lending_type: 'Received Back' };
let db;

test.before(async () => {
  fresh();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-test-'));
  await new Promise((r) => n8n.listen(0, '127.0.0.1', r));
  await new Promise((r) => agentServer.listen(0, '127.0.0.1', r));
  const spare = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => spare.once('listening', r));
  const port = spare.address().port;
  await new Promise((r) => spare.close(r));
  base = `http://127.0.0.1:${port}`;
  const hook = `http://127.0.0.1:${n8n.address().port}`;
  Object.assign(process.env, {
    AGENT_URL: `http://127.0.0.1:${agentServer.address().port}`, BRIDGE_PORT: String(port), BRIDGE_HOST: '127.0.0.1', BRIDGE_SHARED_SECRET: SECRET, WATCH: '0', BUDGET_WAIT_MS: '1500',
    STATE_DB_PATH: path.join(dir, 'state.db'), WORKSPACE_DIR: path.join(dir, 'ws'), EXTRACT_SCRIPT: path.join(dir, 'none.py'), BACKUP_DIR: path.join(dir, 'b'),
    DISCORD_BOT_TOKEN: '', DISCORD_ASSISTANT_BOT_TOKEN: '', DISCORD_CHANNEL_ID: 'budget', DISCORD_ASSISTANT_CHANNEL_ID: 'chan',
    N8N_ASSISTANT_WEBHOOK_URL: `${hook}/chat`, N8N_APPROVAL_EXECUTE_WEBHOOK_URL: `${hook}/approval`, N8N_REPLY_WEBHOOK_URL: `${hook}/reply`, N8N_SUMMARY_WEBHOOK_URL: `${hook}/summary`,
  });
  require('./index.js');
  await until(() => fetch(`${base}/healthz`).then((r) => r.ok, () => false), 'bridge up');
  db = new DatabaseSync(process.env.STATE_DB_PATH);
});
test.beforeEach(() => {
  mode = 'ok';
  beforeWrite = null;
  fresh();
  db.exec("DELETE FROM pending_approvals; DELETE FROM pending_clarifications; DELETE FROM app_messages");
});

test('one of two transfers of 3000 is removed, and the other one stays', async () => {
  const id = await idOf('From account ********0000');
  const { approval_id: a } = await card([{ do: 'remove', id }]);
  const shown = (await stored(a)).payload;
  assert.deepEqual(shown.lines, ['Remove Rs 3,000 moved from Savings / Investment to Online Wallets, “From account ********0000 to *******1111.”']);
  assert.match(shown.notes[0], /stays as it is: Rs 3,000 .*TXN0001/);
  assert.deepEqual(shown.balances, ['Savings / Investment: Rs 44,000 becomes Rs 47,000', 'Online Wallets: Rs 12,070 becomes Rs 9,070']);
  assert.deepEqual(writes, [], 'nothing before the yes');

  assert.partialDeepStrictEqual(await decide(a), { status: 'approved' });
  assert.deepEqual(writes, [`'${M}'!H27:K27`]);
  assert.deepEqual(tabs[M][27].slice(7), ['', '', '', '']);
  assert.match(tabs[M][26][10], /TXN0001/);
  const said = (await chat()).at(-1).text;
  assert.match(said, /It's in your sheet, I checked:\n- Removed Rs 3,000/);
  assert.match(said, /Savings \/ Investment Rs 47,000, .*Online Wallets Rs 9,070/);
  // The other tables on the same rows were not touched.
  assert.equal(tabs[M][25][4], 'oreo');

  assert.equal((await decide(a)).http, 409);
  assert.equal((await card([{ do: 'remove', id }])).http, 409, 'it is gone, so it can not be removed again');
  assert.equal(writes.length, 1);
});

test('a shared meal: my share is spending, the rest is lent and comes back', async () => {
  const { approval_id: a } = await card([
    add('expense', 400, food), add('lending', 350, { person: 'Hina', lending_type: 'Lent', account: 'Online Wallets', notes: 'food' }),
    add('lending', 300, { ...back, account: 'Online Wallets' }), add('lending', 50, { ...back, account: 'Cash' }),
    add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' }),
  ]);
  const [online, cash] = [balance('Online Wallets'), balance('Cash')];
  assert.deepEqual((await stored(a)).payload.balances, [`Online Wallets: Rs ${online.toLocaleString('en-US')} becomes Rs ${(online - 450).toLocaleString('en-US')}`, `Cash: Rs ${cash} becomes Rs ${cash - 40}`]);
  assert.partialDeepStrictEqual(await decide(a), { status: 'approved' });
  assert.equal(writes.length, 5);
  assert.deepEqual([balance('Online Wallets') - online, balance('Cash') - cash], [-750 + 300, 50 - 90]);
  assert.deepEqual(tabs[M][26].slice(0, 6), [DAY, 'Dining Out & Snacks', 'Online Wallets', 400, 'Food with Hina', '']);
  assert.deepEqual(tabs[LEND].slice(10, 13).map((r) => [r[2], r[3], r[4], r[5]]), [['Hina', 'Lent', 'Online Wallets', 350], ['Hina', 'Received Back', 'Online Wallets', 300], ['Hina', 'Received Back', 'Cash', 50]]);
});

test('the same meal when the bank email already put it in the sheet: corrected, not added twice', async () => {
  put(M, 26, 'A', [DAY, 'Dining Out & Snacks', 'Online Wallets', 750, 'Transfer to Zed Example', 'me+bilal room']);
  const at = new Date().toISOString();
  db.prepare("INSERT INTO pending_clarifications (discord_message_id, email_message_id, channel_id, extracted_json, status, created_at, updated_at) VALUES ('wait1', 'mail1', 'budget', ?, 'pending', ?, ?)")
    .run(JSON.stringify({ amount_pkr: 300, date: ISO, sender: 'Bilal Noor Test', item: 'Received from Bilal Noor Test', account: 'Online Wallets' }), at, at);
  const lent = add('lending', 350, { person: 'Bilal', lending_type: 'Lent', account: 'Online Wallets' });
  const twice = await card([add('expense', 400, food), lent]);
  assert.equal(twice.http, 409);
  assert.match(twice.error, /add up to Rs 750 for Transfer to Zed Example/);
  const unsorted = await card([add('lending', 300, { ...back, account: 'Online Wallets' })]);
  assert.match(unsorted.error, /already waiting to be sorted.*"payment_id": "wait1"/);

  const id = await idOf('Zed Example');
  const online = balance('Online Wallets');
  const { approval_id: a } = await card([
    { do: 'change', id, set: { amount: 400 } }, lent, add('lending', 300, { ...back, person: 'Bilal', account: 'Online Wallets', payment_id: 'wait1' }),
    add('lending', 50, { ...back, person: 'Bilal', account: 'Cash' }), add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' }),
  ]);
  assert.match((await stored(a)).payload.lines[0], /^Change Rs 750 for Transfer to Zed Example.*: amount becomes Rs 400$/);
  assert.partialDeepStrictEqual(await decide(a), { status: 'approved' });
  assert.deepEqual(tabs[M][26].slice(0, 6), [DAY, 'Dining Out & Snacks', 'Online Wallets', 400, 'Transfer to Zed Example', 'me+bilal room'], 'only the amount changed');
  assert.equal(balance('Online Wallets') - online, 300, 'the 750 was already out');
  assert.equal((await call('/app/budget')).pending.length, 0, 'the waiting payment is sorted');
});

test('no means nothing is written, also when typed', async () => {
  const snack = add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' });
  const one = await card([snack]);
  assert.equal((await decide(one.approval_id, 'no')).status, 'cancelled');
  assert.equal((await decide(one.approval_id)).http, 409);
  const two = await card([snack]);
  await call('/app/chat', { text: 'No.' });
  await until(async () => (await stored(two.approval_id)).status === 'cancelled', 'cancelled by chat');
  await until(async () => /left your budget as it is/.test((await chat()).at(-1).text), 'said so');
  assert.deepEqual(writes, []);
});

test('a typed yes counts only when it can mean nothing else', async () => {
  const snack = (amount) => add('expense', amount, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' });
  const one = await card([snack(90)]);
  await call('/app/chat', { text: 'YES' });
  await until(async () => (await stored(one.approval_id)).status === 'approved', 'approved by chat');
  assert.equal(writes.length, 1);
  const two = await card([snack(70)]);
  await call('/app/chat', { text: 'what is the weather' });
  await call('/app/chat', { text: 'yes' });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await stored(two.approval_id)).status, 'pending', 'the yes could be about the weather');
  assert.equal(writes.length, 1);
});

test('asking twice, or tapping twice, writes once', async () => {
  const snack = add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' });
  const both = await Promise.all([card([snack]), card([{ ...snack, item: 'Chips' }])]);
  assert.deepEqual(both.map((r) => r.http).sort(), [200, 409], 'one card at a time for the same thing');
  const { approval_id: a } = both.find((r) => r.approval_id);
  assert.deepEqual((await Promise.all([decide(a), decide(a), decide(a)])).map((r) => r.http).sort(), [200, 409, 409]);
  const again = await card([snack]);
  assert.equal(again.http, 409);
  assert.match(again.error, /already has Rs 90/);
  assert.equal(writes.length, 1);
  const really = await card([{ ...snack, separate: true }]);
  assert.match((await stored(really.approval_id)).payload.notes[0], /already there/);
  assert.partialDeepStrictEqual(await decide(really.approval_id), { status: 'approved' });
  assert.equal(writes.length, 2);
});

test('a row that changed is left alone, and nothing else is written either', async () => {
  const id = await idOf('oreo');
  const changes = [{ do: 'remove', id }, add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' })];
  const one = await card(changes);
  put(M, 25, 'A', [null, null, null, 120]);
  assert.equal((await decide(one.approval_id)).status, 'failed');
  assert.match((await chat()).at(-1).text, /Nothing was changed.*Look it up again/);

  // Changed in the last moment, after everything was checked once more.
  const two = await card([{ do: 'remove', id: await idOf('oreo') }, changes[1]]);
  beforeWrite = () => put(M, 25, 'A', [null, null, null, 130]);
  assert.equal((await decide(two.approval_id)).status, 'failed');
  const said = (await chat()).at(-1).text;
  assert.match(said, /Nothing was changed in your sheet:\n- Remove .*that row has changed since you saw it/);
  assert.match(said, /Add Rs 90.*not tried/);
  assert.deepEqual(writes, []);
  assert.equal(tabs[M][25][3], 130);
});

test('when n8n says nothing, the sheet decides what is reported', async () => {
  const snack = add('expense', 90, { item: 'Snacks', category: 'Dining Out & Snacks', account: 'Cash' });
  mode = 'lost';
  const one = await card([snack]);
  assert.partialDeepStrictEqual(await decide(one.approval_id), { status: 'approved' });
  assert.equal(writes.length, 1);

  mode = 'gone';
  const two = await card([{ ...snack, amount: 60 }]);
  assert.equal((await decide(two.approval_id)).status, 'failed');
  assert.match((await chat()).at(-1).text, /Nothing was changed in your sheet:\n- Add Rs 60/);

  mode = 'ok';
  const three = await card([{ ...snack, amount: 40 }]);
  mode = 'off';
  const failed = await decide(three.approval_id);
  assert.deepEqual([failed.http, (await stored(three.approval_id)).status], [502, 'pending']);
  mode = 'ok';
  assert.partialDeepStrictEqual(await decide(three.approval_id), { status: 'approved' });
  assert.equal(writes.length, 2);
});

test('lending rows keep their month formula, and corrections touch only what changed', async () => {
  const one = await card([{ do: 'change', id: await idOf('Saad'), set: { account: 'cash', amount: 450 } }]);
  assert.partialDeepStrictEqual(await decide(one.approval_id), { status: 'approved' });
  assert.deepEqual(tabs[LEND][9], [DAY, '=IF(A9="","",TEXT(A9,"mmm yyyy"))', 'Saad', 'Borrowed', 'Cash', 450, 'Barber']);
  const two = await card([{ do: 'remove', id: await idOf('Saad') }]);
  assert.partialDeepStrictEqual(await decide(two.approval_id), { status: 'approved' });
  assert.deepEqual(tabs[LEND][9], ['', '=IF(A9="","",TEXT(A9,"mmm yyyy"))', '', '', '', '', '']);
});

test('income goes on its own row, and is not invented where the page has none', async () => {
  const pay = add('income', 5000, { source: 'salary', date: '2030-01-05' });
  const { approval_id: a } = await card([pay]);
  assert.partialDeepStrictEqual(await decide(a), { status: 'approved' });
  assert.deepEqual(tabs['Jan 2030'][9], ['Salary', 'Current Account', 5000, '']);
  const more = await card([{ ...pay, amount: 1000 }]);
  assert.match((await stored(more.approval_id)).payload.lines[0], /Salary: Rs 5,000 into Current Account: amount becomes Rs 6,000/);
  assert.match((await card([{ ...pay, account: 'Cash' }])).error, /already holds Rs 5,000/);
  assert.match((await card([add('income', 5000, { source: 'Salary' })])).error, /no income row called "Salary".*Initial Money/);
});

test('wrong requests are refused in words the assistant can use', async () => {
  const id = await idOf('oreo');
  for (const [changes, why] of [
    [[], /at least one/], [[{ do: 'erase', id }], /add, change or remove/], [[{ do: 'remove', id: 'oreo' }], /find_budget_entries/], [[{ do: 'remove', id: id.replace(/.{6}$/, 'aaaaaa') }], /Look it up again/],
    [[{ do: 'remove', id }, { do: 'change', id, set: { amount: 5 } }], /twice/], [[{ do: 'change', id, set: { amount: 110 } }], /already says/], [[{ do: 'change', id, set: { person: 'Ali' } }], /can't be changed/],
    [[{ do: 'change', id, set: { date: '2030-01-05' } }], /another month/], [[add('expense', 5, { item: 'x', category: 'Yachts', account: 'Cash' })], /category/], [[add('expense', 5, { item: 'x', category: 'Tax', account: 'Cash', date: '2031-01-05' })], /can't be read/],
    [[add('lending', 5, { ...back, account: 'Cash', payment_id: 'nope' })], /waiting/], [Array(13).fill({ do: 'remove', id }), /At most 12/],
  ]) {
    const r = await call('/budget/plan', { changes });
    assert.ok(r.http >= 400, JSON.stringify(changes));
    assert.match(r.error, why);
  }
  assert.deepEqual(writes, []);
});
