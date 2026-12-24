'use strict';

// Standing permissions without the bridge. Run: node --test permissions.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createPermissions } = require('./permissions.js');

function setup() {
  const s = { paused: false };
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE pending_approvals (check_json TEXT NOT NULL DEFAULT '{}')");
  s.done = (hoursAgo) => db.prepare('INSERT INTO pending_approvals VALUES (?)').run(JSON.stringify({ auto: true, auto_at: new Date(Date.now() - hoursAgo * 3600000).toISOString() }));
  s.p = createPermissions(db, { paused: () => s.paused });
  s.db = db;
  return s;
}

test('only the three on the list can be switched on, and only with a real true or false', () => {
  const { p, db } = setup();
  for (const type of ['send_email', 'budget_change', 'memory_update', 'anything', 'toString', '', undefined, null, {}, ['create_event']]) {
    assert.throws(() => p.set(type, true), { statusCode: 400 });
    assert.equal(p.canAllow(type) || p.now(type, {}), false);
  }
  assert.throws(() => p.set('create_event', 'yes'), { statusCode: 400 });
  db.exec("INSERT INTO assistant_permissions (action_type, created_at) VALUES ('send_email', 'x')");
  assert.equal(p.on('send_email') || p.now('send_email', {}), false);
  assert.ok(p.list().every((x) => !x.on));
});

test('on, off, how often it was used, and switching on twice keeps the count', () => {
  const { p } = setup();
  assert.equal(p.now('create_event', {}), false);
  p.set('create_event', true);
  p.used('create_event');
  p.set('create_event', true);
  assert.deepEqual([p.on('create_event'), p.now('create_event', {}), p.list()[1].uses, p.on('run_backup')], [true, true, 1, false]);
  p.set('create_event', false);
  assert.deepEqual([p.on('create_event'), p.now('create_event', {}), p.list()[1].uses], [false, false, 0]);
});

test('not while paused, not after ten in 24 hours, and not when it is too long to be checked', () => {
  const s = setup();
  s.p.set('create_event', true);
  s.paused = true;
  assert.equal(s.p.now('create_event', {}), false);
  s.paused = false;
  s.done(25);
  for (let i = 0; i < 9; i += 1) s.done(i);
  assert.equal(s.p.now('create_event', {}), true);
  s.done(23);
  assert.equal(s.p.now('create_event', {}), false);
  s.db.exec('DELETE FROM pending_approvals');
  assert.equal(s.p.now('create_event', { notes: 'x'.repeat(12000) }), false);
});
