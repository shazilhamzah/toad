'use strict';

// The /app/* routes and approvals, with a fake Discord and a fake n8n.
// Needs discord.js installed. Run: node --test --test-force-exit bridge.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => {
  for (let i = 0; i < 160; i += 1) {
    const v = await fn();
    if (v) return v;
    await sleep(50);
  }
  throw new Error(`timed out: ${what}`);
};

// Fake Discord: one channel that remembers its messages.
const discord = { up: true, slow: 0, sent: [], client: null };
class FakeClient extends EventEmitter {
  constructor() {
    super();
    discord.client = this;
    this.user = { id: 'bot', tag: 'bot' };
    this.application = { commands: { set: async () => {} } };
    this.guilds = { cache: new Map() };
    const wrap = (payload, replyTo = '') => {
      const m = {
        id: `m${discord.sent.length + 1}`, payload, replyTo, edits: [], reactions: [],
        edit: async (p) => { m.edits.push(p); return m; },
        reply: async (p) => wrap(p, m.id),
        react: async (e) => { m.reactions.push(e); },
      };
      m.reactions.cache = new Map();
      discord.sent.push(m);
      return m;
    };
    const channel = {
      id: 'chan',
      send: async (p) => { await sleep(discord.slow); return wrap(p); },
      messages: { fetch: async (id) => discord.sent.find((m) => m.id === id) || Promise.reject(new Error('no message')) },
    };
    this.channels = { fetch: async () => { if (!discord.up) throw new Error('offline'); return channel; } };
  }
  async login() { setImmediate(() => this.emit('clientReady')); }
  destroy() {}
}
const libPath = require.resolve('discord.js');
require.cache[libPath] = { ...require.cache[libPath], id: libPath, loaded: true, exports: { ...require(libPath), Client: FakeClient } };

// Fake task agent: only remembers what it was asked to warm.
const warmed = [];
const agentServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.url === '/warm') warmed.push(JSON.parse(raw));
    res.writeHead(200).end('{"ok":true}');
  });
});

// Fake n8n. mode: ok | hang (accepts, never answers) | 500
const n8n = { mode: 'ok', calls: [] };
const n8nServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    n8n.calls.push({ path: req.url, secret: req.headers['x-bridge-secret'], body: JSON.parse(raw) });
    if (n8n.mode === 'hang') return req.socket.destroy();
    res.writeHead(n8n.mode === '500' ? 500 : 200).end('{}');
  });
});

let base;
let db;
const SECRET = 'test-secret';
async function call(route, body) {
  const res = await fetch(base + route, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Bridge-Secret': SECRET, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { http: res.status, ...(await res.json()) };
}
const state = () => call('/app/state');
const approve = async (payload = {}) =>
  (await call('/discord/assistant-approve', { action_type: 'send_email', title: 'Send it', payload: { to: 'a@example.com', ...payload } })).approval_id;
const ran = (id) => n8n.calls.filter((c) => c.path === '/approval' && c.body.approval_id === id).length;

test.before(async () => {
  await new Promise((r) => n8nServer.listen(0, '127.0.0.1', r));
  const hook = `http://127.0.0.1:${n8nServer.address().port}`;
  await new Promise((r) => agentServer.listen(0, '127.0.0.1', r));
  const spare = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => spare.once('listening', r));
  const port = spare.address().port;
  await new Promise((r) => spare.close(r));
  base = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    AGENT_URL: `http://127.0.0.1:${agentServer.address().port}`,
    BRIDGE_PORT: String(port), BRIDGE_HOST: '127.0.0.1', BRIDGE_SHARED_SECRET: SECRET,
    STATE_DB_PATH: path.join(dir, 'state.db'), WORKSPACE_DIR: path.join(dir, 'ws'), EXTRACT_SCRIPT: path.join(dir, 'none.py'),
    DISCORD_BOT_TOKEN: '', DISCORD_ASSISTANT_BOT_TOKEN: 'fake', DISCORD_CHANNEL_ID: 'budget', DISCORD_ASSISTANT_CHANNEL_ID: 'chan',
    DISCORD_ALLOWED_USER_IDS: 'me',
    N8N_ASSISTANT_WEBHOOK_URL: `${hook}/chat`, N8N_APPROVAL_EXECUTE_WEBHOOK_URL: `${hook}/approval`, N8N_DUET_WORKER_WEBHOOK_URL: `${hook}/worker`,
  });
  // An existing memory, as on the first start after the update.
  db = new DatabaseSync(process.env.STATE_DB_PATH);
  db.exec(`CREATE TABLE assistant_memory (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO assistant_memory (channel_id, role, content, created_at) VALUES ('chan','user','old question [Attachments: a.pdf]','2026-01-01T00:00:00.000Z'),('chan','assistant','old answer
[Attachments: b.md]','2026-01-01T00:00:01.000Z'),('other','user','elsewhere','2026-01-01T00:00:02.000Z');`);
  require('./index.js');
  await until(() => fetch(`${base}/healthz`).then((r) => r.json()).then((j) => j.assistant_connected).catch(() => false), 'bridge up');
});

