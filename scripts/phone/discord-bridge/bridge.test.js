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
const { checkOutgoing } = require('./outgoing.js');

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
const reviews = [];
let verdict = { ok: true, verdict: 'match', reason: 'Same person' };
const agentServer = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.url === '/warm') warmed.push(JSON.parse(raw));
    if (req.url === '/review') {
      reviews.push(JSON.parse(raw));
      return verdict ? res.writeHead(200).end(JSON.stringify(verdict)) : req.socket.destroy();
    }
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
    DISCORD_ALLOWED_USER_IDS: 'me', BACKUP_DIR: path.join(dir, 'backups'),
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

test('secrets are blocked, private details are pointed out, ordinary mail is left alone', () => {
  const blocked = (t) => checkOutgoing('a@example.com', 'Hi', t).blocked;
  const bad = {
    'a card number': ['Card 4111 1111 1111 1111 exp 12/29', '5555-5555-5555-4444', '4111\u200b111111111111'],
    'a bank account number': ['PK36 SCBL 0000 0011 2345 6702', 'pk36scbl0000001123456702 thanks', 'Account number: 0123 4567 8901'],
    'a CNIC number': ['My CNIC is 35202-1234567-1', 'CNIC 3520212345671'],
    'a one-time code': ['Your OTP is 482913', '482913 is your verification code'],
    'a password or PIN': ['password: hunter2', 'the wifi password is Toad!2026', 'PIN = 4821', 'Password: correcthorse'],
    'a private key': ['-----BEGIN OPENSSH ' + 'PRIVATE KEY-----'],
    'an access key or token': [`ghp_${'a1B2'.repeat(9)}`],
    'a passport number': ['Passport no. AB1234567'],
  };
  for (const [name, texts] of Object.entries(bad)) for (const t of texts) assert.ok(blocked(t).includes(name), `${name}: ${t}`);
  for (const t of [
    'See you on 2026-12-24 at 18:30, room 204. Call me on +92 300 1234567.', 'Order 1234567890123456 has shipped', 'Roll number 22L-6789, section CS-5B',
    'I forgot my password, please reset it', 'The password is wrong', 'Password: please reset it', 'Assignment 3 is worth 15 marks', 'My student account number is on the form',
    'Zoom: https://zoom.us/j/98765432101', 'The code is in main.py line 120', 'Tracking RR123456789PK',
  ]) assert.deepEqual(blocked(t), [], t);
  assert.deepEqual(checkOutgoing('My salary and my medical report').private, ['health', 'money']);
  assert.deepEqual(checkOutgoing('Lunch on Friday?'), { blocked: [], private: [] });
});

test('an email with a card number gets no card, and one already waiting can not be approved', async () => {
  const mail = { action_type: 'send_email', title: 'Send', payload: { to: 'a@example.com', subject: 'Pay', body: 'Use 4111 1111 1111 1111' } };
  const before = (await state()).approvals.length;
  const refused = await call('/discord/assistant-approve', mail);
  assert.equal(refused.http, 422);
  assert.match(refused.error, /a card number.*Take it out/);
  assert.equal((await state()).approvals.length, before);
  const id = await approve({ body: 'fine' });
  db.prepare('UPDATE pending_approvals SET payload_json = ? WHERE id = ?').run(JSON.stringify(mail.payload), id);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'yes' })).http, 422);
  assert.equal(ran(id), 0);
  assert.equal((await call(`/app/approvals/${id}`, { action: 'no' })).status, 'cancelled');
});

test('the second check shows on the card, and says so when it could not run', async () => {
  const card = async (request, extra = {}) => (await call('/discord/assistant-approve', { action_type: 'send_email', title: 'Send', request, payload: { to: 'a@example.com', body: 'hello', ...extra } })).approval_id;
  const check = async (id) => (await state()).approvals.find((a) => a.id === id).check;
  const settled = (id) => until(async () => { const c = await check(id); return c.verdict !== 'checking' && c; }, 'verdict');
  const one = await card('Say hello to A');
  assert.deepEqual(await settled(one), { private: [], verdict: 'match', reason: 'Same person' });
  assert.equal(reviews.at(-1).request, 'Say hello to A');
  assert.equal(reviews.at(-1).payload.body, 'hello');
  const shown = () => JSON.stringify(discord.sent.find((m) => JSON.stringify(m.payload).includes(one)).edits.at(-1));
  await until(() => discord.sent.find((m) => JSON.stringify(m.payload).includes(one)).edits.length, 'card updated');
  assert.match(shown(), /Matches what you asked/);
  verdict = { ok: true, verdict: 'mismatch', reason: 'Different person' };
  assert.equal((await settled(await card('Say hello to B', { body: 'my diagnosis' }))).private[0], 'health');
  verdict = null;
  assert.equal((await settled(await card('Say hello to C'))).verdict, 'unknown');
  verdict = { ok: true, verdict: 'match', reason: '' };
  const count = reviews.length;
  assert.equal((await check(await card(''))).verdict, 'unknown'); // nothing to compare with
  assert.equal(reviews.length, count);
});

