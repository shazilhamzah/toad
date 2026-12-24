'use strict';

// Payments in Discord and in Toad at the same time, with a fake Discord and a fake n8n. Needs discord.js installed.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 100; i += 1) { const v = await fn(); if (v) return v; await sleep(30); } throw new Error(`timed out: ${what}`); };

const sent = [];
let client;
class FakeClient extends EventEmitter {
  constructor() {
    super();
    client = this;
    this.user = { id: 'bot', tag: 'bot' };
    this.application = { commands: { set: async () => {} } };
    this.guilds = { cache: new Map() };
    const channel = {
      id: 'budget',
      async send(payload) { const m = { id: `m${sent.length + 1}`, payload, edits: [], edit: async (p) => { m.edits.push(p); return m; }, reply: async () => m, react: async () => {}, reactions: { cache: new Map() } }; sent.push(m); return m; },
      messages: { fetch: async (id) => sent.find((m) => m.id === id) || Promise.reject(new Error('no message')) },
    };
    this.channels = { fetch: async () => channel };
  }
  async login() { setImmediate(() => this.emit('clientReady')); }
  destroy() {}
}
const lib = require.resolve('discord.js');
require.cache[lib] = { ...require.cache[lib], id: lib, loaded: true, exports: { ...require(lib), Client: FakeClient } };

const n8n = { status: 200, posts: [], sheet: { ok: true, month_tab: 'Dec 2026', overview: {}, accounts_list: [{ name: 'Cash', balance: '900 PKR', balance_num: 900 }] } };
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.method === 'GET') return n8n.sheet ? res.end(JSON.stringify(n8n.sheet)) : res.writeHead(500).end('{}');
    n8n.posts.push(JSON.parse(raw));
    res.writeHead(n8n.status).end('{}');
  });
});
let base;
let db;
const call = async (route, body) => {
  const res = await fetch(base + route, { method: body ? 'POST' : 'GET', headers: { 'X-Bridge-Secret': 's', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { http: res.status, ...(await res.json()) };
};
const status = (id) => db.prepare('SELECT status FROM pending_clarifications WHERE discord_message_id = ?').get(id)?.status;
const title = (p) => p.embeds[0].data.title;
let n = 0;
const ask = async () => (await call('/discord/clarify', { message_id: `mail-${(n += 1)}`, extracted: { amount_pkr: 500, date: '2026-12-20', sender: 'Bank' } })).discord_message_id;
// The form in Discord, sent.
function submit(id) {
  const it = {
    user: { id: 'me' }, customId: `bb:submit_expense:${id}`, message: sent.find((m) => m.id === id), said: [],
    isChatInputCommand: () => false, isButton: () => false, isStringSelectMenu: () => false, isModalSubmit: () => true, isRepliable: () => true,
    fields: { getTextInputValue: (k) => ({ amount_pkr: '500', date: '2026-12-20', notes: '', item: 'Lunch' })[k] },
    reply: async (p) => { it.said.push(p.content); }, followUp: async (p) => { it.said.push(p.content); }, deferUpdate: async () => {},
  };
  client.emit('interactionCreate', it);
  return it;
}
const lunch = { entry_type: 'expense', amount: 500, date: '2026-12-20', item: 'Lunch', category: 'Food & Groceries', account: 'Cash' };

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const hook = `http://127.0.0.1:${server.address().port}`;
  const spare = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => spare.once('listening', r));
  const { port } = spare.address();
  await new Promise((r) => spare.close(r));
  base = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    BRIDGE_PORT: String(port), BRIDGE_HOST: '127.0.0.1', BRIDGE_SHARED_SECRET: 's', STATE_DB_PATH: path.join(dir, 'state.db'), WORKSPACE_DIR: path.join(dir, 'ws'), BACKUP_DIR: dir, SYNC: '0', WATCH: '0',
    DISCORD_BOT_TOKEN: 'fake', DISCORD_ASSISTANT_BOT_TOKEN: '', DISCORD_CHANNEL_ID: 'budget', DISCORD_ASSISTANT_CHANNEL_ID: 'chan', DISCORD_ALLOWED_USER_IDS: 'me', AGENT_URL: hook,
    N8N_ASSISTANT_WEBHOOK_URL: `${hook}/chat`, N8N_APPROVAL_EXECUTE_WEBHOOK_URL: `${hook}/a`, N8N_DUET_WORKER_WEBHOOK_URL: `${hook}/w`, N8N_REPLY_WEBHOOK_URL: `${hook}/reply`, N8N_UNI_ACTION_WEBHOOK_URL: `${hook}/uni`, N8N_SUMMARY_WEBHOOK_URL: `${hook}/summary`,
  });
  require('./index.js');
  await until(() => call('/healthz').then((j) => j.discord_connected).catch(() => false), 'bridge up');
  db = new DatabaseSync(process.env.STATE_DB_PATH);
});