test('needs the secret, and starts from the existing chat without the attachment notes', async () => {
  assert.equal((await fetch(`${base}/app/state`)).status, 401);
  const s = await state();
  assert.deepEqual(s.messages.map((m) => [m.role, m.text]), [['user', 'old question'], ['assistant', 'old answer']]);
  assert.equal(s.busy, false);
  assert.equal(s.discord, true);
  assert.ok(s.memory.models.length > 3 && s.memory.model.id && s.memory.skills.length);
});

test('an app message reaches n8n and Discord, and the reply is shown once', async () => {
  const sent = await call('/app/chat', { text: 'hello @everyone' });
  assert.ok(sent.ok && sent.id);
  assert.equal((await state()).busy, true);
  const got = await until(() => n8n.calls.find((c) => c.path === '/chat'), 'chat call');
  assert.equal(got.secret, SECRET);
  assert.equal(got.body.user_message, 'hello @everyone');
  assert.equal(got.body.channel_id, 'chan');
  assert.equal(got.body.reply_to_message_id, `app-${sent.id}`);
  const mirror = await until(() => discord.sent.find((m) => /hello @everyone/.test(m.payload.content)), 'copy in Discord');
  assert.match(mirror.payload.content, /from Toad.*hello/i);
  assert.deepEqual(mirror.payload.allowedMentions, { parse: [] });

  fs.writeFileSync(path.join(dir, 'ws', 'research', 'plan.md'), 'x');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'x');
  const reply = {
    channel_id: 'chan', reply: 'hi there', reply_to_message_id: got.body.reply_to_message_id,
    files: [{ path: path.join(dir, 'ws', 'research', 'plan.md') }, { path: path.join(dir, 'secret.txt') }, { name: 'only.txt', content: 'x' }],
  };
  await call('/discord/assistant-reply', reply);
  await call('/discord/assistant-reply', reply);
  assert.equal(discord.sent.find((m) => m.payload.content === 'hi there').replyTo, mirror.id);
  const s = await state();
  assert.equal(s.busy, false);
  assert.equal(s.messages.filter((m) => m.text === 'hi there').length, 1);
  assert.deepEqual(s.messages.at(-1).files, [{ dir: 'research', name: 'plan.md' }]);
  assert.equal(s.messages.at(-2).via, 'app');
  assert.equal((await call('/app/chat', { text: ' ' })).http, 400);
});

test('a slow Discord does not hold up the assistant, and the reply still answers the right message', async () => {
  discord.slow = 1500;
  const before = warmed.length;
  const started = Date.now();
  const { id } = await call('/app/chat', { text: 'quick one' });
  await until(() => n8n.calls.find((c) => c.body.user_message === 'quick one'), 'chat call');
  assert.ok(Date.now() - started < 1000);
  assert.ok(warmed.length > before && warmed.at(-1).model);
  await call('/discord/assistant-reply', { channel_id: 'chan', reply: 'quick answer', reply_to_message_id: `app-${id}` });
  discord.slow = 0;
  const copy = discord.sent.find((m) => /quick one/.test(m.payload.content));
  assert.equal(discord.sent.find((m) => m.payload.content === 'quick answer').replyTo, copy.id);
});

