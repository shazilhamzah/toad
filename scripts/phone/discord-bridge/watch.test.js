'use strict';

// The watch, with made-up parts. Run: node --test watch.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createWatch, signedOut } = require('./watch.js');

const MIN = 60000;
const T0 = Date.parse('2026-12-23T09:00:00Z');

function setup() {
  const s = { t: T0, up: { n8n: true, agent: true, voice: true, app: true }, online: true, tasks: null, ai: false, discord: true, backup: T0, night: false, told: [], runs: [], errors: new Map() };
  const db = new DatabaseSync(':memory:');
  const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
  let id = 0;
  s.run = (workflow, status, { mode = 'trigger', error } = {}) => { id += 1; s.runs.push([id, workflow, status, mode, stamp(s.t)]); if (error) s.errors.set(id, JSON.stringify([{ a: '1' }, error])); };
  s.fine = () => ['wf-01-inbox-router', 'wf-09-uni-tracker', 'wf-14-duet-scheduler-approvals', 'wf-12-morning-briefing', 'wf-07-weekly-backup'].forEach((w) => s.run(w, 'success'));
  const watch = createWatch({
    db, now: () => s.t, log: { warn: (m) => s.told.push(['LOG', m]) },
    openRuns() {
      const d = new DatabaseSync(':memory:');
      d.exec('CREATE TABLE execution_entity (id INTEGER, workflowId TEXT, status TEXT, mode TEXT, startedAt TEXT); CREATE TABLE execution_data (executionId INTEGER, data TEXT)');
      s.runs.forEach((r) => d.prepare('INSERT INTO execution_entity VALUES (?, ?, ?, ?, ?)').run(...r));
      s.errors.forEach((v, k) => d.prepare('INSERT INTO execution_data VALUES (?, ?)').run(k, v));
      return d;
    },
    online: async () => s.online, alive: async (x) => s.up[x], listTasks: async () => { if (s.tasks) throw new Error(s.tasks); },
    aiFailing: async () => s.ai, discordUp: () => s.discord, lastBackup: () => s.backup, quiet: () => s.night,
    announce: async (title, text) => { s.told.push([title, text]); },
  });
  s.pass = async (minutes, { runs = true } = {}) => { for (let i = 0; i < minutes; i += 5) { s.t += 5 * MIN; if (runs) s.fine(); await watch.tick(); } };
  s.fine();
  return { s, watch };
}

test('says nothing while everything works, or during a short restart', async () => {
  const { s } = setup();
  await s.pass(60);
  s.up.n8n = false;
  await s.pass(5);
  s.up.n8n = true;
  await s.pass(30);
  assert.deepEqual(s.told, []);
});

test('tells once when something stops, once a day while it stays broken, and once when it works', async () => {
  const { s } = setup();
  s.up.voice = false;
  await s.pass(60);
  assert.deepEqual(s.told, [['Calls aren’t working', 'You can still type to Toad.']]);
  await s.pass(24 * 60);
  assert.equal(s.told.length, 2);
  assert.match(s.told[1][0], /^Still a problem: Calls/);
  s.up.voice = true;
  await s.pass(30);
  assert.deepEqual(s.told.slice(2), [['Fixed', 'This works again. Before: Calls aren’t working.']]);
});

test('failed runs in a row count, one alone or a manual one does not, and being signed out is named', async () => {
  const { s, watch } = setup();
  s.run('wf-09-uni-tracker', 'error');
  s.run('wf-09-uni-tracker', 'error', { mode: 'manual' });
  assert.equal((await watch.look()).found.size, 0);
  s.run('wf-09-uni-tracker', 'error', { error: 'The refresh token is invalid: invalid_grant' });
  const { found } = await watch.look();
  assert.deepEqual([...found.keys()], ['wf-09-uni-tracker']);
  assert.match(found.get('wf-09-uni-tracker').text, /signed out of your university Gmail/);
  assert.equal(signedOut('not json'), false);
  assert.equal(signedOut('["ETIMEDOUT"]'), false);
});

test('checks that stopped running count too', async () => {
  const { s, watch } = setup();
  await s.pass(60, { runs: false });
  assert.deepEqual([...(await watch.look()).found.keys()], ['wf-01-inbox-router', 'wf-09-uni-tracker', 'wf-14-duet-scheduler-approvals']);
  assert.match(s.told[0][0], /^\d things have stopped working$|have stopped$/);
});

test('no internet or a stopped n8n does not make everything look broken', async () => {
  const { s } = setup();
  s.online = false;
  s.up.app = false;
  await s.pass(120, { runs: false });
  assert.deepEqual(s.told, []);
  s.online = true;
  s.up.app = true;
  s.up.n8n = false;
  s.tasks = 'HTTP 500';
  await s.pass(30, { runs: false });
  assert.deepEqual(s.told.map((t) => t[0]), ['Toad’s automations have stopped']);
});

test('waits for the morning, and then tells what is still broken', async () => {
  const { s } = setup();
  s.night = true;
  s.up.voice = false;
  s.ai = true;
  await s.pass(120);
  assert.deepEqual(s.told, []);
  s.ai = false;
  await s.pass(10);
  s.night = false;
  await s.pass(10);
  assert.deepEqual(s.told.map((t) => t[0]), ['Calls aren’t working']);
});

test('Google Tasks, the AI, old backups and notifications', async () => {
  const { s, watch } = setup();
  s.tasks = 'list_tasks: 401 Unauthorized';
  s.ai = true;
  s.backup = T0 - 9 * 24 * 60 * MIN;
  watch.report('push', 'failing');
  await s.pass(20);
  assert.equal(s.told.length, 1);
  assert.equal(s.told[0][0], '4 things have stopped working');
  assert.match(s.told[0][1], /signed out of Google Tasks/);
  assert.match(s.told[0][1], /Notifications aren’t reaching your iPhone/);
  watch.report('push', 'gone');
  assert.match((await watch.look()).found.get('push').title, /are off/);
  watch.report('push', 'ok');
  s.tasks = null;
  s.ai = false;
  s.backup = s.t;
  await s.pass(20);
  assert.match(s.told[1][1], /^These work again/);
  assert.equal(watch.issues().length, 0);
});
