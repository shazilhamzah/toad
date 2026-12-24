'use strict';

// The sync, with a made-up Google and Outlook. Run: node --test sync.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createSync, eventFor, fromGoogle, googleTitle } = require('./sync.js');

const T0 = Date.parse('2026-12-24T09:00:00Z');

function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE uni_tasks (discord_message_id TEXT PRIMARY KEY, email_id TEXT, google_task_id TEXT, tasklist_id TEXT, channel_id TEXT, payload_json TEXT, status TEXT, created_at TEXT, updated_at TEXT, card_id TEXT DEFAULT '')");
  const s = { t: T0, google: new Map(), events: new Map(), calls: [], down: new Set(), logs: [], posted: [], n: 0, wait: null };
  const iso = () => new Date(s.t).toISOString();
  const row = (id) => { const r = db.prepare('SELECT * FROM uni_tasks WHERE discord_message_id = ?').get(id); return { ...r, p: JSON.parse(r.payload_json) }; };
  const setStatus = (id, status) => db.prepare('UPDATE uni_tasks SET status = ?, updated_at = ? WHERE discord_message_id = ?').run(status, iso(), id);
  const tools = {
    list_tasks: () => [...s.google].filter(([, g]) => g.status !== 'completed').map(([id, g]) => ({ id, title: g.title, due: g.due || '', notes: '', list: g.list || 'L1' })),
    get_task: ({ id, list }) => { const g = s.google.get(id); return g && (list === '@default' || list === (g.list || 'L1')) ? { id, title: g.title, due: g.due || '', status: g.status || 'needsAction', list: 'L1' } : { gone: true }; },
    complete_task: ({ id }) => { s.google.get(id).status = 'completed'; return {}; },
    create_task: ({ title, due_date: due }) => { const id = `g${(s.n += 1)}`; s.google.set(id, { title, due }); return { id, list: 'L1' }; },
    update_task: ({ id, body }) => { Object.assign(s.google.get(id), { title: body.title, due: String(body.due || '').slice(0, 10) }); return { id }; },
    add_deadline: ({ body }) => { const id = `e${(s.n += 1)}`; s.events.set(id, body); return { id }; },
    move_deadline: ({ id, body }) => { if (!s.events.has(id)) return { gone: true }; Object.assign(s.events.get(id), body); return { id }; },
  };
  const sync = createSync({
    db, now: () => s.t, today: () => iso().slice(0, 10), log: { warn: (m) => s.logs.push(m) },
    async tool(name, args) {
      s.calls.push([name, args]);
      if (s.down.has(name)) throw new Error(`${name} is down`);
      const out = tools[name](args);
      if (name === 'list_tasks' && s.wait) await s.wait;
      return out;
    },
    setStatus,
    async changed({ id, title, due_date, due_time, cancelled }) {
      const p = { ...row(id).p, title, due_date, due_time, ...(cancelled ? { cancelled } : {}) };
      delete p.google_push;
      db.prepare('UPDATE uni_tasks SET payload_json = ?, updated_at = ? WHERE discord_message_id = ?').run(JSON.stringify(p), iso(), id);
    },
    async post(r) { s.posted.push(r.discord_message_id); sync.note(r.discord_message_id, (p) => { delete p.no_card; }); },
  });
  const add = (id, p, { google = '', status = 'open' } = {}) => db.prepare("INSERT INTO uni_tasks VALUES (?, '', ?, '@default', 'uni', ?, ?, ?, ?, '')").run(id, google, JSON.stringify({ title: 'Lab 4', type: 'assignment', due_date: '2026-12-30', ...p }), status, iso(), iso());
  const pass = async () => { s.t += 60000; await sync.read(0); await sync.settled(); };
  const named = (name) => s.calls.filter(([n]) => n === name).map(([, a]) => a);
  return { s, db, sync, row, add, pass, named, setStatus };
}

test('names, days and times go to Google and come back the same', () => {
  for (const p of [{ title: 'Lab  4', due_date: '2026-12-30', due_time: '18:00' }, { title: 'A', due_date: '', due_time: '' }, { title: 'B', due_date: '', due_time: '00:05' }, { title: 'C', due_date: '2026-12-30', due_time: '12:00' }]) {
    assert.deepEqual(fromGoogle({ title: googleTitle(p), due: p.due_date }), { title: p.title.replace(/\s+/g, ' '), due_date: p.due_date, due_time: p.due_time });
  }
  assert.equal(googleTitle({ title: 'X (cancelled)', due_time: '18:00', cancelled: true }), 'X (cancelled)');
});