test('attachments outside the workspace are dropped; a datesheet goes to its worker', async () => {
  const file = path.join(dir, 'ws', 'uploads', 'datesheet.pdf');
  fs.writeFileSync(file, 'x');
  await call('/app/chat', { text: 'my date sheet', attachments: [{ path: path.join(dir, 'secret.txt'), text: 'no' }, { path: file, text: 'exams', original_name: 'datesheet.pdf' }] });
  const got = await until(() => n8n.calls.find((c) => c.path === '/worker'), 'worker call');
  assert.equal(got.body.extracted_text, 'exams');
  assert.deepEqual((await state()).messages.at(-1).files, [{ dir: 'uploads', name: 'datesheet.pdf' }]);
});

test('messages typed in Discord behave as before and show in the app; other people are ignored', async () => {
  const seen = [];
  const say = (id, content) => discord.client.emit('messageCreate', {
    id: 'd1', author: { id, username: id }, channelId: 'chan', content, attachments: new Map(),
    react: async (e) => seen.push(e), reply: async (p) => seen.push(p),
  });
  say('stranger', 'let me in');
  say('me', 'typed in discord');
  const got = await until(() => n8n.calls.find((c) => c.body.user_message === 'typed in discord'), 'discord chat');
  assert.equal(got.body.reply_to_message_id, 'd1');
  assert.ok(seen.includes('⏳'));
  const texts = (await state()).messages.map((m) => m.text);
  assert.ok(texts.includes('typed in discord') && !texts.includes('let me in'));
});

test('commands and reminders work from the app', async () => {
  await call('/assistant/memory', { add_rules: ['Be brief'], add_reminders: [{ title: 'Print', due_at: '2099-01-01 09:00' }] });
  const { memory } = await state();
  const rule = memory.rules.find((r) => r.content === 'Be brief');
  await call('/app/chat', { text: `!forget ${rule.id}` });
  const s = await until(async () => { const x = await state(); return !x.memory.rules.some((r) => r.id === rule.id) && !x.busy && x; }, 'rule removed');
  assert.match(s.messages.at(-1).text, /Removed/);
  assert.equal((await call(`/app/reminders/${memory.reminders[0].id}/cancel`, {})).ok, true);
  assert.equal((await call(`/app/reminders/${memory.reminders[0].id}/cancel`, {})).http, 404);
  assert.equal((await state()).memory.reminders.length, 0);
});

test('a brief shows as a notice and does not count as the answer', async () => {
  await call('/app/chat', { text: 'waiting' });
  await call('/discord/notify', { channel_role: 'assistant', title: 'Morning Briefing', description: 'Light day', fields: [{ name: 'Due', value: 'Lab' }] });
  const s = await state();
  const notice = s.messages.find((m) => m.kind === 'notice');
  assert.equal(notice.title, 'Morning Briefing');
  assert.match(notice.text, /Light day[\s\S]*Lab/);
  assert.equal(s.busy, true);
});

test('a voice call is logged once, stays out of Discord, and reaches the next chat as one entry', async () => {
  const posted = discord.sent.length;
  const call1 = { seconds: 240, turns: [{ role: 'user', text: 'Move cricket to six' }, { role: 'system', text: 'ignored' }, { role: 'assistant', text: 'Done, six it is' }] };
  const { id } = await call('/app/call-log', call1);
  assert.equal((await call('/app/call-log', call1)).id, id); // a retry
  const notice = (await state()).messages.find((m) => m.id === id);
  assert.deepEqual([notice.kind, notice.title, notice.text, notice.via], ['notice', 'Call, 4 min', 'You: Move cricket to six\nToad: Done, six it is', 'app']);
  assert.equal(discord.sent.length, posted);
  await call('/app/chat', { text: 'after the call' });
  const got = await until(() => n8n.calls.find((c) => c.body.user_message === 'after the call'), 'chat after call');
  const spoken = got.body.history.filter((h) => h.content.includes('Voice call'));
  assert.equal(spoken.length, 1);
  assert.match(spoken[0].content, /User: Move cricket to six\nAssistant: Done[^\n]*\n\[Attachments: /);

  const long = await call('/app/call-log', { seconds: 30, turns: Array.from({ length: 40 }, (_, i) => ({ role: 'user', text: `${i} ${'x'.repeat(900)}` })) });
  const shown = (await state()).messages.find((m) => m.id === long.id);
  assert.equal(shown.title, 'Call, 30 sec');
  assert.ok(shown.text.length < 12100 && shown.text.startsWith('(start of the call cut)') && shown.text.includes('39 x'));
  for (const turns of [[], undefined, [{ role: 'user', text: ' ' }]]) assert.equal((await call('/app/call-log', { turns })).http, 400);
  const res = await fetch(`${base}/app/call-log`, { method: 'POST', body: JSON.stringify(call1) });
  assert.equal(res.status, 401);
});

test('an approval tapped many times, in the app and in Discord, runs once', async () => {
  const id = await approve();
  const updates = [];
  const tap = () => discord.client.emit('interactionCreate', {
    customId: `ap:yes:${id}`, user: { id: 'me', username: 'me' }, isRepliable: () => true, isChatInputCommand: () => false,
    isButton: () => true, isModalSubmit: () => false, isStringSelectMenu: () => false, isAutocomplete: () => false,
    update: async (p) => updates.push(p), reply: async (p) => updates.push(p),
  });
  tap();
  const all = await Promise.all(Array.from({ length: 8 }, () => call(`/app/approvals/${id}`, { action: 'yes' })));
  tap();
  await sleep(300);
  assert.equal(ran(id), 1);
  assert.ok(all.filter((r) => r.http === 200).length <= 1);
  assert.ok(all.filter((r) => r.http === 409).length >= 7);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'no' })).http, 409);
  await call('/discord/approval-done', { approval_id: id, ok: true });
  assert.equal((await state()).approvals.find((a) => a.id === id).status, 'approved');
});