test('repeating reminders keep their time however late they run, and monthly keeps its day', async () => {
  const add = async (recurrence, due) => {
    const { id } = await call('/assistant/reminders', { title: `R ${recurrence}`, due_at: '2099-01-01 08:00', recurrence });
    db.prepare('UPDATE assistant_reminders SET due_at = ? WHERE id = ?').run(due, id);
    return id;
  };
  const day = 86400000;
  const ago = (ms) => new Date(Math.floor((Date.now() - ms) / 1000) * 1000).toISOString();
  const start = ago(4 * day + 137000);
  const daily = await add('daily', start);
  for (let i = 0; i < 4; i += 1) {
    const next = Date.parse((await call(`/assistant/reminders/${daily}/ack`, {})).next_due_at);
    assert.equal((next - Date.parse(start)) % day, 0);
    assert.ok(next > Date.now() && next <= Date.now() + day);
    db.prepare('UPDATE assistant_reminders SET due_at = ? WHERE id = ?').run(new Date(next - (i + 1) * day).toISOString(), daily);
  }
  const weekdays = await add('weekdays', start);
  const wd = new Date(Date.parse((await call(`/assistant/reminders/${weekdays}/ack`, {})).next_due_at) + 5 * 3600000).getUTCDay();
  assert.ok(wd > 0 && wd < 6);
  const weekly = await add('weekly', start);
  assert.equal(Date.parse((await call(`/assistant/reminders/${weekly}/ack`, {})).next_due_at) - Date.parse(start), 7 * day);

  const monthly = await add('monthly', '2099-01-31T03:00:00.000Z');
  db.prepare('UPDATE assistant_reminders SET month_day = 31 WHERE id = ?').run(monthly);
  const seen = [];
  for (let i = 0; i < 3; i += 1) seen.push((await call(`/assistant/reminders/${monthly}/ack`, {})).next_due_at);
  assert.deepEqual(seen, ['2099-02-28T03:00:00.000Z', '2099-03-31T03:00:00.000Z', '2099-04-30T03:00:00.000Z']);
  assert.equal(db.prepare('SELECT month_day FROM assistant_reminders WHERE id = ?').get((await call('/assistant/reminders', { title: 'Rent', due_at: '2099-01-05 01:00', recurrence: 'monthly' })).id).month_day, 5);
  db.prepare("UPDATE assistant_reminders SET status = 'cancelled'").run();
});

test('paused skips repeating reminders without piling up, and leaves one-time ones alone', async () => {
  await call('/assistant/memory', { set_settings: { paused: true, quiet_hours: 'off' } });
  assert.equal((await state()).memory.settings.paused, true);
  assert.equal((await call('/assistant/context')).paused, true);
  const past = new Date(Date.now() - 60000).toISOString();
  const ids = {};
  for (const recurrence of ['daily', 'once']) {
    ids[recurrence] = (await call('/assistant/reminders', { title: recurrence, due_at: '2099-01-01 08:00', recurrence })).id;
    db.prepare('UPDATE assistant_reminders SET due_at = ? WHERE id = ?').run(past, ids[recurrence]);
  }
  const due = async () => (await call('/assistant/reminders/due')).due.map((r) => r.id);
  assert.deepEqual(await due(), [ids.once]);
  await call('/assistant/memory', { set_settings: { paused: false } });
  assert.equal((await state()).memory.settings.paused, false);
  assert.deepEqual(await due(), [ids.once]); // the skipped run is gone, tomorrow's is on time
  const row = db.prepare('SELECT due_at, status FROM assistant_reminders WHERE id = ?').get(ids.daily);
  assert.equal(Date.parse(row.due_at) - Date.parse(past), 86400000);
  assert.equal(row.status, 'active');
});