test('a tick, a deletion or an edit in Google reaches the card, and putting it back does too', async () => {
  const { s, row, add, pass } = setup();
  for (const g of ['a', 'b', 'c']) { s.google.set(g, { title: 'Lab 4', due: '2026-12-30' }); add(`u${g}`, {}, { google: g }); }
  await pass();
  assert.deepEqual(['ua', 'ub', 'uc'].map((i) => row(i).status), ['open', 'open', 'open']);
  s.google.get('a').status = 'completed';
  s.google.delete('b');
  Object.assign(s.google.get('c'), { title: 'Lab 5 (6:30 PM)', due: '2026-12-31' });
  await pass();
  assert.deepEqual([row('ua').status, row('ub').status, row('uc').status], ['completed', 'dismissed', 'open']);
  assert.deepEqual([row('uc').p.title, row('uc').p.due_date, row('uc').p.due_time], ['Lab 5', '2026-12-31', '18:30']);
  s.google.get('a').status = 'needsAction';
  await pass();
  assert.equal(row('ua').status, 'open');
});

test('a list that was read before something changed here never undoes it', async () => {
  const { s, sync, row, add, setStatus } = setup();
  s.google.set('a', { title: 'Lab 4', due: '2026-12-30' });
  add('ua', {}, { google: 'a' });
  s.t += 60000;
  let go;
  s.wait = new Promise((r) => { go = r; });
  const reading = sync.read(0);
  s.t += 1000; // ticked off here while Google was still answering
  s.google.get('a').status = 'completed';
  setStatus('ua', 'completed');
  go();
  await reading;
  await sync.settled();
  assert.equal(row('ua').status, 'completed');
  // The same the other way: added here, but not in that list yet.
  add('new', {}, { google: 'zz' });
  assert.equal(row('new').status, 'open');
});

test('nothing changes when Google can’t be read, or can’t say what happened', async () => {
  const { s, sync, row, add } = setup();
  add('ua', {}, { google: 'a' });
  s.t += 60000;
  s.down.add('list_tasks');
  await assert.rejects(sync.read(0));
  s.down.delete('list_tasks');
  s.down.add('get_task');
  await sync.read(0);
  await sync.settled();
  assert.equal(row('ua').status, 'open');
  assert.match(s.logs[0], /get_task is down/);
});

test('what Google missed is sent again: a dismissal, a change from an email, and a new task', async () => {
  const { s, sync, row, add, pass, named } = setup();
  s.google.set('a', { title: 'Lab 4', due: '2026-12-30' });
  s.google.set('b', { title: 'Lab 4', due: '2026-12-30' });
  add('ua', { google_tick: true }, { google: 'a', status: 'dismissed' });
  add('ub', { due_date: '2027-01-02', due_time: '17:00', google_push: 1 }, { google: 'b' });
  add('uc', { title: 'New', google_missing: true });
  s.down.add('complete_task').add('update_task').add('create_task');
  await pass();
  assert.deepEqual([row('ua').status, row('ub').p.due_date, row('uc').google_task_id], ['dismissed', '2027-01-02', '']);
  s.down.clear();
  await pass();
  await pass();
  assert.equal(s.google.get('a').status, 'completed');
  assert.deepEqual(s.google.get('b'), { title: 'Lab 4 (5:00 PM)', due: '2027-01-02' });
  assert.equal(s.google.get(row('uc').google_task_id).title, 'New');
  assert.deepEqual([row('ua').p.google_tick, row('ub').p.google_push, row('uc').p.google_missing], [undefined, undefined, undefined]);
  assert.equal(named('create_task').length, 2, 'one that failed and one that worked');
  assert.equal(row('ua').status, 'dismissed');
  void sync;
});

test('a task that is already in Google is taken over, not added again', async () => {
  const { s, row, add, pass, named } = setup();
  s.google.set('a', { title: 'New (5:00 PM)', due: '2026-12-30' });
  add('u', { title: 'New', due_time: '17:00', google_missing: true });
  await pass();
  assert.equal(row('u').google_task_id, 'a');
  assert.equal(named('create_task').length, 0);
});