test('approving in the app updates the Discord card; cancel runs nothing; bad input is refused', async () => {
  const yes = await approve();
  assert.equal((await call(`/app/approvals/${yes}`, { action: 'yes' })).status, 'executing');
  assert.equal(ran(yes), 1);
  assert.ok(discord.sent.find((m) => JSON.stringify(m.payload).includes(yes)).edits.length > 0);
  const no = await approve();
  assert.equal((await call(`/app/approvals/${no}`, { action: 'maybe' })).http, 400);
  assert.equal((await call(`/app/approvals/${no}`, { action: 'no' })).status, 'cancelled');
  assert.equal(ran(no), 0);
  assert.equal((await call('/app/approvals/nope', { action: 'yes' })).http, 404);
});

test('a refused approval can be tried again; an unconfirmed one can not', async () => {
  n8n.mode = '500';
  const id = await approve();
  assert.equal((await call(`/app/approvals/${id}`, { action: 'yes' })).http, 502);
  assert.equal((await state()).approvals.find((a) => a.id === id).status, 'pending');
  n8n.mode = 'hang';
  const before = ran(id);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'yes' })).status, 'failed');
  assert.equal(ran(id), before + 1);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'yes' })).http, 409);
  n8n.mode = 'ok';
});

test('memory waits for a yes, then is saved', async () => {
  const res = await call('/assistant/memory', { requires_confirmation: true, add_rules: ['From a file'] });
  assert.ok(!(await state()).memory.rules.some((r) => r.content === 'From a file'));
  assert.equal((await call(`/app/approvals/${res.approval_id}`, { action: 'yes' })).status, 'approved');
  assert.ok((await state()).memory.rules.some((r) => r.content === 'From a file'));
});

test('with Discord down the app still gets replies and approvals, without repeats', async () => {
  discord.up = false;
  const id = await approve();
  assert.ok(id);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'yes' })).http, 200);
  assert.equal(ran(id), 1);
  await call('/app/chat', { text: 'anyone there?' });
  const got = await until(() => n8n.calls.find((c) => c.body.user_message === 'anyone there?'), 'chat without discord');
  assert.match(got.body.reply_to_message_id, /^app-/);
  assert.notEqual((await call('/discord/assistant-reply', { channel_id: 'chan', reply: 'still here' })).http, 200);
  // The agent keeps retrying for as long as Discord is down.
  db.prepare("UPDATE app_messages SET created_at = '2026-01-01T00:00:00.000Z' WHERE text = 'still here'").run();
  await call('/discord/assistant-reply', { channel_id: 'chan', reply: 'still here' });
  discord.up = true;
  assert.equal((await call('/discord/assistant-reply', { channel_id: 'chan', reply: 'still here' })).http, 200);
  assert.equal((await state()).messages.filter((m) => m.text === 'still here').length, 1);
});
