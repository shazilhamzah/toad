'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createMail } = require('./mail.js');
const { createCheckin, findClashes } = require('./checkin.js');

const NOW = Date.parse('2026-12-23T06:00:00Z'); // Wednesday 11:00 in Pakistan
const ago = (h) => new Date(NOW - h * 3600000).toISOString().slice(0, 16);
const quiet = { log() {}, warn() {}, error() {} };

function world(over = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE emails (email_id TEXT PRIMARY KEY, status TEXT NOT NULL, metadata_json TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE pending_clarifications (discord_message_id TEXT PRIMARY KEY, email_message_id TEXT NOT NULL);
    INSERT INTO emails VALUES ('o-bank','processed','{"type":"expense"}',''),('o-friend','processed','{"type":"non_financial"}',''),('o-spam','ignored',NULL,''),('o-old','processed',NULL,''),('o-statement','processed','{"type":"non_financial"}','');
    INSERT INTO pending_clarifications VALUES ('d1','o-asked');`);
  const o = (id, from, subject, snippet, h = 3) => ({ id, from, to: 'me@example.com', subject, date: ago(h), snippet });
  const data = {
    uniIn: [{ id: 'u-ali', from: 'Ali Raza <ali@uni.edu>', to: 'me@uni.edu', subject: 'Demo slot', date: ago(2), snippet: 'Can you confirm Thursday?' },
      { id: 'u-code', from: 'IT <it@uni.edu>', to: 'me@uni.edu', subject: 'Sign in', date: ago(1), snippet: 'Your verification code is 482913' }],
    uniSent: [{ id: 'u-s1', from: 'me@uni.edu', to: 'Dr Khan <khan@uni.edu>', subject: 'Lab extension', date: ago(100), snippet: 'Could I have two more days?' },
      { id: 'u-s2', from: 'me@uni.edu', to: 'Sara <sara@uni.edu>', subject: 'Notes', date: ago(30), snippet: 'I will send you the notes tomorrow' },
      { id: 'u-s3', from: 'me@uni.edu', to: 'Hina <hina@uni.edu>', subject: 'Books', date: ago(100), snippet: 'Did you find it?' }],
    outIn: [o('o-bank', 'Shop <a@shop.pk>', 'Order', 'Thanks'), o('o-friend', 'Omar <omar@example.com>', 'Trip', 'Are you coming?'), o('o-spam', 'x <x@x.com>', 'Win', 'Prize'),
      o('o-new', 'Zed <zed@example.com>', 'Hello', 'Just now', 0.1), o('o-asked', 'Bilal <b@example.com>', 'That thing', 'As agreed'),
      o('o-old', 'Alerts <alerts@meezanbank.com>', 'Notice', 'Dear customer'), o('o-statement', 'Service <s@example.com>', 'Update', 'Your account statement is ready')],
    outSent: [],
    events: [{ subject: 'OS lecture', start: '2026-12-24T10:00', end: '2026-12-24T11:30' }, { subject: 'Dentist', start: '2026-12-24T11:00', end: '2026-12-24T12:00' }, { subject: 'Holiday', start: '2026-12-24T00:00', end: '2026-12-25T00:00', all_day: true }],
    answer: '{"items":[]}', ctx: { rules: [{ content: 'Ignore society newsletters' }], profile: { goals: 'Pass OS' } }, ...over,
  };
  const calls = { prompts: [], notices: [], started: [], read: [] };
  const clock = { t: NOW };
  const n8n = async (tool, args) => {
    if (data.down?.includes(tool)) throw new Error('down');
    if (tool === 'search_uni_email') {
      if (/^from:/.test(args.query)) return args.query.includes('hina@') ? [{ id: 'back' }] : [];
      return args.query.startsWith('in:sent') ? data.uniSent : data.uniIn;
    }
    if (tool === 'list_outlook_mail') return args.folder === 'sent' ? data.outSent : data.outIn;
    if (tool === 'search_outlook_email') return data.outIn;
    if (tool === 'get_calendar') return data.events;
    if (tool === 'list_tasks') return [{ title: 'Print report', due: '2026-12-26' }];
    if (tool === 'read_uni_email') { calls.read.push(args.id); return { ...data.uniIn.find((m) => m.id === args.id), body: data.body || 'Can you confirm Thursday at 11?' }; }
    if (tool === 'read_outlook_email') { calls.read.push(args.id); return { ...data.outIn.find((m) => m.id === args.id), body: data.outBody || 'Are you coming on Friday?' }; }
    throw new Error(`unexpected ${tool}`);
  };
  const now = () => clock.t;
  const mail = createMail({ db, n8n, now });
  const checkin = createCheckin({
    db, n8n, mail, now, log: quiet,
    askModel: async (p, o) => { calls.prompts.push([p, o]); if (data.answer instanceof Error) throw data.answer; return typeof data.answer === 'function' ? data.answer(p) : data.answer; },
    bridge: async (route, body) => { if (route === '/discord/notify') calls.notices.push(body); return data.ctx; },
    startTask: (task) => { if (data.full) throw Object.assign(new Error('Too many open tasks'), { statusCode: 409 }); calls.started.push(task); return { id: 40 + calls.started.length }; },
  });
  return { db, data, calls, clock, mail, checkin };
}
const ref = (prompt, subject) => prompt.match(new RegExp(`\\[(\\w\\d+)\\][^\\n]*${subject}`))?.[1];
const pick = (list) => (p) => `Here: ${JSON.stringify({ items: list.map(({ about, ...x }) => ({ ref: about ? ref(p, about) : x.ref, title: `Do ${about || 'it'}`, why: 'Because', job: 'Do the job', draft: '', ...x })) })}`;

test('money, code and unsorted email never reaches the AI', async () => {
  const w = world();
  const { list } = await w.mail.newMail(NOW - 86400000);
  assert.deepEqual(list.map((m) => m.id), ['u-ali', 'o-friend']);
  assert.deepEqual((await w.mail.searchOutlook('anything')).map((m) => m.id), ['o-friend']);
  await assert.rejects(w.mail.read({ id: 'o-bank', box: 'outlook' }), /Budget Bot/);
  w.data.outBody = 'PKR 5,000 was debited from your account';
  await assert.rejects(w.mail.read({ id: 'o-friend', box: 'outlook' }), /Budget Bot/);
  const person = (from) => w.mail.allowed({ box: 'outlook', id: 'o-friend', from, subject: 'Friday', date: ago(3), snippet: 'See you' });
  assert.ok(person('Faysal Habib <faysal.habib@example.com>'));
  for (const bank of ['Alerts <a@meezanbank.com>', 'Bank Alfalah <x@example.com>', 'HBL <no-reply@hbl.com>', 'Habib Bank <x@example.com>', 'x <service@intl.paypal.com>']) assert.ok(!person(bank), bank);
  await w.checkin.checkin();
  const [[prompt, options]] = w.calls.prompts;
  assert.equal(options.tools, 'none');
  for (const hidden of ['482913', 'meezan', 'statement', 'shop.pk', 'Prize', 'Just now', 'As agreed', 'debited']) assert.ok(!prompt.includes(hidden), hidden);
  assert.match(prompt, /Ignore society newsletters/);
  assert.ok(!w.calls.read.includes('o-bank'));
  w.clock.t += 40 * 60000; // WF1 has had its chance to sort it
  assert.ok((await w.mail.newMail(NOW)).list.some((m) => m.id === 'o-new'));
});

test('a check-in finds a reply, a promise, an unanswered email and a clash, and drops anything made up', async () => {
  const w = world({ answer: pick([
    { about: 'Demo slot', kind: 'reply', draft: 'Yes, Thursday works.', urgent: true }, { about: 'Lab extension', kind: 'follow_up', draft: 'Just checking.' },
    { about: 'Notes', kind: 'promise' }, { about: 'OS lecture', kind: 'clash' }, { ref: 'm99', kind: 'reply', title: 'Invented' },
  ]) });
  assert.deepEqual(await w.checkin.checkin(), { added: 4, urgent: 1, missing: [] });
  const prompt = w.calls.prompts[0][0];
  assert.match(prompt, /Lab extension \| NO REPLY for 4 days/);
  assert.ok(!/Books[^\n]*NO REPLY/.test(prompt)); // Hina wrote back
  assert.match(prompt, /"OS lecture" 2026-12-24T10:00 to 2026-12-24T11:30 overlaps "Dentist"/);
  const list = w.checkin.list();
  assert.deepEqual(list.map((s) => s.kind).sort(), ['clash', 'follow_up', 'promise', 'reply']);
  assert.equal(list[0].kind, 'reply'); // urgent first
  assert.match(list[0].source, /^Email from Ali Raza <ali@uni.edu>: Demo slot$/);
  assert.equal(list[0].sender, 'ali@uni.edu');
  assert.equal(w.calls.notices.length, 1);
  assert.match(w.calls.notices[0].title, /Demo slot/);

  // The same things are still there at the next slot, but are not offered to the AI again.
  await w.checkin.checkin();
  assert.equal(w.checkin.list().length, 4);
  assert.ok(!(w.calls.prompts[1]?.[0] || '').match(/\[m\d+\][^\n]*Demo slot/));
  assert.equal(w.calls.notices.length, 1);
});

test('wrong kinds are dropped, and nothing urgent means no message', async () => {
  const w = world({ answer: pick([{ about: 'Notes', kind: 'follow_up' }, { about: 'Demo slot', kind: 'clash' }, { about: 'Trip', kind: 'reply', title: ' ' }, { about: 'Trip', kind: 'todo' }]) });
  assert.deepEqual(await w.checkin.checkin(), { added: 1, urgent: 0, missing: [] });
  assert.equal(w.calls.notices.length, 0);
});

test('Do it starts a protected task, Later keeps it, No thanks ends it, and each is decided once', async () => {
  const w = world({ answer: pick([{ about: 'Demo slot', kind: 'reply', draft: 'Yes, Thursday works.' }, { about: 'Trip', kind: 'reply', draft: 'Coming!' }, { about: 'Notes', kind: 'promise' }]) });
  await w.checkin.checkin();
  const id = (kind, title) => w.checkin.list().find((s) => s.kind === kind && s.title.includes(title)).id;
  const [uni, out, promise] = [id('reply', 'Demo'), id('reply', 'Trip'), id('promise', 'Notes')];
  w.data.full = true;
  await assert.rejects(w.checkin.act(uni, 'start'), { statusCode: 409 });
  w.data.full = false;
  assert.deepEqual(await w.checkin.act(uni, 'start'), { status: 'started', task_id: 41 }); // still there after a full queue
  const [task] = w.calls.started;
  assert.equal(task.from_files, true);
  assert.match(task.goal, /university email id u-ali[\s\S]*Yes, Thursday works\.[\s\S]*request_email_send/);
  assert.match(task.request, /ali@uni\.edu[\s\S]*Yes, Thursday works\./);
  assert.ok(task.goal.length <= 2000);
  await assert.rejects(w.checkin.act(uni, 'dismiss'), { statusCode: 409 });
  await w.checkin.act(out, 'start');
  assert.match(w.calls.started[1].goal, /save_outlook_draft/);
  assert.equal((await w.checkin.act(promise, 'later')).status, 'later');
  assert.equal(w.checkin.list()[0].status, 'later');
  await w.checkin.act(promise, 'dismiss');
  assert.equal(w.checkin.list().length, 0);
  await assert.rejects(w.checkin.act(999, 'start'), { statusCode: 404 });
});

test('it runs once per slot, not while paused or at night, and a failure is covered by the next slot', async () => {
  const w = world();
  assert.ok(await w.checkin.tick());
  assert.equal(await w.checkin.tick(), null);
  w.clock.t += 3600000;
  assert.equal(await w.checkin.tick(), null); // 12:00
  w.clock.t = NOW + 4 * 3600000; // 15:00
  w.data.ctx = { paused: true };
  assert.equal(await w.checkin.tick(), null);
  w.data.ctx = {};
  assert.equal(await w.checkin.tick(), null); // skipped, not caught up
  w.clock.t = NOW + 8 * 3600000; // 19:00
  w.data.answer = new Error('AI usage limit reached');
  const since = () => w.db.prepare("SELECT value FROM agent_meta WHERE key = 'mail_since'").get().value;
  const before = since();
  await assert.rejects(w.checkin.tick(), /usage limit/);
  assert.equal(since(), before);
});

test('one source being down is reported, not hidden, and everything down is an error', async () => {
  const w = world({ down: ['list_outlook_mail', 'get_calendar'] });
  assert.deepEqual((await w.checkin.checkin()).missing.sort(), ['Outlook', 'the calendar']);
  w.data.down = ['list_outlook_mail', 'search_uni_email', 'get_calendar', 'list_tasks'];
  await assert.rejects(w.checkin.checkin(), /Nothing could be read/);
});

test('the brief groups what was found and never needs a second run', async () => {
  const w = world({ answer: (p) => { const r = JSON.parse(pick([{ about: 'Demo slot', kind: 'reply', draft: 'Yes.', urgent: true }, { about: 'Trip', kind: 'reply', draft: 'Yes' }, { about: 'Notes', kind: 'promise' }, { about: 'OS lecture', kind: 'clash' }])(p).slice(6)); return JSON.stringify({ ...r, can_wait: [{ ref: ref(p, 'Books') || 'm1', line: 'Hina answered about books' }, { ref: 'zz', line: 'made up' }] }); } });
  const { fields } = await w.checkin.brief();
  assert.deepEqual(fields.map((f) => f.name), ['Needs you today', 'Replies ready to send', 'Quick decisions', 'Clashes', 'Can wait']);
  assert.ok(!JSON.stringify(fields).includes('made up'));
  assert.equal(w.calls.notices.length, 0); // WF12 sends the brief itself
});

test('clashes are real overlaps only', () => {
  const e = (subject, a, b) => ({ subject, start: `2026-12-24T${a}`, end: `2026-12-24T${b}` });
  assert.equal(findClashes([e('A', '10:00', '11:00'), e('B', '11:00', '12:00')]).length, 0);
  assert.equal(findClashes([e('A', '10:00', '11:00'), e('A', '10:00', '11:00')]).length, 0); // the same event twice
  assert.equal(findClashes([e('A', '10:00', '12:00'), e('B', '10:30', '11:00'), e('C', '11:30', '13:00')]).length, 2);
});