test('a task moved to another list is still the same task', async () => {
  const { s, row, add, pass } = setup();
  s.google.set('a', { title: 'Lab 4', due: '2026-12-30' });
  s.google.set('b', { title: 'Lab 9', due: '2026-12-30' });
  add('ua', {}, { google: 'a' });
  add('ub', { title: 'Lab 9' }, { google: 'b' });
  await pass();
  s.google.get('a').list = 'L2'; // keeps its number
  s.google.delete('b'); // gets a new one
  s.google.set('b2', { title: 'Lab 9', due: '2026-12-30', list: 'L2' });
  await pass();
  assert.deepEqual([row('ua').tasklist_id, row('ub').google_task_id, row('ub').status], ['L2', 'b2', 'open']);
  s.google.get('a').status = 'completed';
  s.google.get('b2').status = 'completed';
  await pass();
  assert.deepEqual([row('ua').status, row('ub').status], ['completed', 'completed']);
});

test('ticking in Toad closes the card at once, undo opens it, and the next read agrees', async () => {
  const { s, sync, row, add, pass } = setup();
  s.google.set('a', { title: 'Lab 4', due: '2026-12-30' });
  add('ua', {}, { google: 'a' });
  await pass();
  const rev = sync.rev();
  s.t += 1000;
  s.google.get('a').status = 'completed';
  sync.told({ id: 'a', done: true });
  assert.equal(row('ua').status, 'completed');
  assert.ok(sync.rev() > rev);
  await pass();
  s.google.get('a').status = 'needsAction';
  sync.told({ id: 'a', done: false });
  assert.equal(row('ua').status, 'open');
  await pass();
  assert.equal(row('ua').status, 'open');
});

test('several readers share one reading, and one that is recent enough is used again', async () => {
  const { s, sync, named } = setup();
  await Promise.all([sync.read(0), sync.read(0), sync.read(60000)]);
  await sync.read(60000);
  assert.equal(named('list_tasks').length, 1);
  s.t += 1;
  sync.invalidate();
  s.t += 1;
  await sync.read(60000);
  assert.equal(named('list_tasks').length, 2);
});

test('deadlines go in the calendar once, move along, are marked when done, and stay away when deleted there', async () => {
  const { s, row, add, pass, named, setStatus, sync } = setup();
  add('a', { due_time: '18:00', course: 'OS' });
  add('q', { title: 'Quiz 2', type: 'quiz', due_time: '10:00' });
  add('d', { title: 'Report' });
  add('old', { due_date: '2026-12-01' });
  add('r', { type: 'reply_needed' });
  add('n', { due_date: '' });
  await pass();
  await pass();
  assert.equal(named('add_deadline').length, 3);
  assert.equal(named('move_deadline').length, 0);
  const ev = (id) => s.events.get(row(id).p.event.id);
  assert.deepEqual([ev('a').subject, ev('a').start.dateTime, ev('a').end.dateTime, ev('a').showAs], ['Due: Lab 4', '2026-12-30T17:30:00', '2026-12-30T18:00:00', 'free']);
  assert.deepEqual([ev('q').subject, ev('q').start.dateTime, ev('q').end.dateTime, ev('q').showAs], ['Quiz 2', '2026-12-30T10:00:00', '2026-12-30T11:00:00', 'busy']);
  assert.deepEqual([ev('d').isAllDay, ev('d').start.dateTime, ev('d').end.dateTime], [true, '2026-12-30T00:00:00', '2026-12-31T00:00:00']);
  sync.note('a', (p) => { p.due_date = '2026-12-31'; });
  setStatus('d', 'completed');
  await pass();
  assert.equal(ev('a').start.dateTime, '2026-12-31T17:30:00');
  assert.equal(ev('d').subject, 'Done: Report');
  s.events.delete(row('q').p.event.id);
  sync.note('q', (p) => { p.due_time = '11:00'; });
  await pass();
  await pass();
  assert.equal(named('add_deadline').length, 3, 'not added again');
  assert.equal(new Set(named('add_deadline').map((a) => a.body.transactionId)).size, 3);
});

test('a calendar that fails is left alone for half an hour and doesn’t stop the rest', async () => {
  const { s, row, add, pass, named } = setup();
  s.down.add('add_deadline');
  add('a', { no_card: true });
  add('b', {});
  await pass();
  await pass();
  assert.equal(named('add_deadline').length, 1);
  assert.deepEqual(s.posted, ['a']);
  s.down.clear();
  s.t += 31 * 60000;
  await pass();
  assert.ok(row('a').p.event.id && row('b').p.event.id);
  assert.equal(eventFor({ status: 'open' }, { title: 'x', due_date: '2026-12-30', type: 'exam', cancelled: true }, '2026-12-24'), null);
});