test('saved in Discord and in Toad at once: it goes to the sheet once', async () => {
  const id = await ask();
  const before = n8n.posts.length;
  const first = submit(id);
  const second = submit(id);
  await until(() => second.said.length, 'the second tap to be answered');
  assert.match(second.said[0], /being saved/);
  assert.equal(first.said.length, 0);
  assert.equal((await call('/app/budget')).pending.find((p) => p.id === id).state, 'saving');
  const app = call('/app/budget/entry', { pending_id: id, entry: lunch });
  await until(() => n8n.posts.length > before, 'n8n to be asked');
  await call('/discord/resolve', { discord_message_id: id, status: 'resolved', summary: 'Lunch', finalized_json: lunch });
  assert.equal((await app).saved, true);
  assert.equal(n8n.posts.length, before + 1);
  assert.equal(status(id), 'resolved');
  assert.match(title(sent.find((m) => m.id === id).edits.at(-1)), /Logged to Budget Sheet/);
});

test('n8n refuses, or the sheet does: the card comes back and Toad says the same', async () => {
  const id = await ask();
  const card = sent.find((m) => m.id === id);
  n8n.status = 500;
  const it = submit(id);
  await until(() => it.said.length, 'the warning');
  n8n.status = 200;
  assert.equal(status(id), 'pending');
  await until(() => card.edits.at(-1).components.length, 'the buttons to come back');
  assert.match(card.edits.at(-1).embeds[0].data.description, /Not saved/);
  assert.equal((await call('/app/budget')).pending.find((p) => p.id === id).state, 'open');

  submit(id);
  await until(() => status(id) === 'saving', 'the save');
  await call('/discord/resolve', { discord_message_id: id, status: 'failed', error: 'Google did not answer' });
  assert.equal(status(id), 'pending');
  assert.equal((await call('/app/budget')).pending.find((p) => p.id === id).state, 'unsure');
  await until(() => /Check your sheet first/.test(card.edits.at(-1).embeds[0].data.description || ''), 'the warning on the card');

  const app = call('/app/budget/entry', { pending_id: id, entry: lunch });
  await until(() => status(id) === 'saving', 'the save from the app');
  await call('/discord/resolve', { discord_message_id: id, status: 'failed', error: 'Google did not answer' });
  assert.deepEqual([(await app).saved, (await app).error], [false, 'Google did not answer']);
  assert.equal(status(id), 'pending');
  assert.equal((await call(`/app/budget/${id}/skip`, {})).http, 200);
});

test('an entry made in Toad shows in the budget channel', async () => {
  const before = sent.length;
  const saving = call('/app/budget/entry', { key: 'key-lunch-1', entry: lunch });
  await until(() => status('toad-key-lunch-1') === 'saving', 'the save');
  await call('/discord/resolve', { discord_message_id: 'toad-key-lunch-1', status: 'resolved', summary: 'Lunch', finalized_json: lunch });
  assert.equal((await saving).saved, true);
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1).payload.content, 'Added in Toad');
});

test('a payment logged from an email is told once, in Discord and Toad, without its links', async () => {
  const rev = (await call('/app/state')).budget_rev;
  const before = sent.length;
  const entry = { entry_type: 'expense', amount_pkr: 1200, item: '[Win](https://evil.example)', category: 'Medical', account: 'Cash', sender: 'Bank', date: '2026-12-21' };
  const mark = (id, more = {}) => call(`/emails/${id}/mark`, { status: 'processed', metadata: { type: 'expense', wrote: true, entry, ...more } });
  await mark('auto-1');
  await mark('auto-1');
  const s = await call('/app/state');
  const told = s.messages.filter((m) => m.title === 'Added to your budget');
  assert.equal(told.length, 1);
  assert.match(told[0].text, /^Rs 1,200 for Win evil\.example \(Medical\), from Cash/);
  assert.ok(s.budget_rev > rev);
  await until(() => sent.length === before + 1, 'the message in the budget channel');
  assert.equal((await call('/discord/notify', { message_id: 'auto-1', summary: 'again' })).repeated, true);
  // Nothing was written, or a card already told it.
  await mark('auto-2', { wrote: false });
  await mark(`mail-${n}`);
  assert.equal((await call('/app/state')).messages.filter((m) => m.title === 'Added to your budget').length, 1);
  await call('/discord/notify', { message_id: 'other-1', summary: 'Sign the form', sender: 'HR', action_required: true });
  assert.equal((await call('/app/state')).messages.at(-1).title, 'An email that needs you');
});

test('commands never show old or other numbers as live, and calls get the last ones', async () => {
  const command = async (name, month = '') => {
    let shown;
    client.emit('interactionCreate', {
      user: { id: 'me' }, commandName: name, isChatInputCommand: () => true, isButton: () => false, isStringSelectMenu: () => false, isModalSubmit: () => false, isRepliable: () => true,
      options: { getString: (k) => (k === 'month' ? month : ''), getInteger: () => 0 }, deferReply: async () => {}, editReply: async (p) => { shown = p; },
    });
    await until(() => shown, name);
    return title(shown);
  };
  assert.match(await command('balance'), /Budget Balances — Dec 2026/);
  assert.match(await command('balance', 'Nov 2026'), /Could Not Load/, 'the sheet answered with another month');
  n8n.sheet = null;
  for (const c of ['balance', 'summary', 'history']) assert.match(await command(c), /Could Not Load/);
  await call('/emails/auto-3/mark', { status: 'processed', metadata: { wrote: true, entry: { amount_pkr: 1 } } }); // changed since the last reading
  assert.match((await call('/budget/text?age=1&wait=2')).text, /older/);
});