test('search finds old messages and tasks by every word, and treats symbols as plain text', async () => {
  const add = db.prepare("INSERT INTO app_messages (role, text, created_at) VALUES ('user', ?, ?)");
  add.run(`${'x'.repeat(500)} The Zebra report is 100% ready ${'y'.repeat(3000)}`, '2026-01-02T00:00:00.000Z');
  add.run('zebra crossing', '2026-01-03T00:00:00.000Z');
  db.exec("CREATE TABLE IF NOT EXISTS agent_tasks (id INTEGER PRIMARY KEY, goal TEXT, status TEXT, result TEXT, updated_at TEXT); INSERT INTO agent_tasks VALUES (900, 'Find the zebra report', 'done', 'Found', '2026-01-04T00:00:00.000Z')");
  const find = async (q) => (await call(`/app/search?q=${encodeURIComponent(q)}`)).results;
  assert.deepEqual((await find('zebra')).map((r) => r.type), ['task', 'message', 'message']);
  const [task, message] = await find('REPORT zebra');
  assert.equal(task.id, 900);
  assert.match(message.text, /^…x+ The Zebra report is 100% ready y+…$/);
  assert.equal((await find('zebra 100%')).length, 1);
  assert.equal((await find('zebra 1%0')).length, 0);
  assert.deepEqual(await find(' '), []);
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

// Last, because it empties the database.
test('deleting my data clears chat and memory, and keeps the budget, tracker, settings and safety rules', async () => {
  const count = (table, where = '1') => db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;
  db.exec(`INSERT INTO emails VALUES ('bank1', 'processed', '{}', 'x'); INSERT INTO uni_tasks (discord_message_id) VALUES ('u1');
    INSERT INTO assistant_rules (kind, content, created_at) VALUES ('fact', 'Likes tea', 'x'); INSERT INTO assistant_profile VALUES ('identity', 'me', 'x');`);
  await call('/assistant/memory', { set_settings: { quiet_hours: '22:00-06:00' } });
  await call('/app/chat', { text: 'a private thing' });
  fs.mkdirSync(process.env.BACKUP_DIR);
  for (const f of ['n8n-backup-20261223-100731.tar.gz.enc', 'other.txt']) fs.writeFileSync(path.join(process.env.BACKUP_DIR, f), 'x');
  const copy = path.join(dir, 'duet-deploy9', 'prev', 'state.db');
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.writeFileSync(copy, 'x');
  assert.equal((await call('/app/erase', { confirm: 'yes' })).http, 400);
  assert.equal((await call('/app/erase', { confirm: 'DELETE' })).http, 409); // an answer is being written
  await call('/discord/assistant-reply', { channel_id: 'chan', reply: 'done' });
  const before = { reminders: count('assistant_reminders'), safety: count('assistant_rules', "kind = 'safety'"), emails: count('emails') };
  assert.ok(before.reminders && before.safety);
  assert.equal((await call('/app/erase', { confirm: 'DELETE' })).http, 200);
  const now = await state();
  assert.deepEqual([now.messages, now.memory.profile, now.approvals], [[], {}, []]);
  assert.equal(count('assistant_memory') + count('assistant_rules', "kind <> 'safety'"), 0);
  assert.deepEqual({ reminders: count('assistant_reminders'), safety: count('assistant_rules', "kind = 'safety'"), emails: count('emails') }, before);
  assert.equal(count('uni_tasks', "discord_message_id = 'u1'"), 1);
  assert.equal(now.memory.settings.quiet_hours, '22:00-06:00');
  assert.ok(now.memory.skills.length); // the starter skills are back
  for (const f of ['state.db', 'state.db-wal']) assert.ok(!fs.existsSync(path.join(dir, f)) || !fs.readFileSync(path.join(dir, f)).includes('a private thing'), f);
  assert.equal(fs.readdirSync(process.env.BACKUP_DIR).length, 2);
  assert.ok(fs.existsSync(copy));
  await call('/app/erase', { confirm: 'DELETE', reminders: true, backups: true });
  assert.equal(count('assistant_reminders'), 0);
  assert.deepEqual(fs.readdirSync(process.env.BACKUP_DIR), ['other.txt']);
  assert.equal(fs.existsSync(copy), false);
});
