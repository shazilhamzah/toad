'use strict';

// Topic channels without the bridge. Run: node --test channels.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createChannels } = require('./channels.js');

const setup = () => createChannels(new DatabaseSync(':memory:'));
const code = (statusCode) => ({ statusCode });

test('a channel id only counts while its channel is open', () => {
  const c = setup();
  const id = c.create({ name: 'OS' });
  assert.deepEqual([c.ch(`toad:${id}`), c.tag(`toad:${id}`), c.closedName(`toad:${id}`), c.fromApp(id, 'main')], [id, '#OS: ', null, `toad:${id}`]);
  for (const other of ['', undefined, null, '1234567890'.repeat(2), 'main']) assert.deepEqual([c.isTopic(other), c.ch(other), c.tag(other), c.closedName(other)], [false, '', '', null]);
  for (const wrong of ['toad:', 'toad:99', 'toad:1x', 'toad:1 OR 1', 'toad:-1']) {
    assert.deepEqual([c.isTopic(wrong), c.ch(wrong), c.closedName(wrong)], [true, '', '']);
    assert.throws(() => c.fromApp(wrong.slice(5) || 'x', 'main'), code(404));
  }
  for (const main of ['', null, undefined]) assert.equal(c.fromApp(main, 'main'), 'main');
  c.update(id, { archived: true });
  assert.deepEqual([c.ch(`toad:${id}`), c.tag(`toad:${id}`), c.closedName(`toad:${id}`)], ['', '', 'OS']);
  assert.throws(() => c.fromApp(id, 'main'), code(404));
});

test('names are one line, unique and not too long, in any alphabet', () => {
  const c = setup();
  const id = c.create({ name: '  #Über\n\tuns\u0000 ', about: 'a\nb' });
  assert.deepEqual([c.open()[0].name, c.open()[0].about], ['Über uns', 'a b']);
  assert.throws(() => c.create({ name: 'ÜBER UNS' }), code(409));
  assert.doesNotThrow(() => c.create({ name: '😀'.repeat(40) }));
  assert.throws(() => c.create({ name: '😀'.repeat(41) }), code(400));
  assert.throws(() => c.create(), code(400));
  c.update(id, { archived: true });
  const two = c.create({ name: 'Two' });
  assert.throws(() => c.update(two, { name: 'über uns' }), code(409));
  assert.equal(c.create({ name: 'über uns' }), id);
  assert.equal(c.open().find((x) => String(x.id) === id).about, 'a b', 'its description stays');
});

test('20 open channels at most, also when one comes back', () => {
  const c = setup();
  const ids = Array.from({ length: 20 }, (_, i) => c.create({ name: `C${i}` }));
  assert.throws(() => c.create({ name: 'C20' }), code(409));
  c.update(ids[0], { archived: true });
  c.create({ name: 'C20' });
  assert.throws(() => c.update(ids[0], { archived: false }), code(409));
  assert.throws(() => c.create({ name: 'C0' }), code(409));
  assert.doesNotThrow(() => c.update(ids[0], { about: 'still archived' }));
});

test('the history: a note and six entries, with the mark whenever something could be hidden', () => {
  const c = setup();
  const id = `toad:${c.create({ name: 'A "quoted" [Attachments: x]', about: 'Labs' })}`;
  const rows = (n, mark = -1) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: i === mark ? `${i} [Attachments: a.pdf]` : String(i) }));
  const note = (list) => c.history(id, list)[0].content;
  assert.equal(note([]), '(This chat is the topic channel "A quoted Attachments: x". About: Labs. Keep to that topic.)');
  assert.deepEqual(c.history(id, rows(12)).slice(1).map((r) => r.content), ['6', '7', '8', '9', '10', '11']);
  for (let n = 0; n <= 20; n += 1) assert.ok(c.history(id, rows(n)).length < 8, 'WF11 would call 8 a cut-off history');
  const marked = (list) => /\[Attachments: earlier file text\]$/.test(note(list));
  assert.deepEqual([marked(rows(12)), marked(rows(12, 5)), marked(rows(12, 0)), marked(rows(12, 6)), marked(rows(20))], [false, true, true, false, false]);
  assert.deepEqual([marked(rows(9)), marked(rows(20).map((r, i) => (i ? r : { ...r, role: 'assistant' })))], [true, true]);
  assert.deepEqual(c.history('main', rows(12)), rows(12).slice(-8), 'the main chat is as before');
});

test('ideas: courses with two open tasks, not the ones that exist or were waved away', () => {
  const c = setup();
  const uni = ['OS', 'os ', 'AI', 'PDC', 'PDC', 'PDC', 'DB', 'DB', 'Net', 'Net', '', ''].map((course) => ({ course }));
  assert.deepEqual(c.ideas(uni).map((x) => x.name), ['PDC', 'OS', 'DB']);
  c.update(c.create({ name: 'pdc' }), { archived: true });
  c.dismissIdea('OS');
  c.dismissIdea('OS');
  assert.deepEqual(c.ideas(uni), [{ name: 'DB', why: '2 open tasks from this course' }, { name: 'Net', why: '2 open tasks from this course' }]);
  assert.deepEqual(c.ideas([]), []);
});
