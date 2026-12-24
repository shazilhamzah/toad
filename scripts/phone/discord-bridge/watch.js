'use strict';

// Notices when a part of Toad stops working and tells the owner once in plain words, then again when it works.
// Battery, memory and storage are left out on purpose: the owner turned those alerts off.

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const WAIT = 10 * MIN; // a restart takes up to 5 minutes and is nobody's business

// `every`: how long without a run is too long. `fails`: how many failed runs in a row count.
const FLOWS = [
  { id: 'wf-01-inbox-router', every: 40 * MIN, fails: 2, title: 'Outlook email checks have stopped', text: 'New payments and Outlook email aren’t being picked up.', account: 'Outlook' },
  { id: 'wf-09-uni-tracker', every: 45 * MIN, fails: 2, title: 'University email checks have stopped', text: 'New assignments, exams and changes aren’t being picked up.', account: 'your university Gmail' },
  { id: 'wf-14-duet-scheduler-approvals', every: 40 * MIN, fails: 2, title: 'Reminders have stopped', text: 'Reminders, and things you approve, may not go through.' },
  { id: 'wf-12-morning-briefing', every: 26 * 60 * MIN, fails: 1, title: 'The morning brief didn’t go out', text: 'It will be tried again tomorrow at 8:00.' },
  { id: 'wf-07-weekly-backup', every: 0, fails: 1, title: 'The last backup failed', text: 'Your older backups are still there.' },
];

const SIGNED_OUT = /invalid_grant|unauthori[sz]ed|unauthenticated|refresh token|token (?:has |was )?(?:been )?(?:expired|revoked)|invalid credentials|invalidauthenticationtoken|\b401\b/i;
const utc = (s) => Date.parse(`${String(s).replace(' ', 'T').replace(/Z$/, '')}Z`);
const signIn = (account) => `Toad seems to be signed out of ${account}. Sign in again in n8n, under Credentials.`;

// n8n stores a run as one flat JSON list, so every text in it can be looked at.
function signedOut(data) {
  try {
    return JSON.parse(data).some((x) => typeof x === 'string' && x.length < 3000 && SIGNED_OUT.test(x));
  } catch {
    return false;
  }
}

function createWatch({ db, openRuns, online, alive, listTasks, aiFailing, discordUp, lastBackup, quiet = () => false, announce, now = Date.now, log = console }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS watch_issues (key TEXT PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL, since INTEGER NOT NULL, told_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS watch_reports (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  const q = {
    all: db.prepare('SELECT * FROM watch_issues ORDER BY since'),
    put: db.prepare('INSERT INTO watch_issues (key, title, text, since) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET title = excluded.title, text = excluded.text'),
    told: db.prepare('UPDATE watch_issues SET told_at = ? WHERE key = ?'),
    drop: db.prepare('DELETE FROM watch_issues WHERE key = ?'),
    report: db.prepare('INSERT INTO watch_reports (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    reported: db.prepare('SELECT value FROM watch_reports WHERE key = ?'),
  };
  let tasks = { at: 0, issue: null };
  let busy = false;

  function flowIssues(found) {
    const runs = openRuns();
    try {
      const last = runs.prepare("SELECT id, status FROM execution_entity WHERE workflowId = ? AND mode != 'manual' AND status IN ('success', 'error', 'crashed') ORDER BY id DESC LIMIT ?");
      const newest = runs.prepare('SELECT startedAt FROM execution_entity WHERE workflowId = ? ORDER BY id DESC LIMIT 1');
      const detail = runs.prepare('SELECT CASE WHEN length(data) < 3000000 THEN data END AS data FROM execution_data WHERE executionId = ?');
      for (const f of FLOWS) {
        const recent = last.all(f.id, f.fails);
        const failed = recent.length === f.fails && recent.every((r) => r.status !== 'success');
        const start = newest.get(f.id)?.startedAt;
        const late = f.every && start && now() - utc(start) > f.every;
        if (!failed && !late) continue;
        const why = failed && f.account && signedOut(detail.get(recent[0].id)?.data) ? ` ${signIn(f.account)}` : '';
        found.set(f.id, { title: f.title, text: f.text + why });
      }
    } finally {
      runs.close();
    }
  }

  // What is wrong right now. `unsure` are the ones that can't be judged this time, so they stay as they were.
  async function look() {
    const found = new Map();
    const unsure = new Set();
    const [n8n, agent, voice, app] = await Promise.all(['n8n', 'agent', 'voice', 'app'].map((x) => alive(x)));
    if (!n8n) found.set('n8n', { title: 'Toad’s automations have stopped', text: 'Chat replies, email checks, reminders and your budget aren’t working. Restarting the phone usually fixes this.' });
    if (!agent) found.set('agent', { title: 'Background tasks have stopped', text: 'Toad can’t do longer jobs or answer in chat properly right now.' });
    if (!voice) found.set('voice', { title: 'Calls aren’t working', text: 'You can still type to Toad.' });
    if (!app) found.set('app', { title: 'The Toad app isn’t working', text: 'The app and its notifications are down. Discord still works.' });
    if (!discordUp()) found.set('discord', { title: 'Discord is disconnected', text: 'Toad can’t post there right now. The app still works.' });

    if (n8n) {
      try {
        flowIssues(found);
      } catch (err) {
        log.warn(`[watch] runs could not be read: ${err.message}`);
        FLOWS.forEach((f) => unsure.add(f.id));
      }
      if (now() - tasks.at >= (tasks.issue ? 5 : 30) * MIN) {
        const problem = await listTasks().then(() => null, (err) => String(err?.message || 'failed'));
        tasks = { at: now(), issue: problem && { title: 'Google Tasks can’t be reached', text: `Your to-do list isn’t updating.${SIGNED_OUT.test(problem) ? ` ${signIn('Google Tasks')}` : ''}` } };
      }
      if (tasks.issue) found.set('tasks', tasks.issue);
    } else [...FLOWS.map((f) => f.id), 'tasks'].forEach((k) => unsure.add(k));

    if (!agent) unsure.add('ai');
    else if (await aiFailing()) found.set('ai', { title: 'Toad’s AI isn’t answering', text: 'Its last few tries all failed. It may be signed out or over its limit for now.' });

    const backup = lastBackup();
    if (backup && now() - backup > 8 * DAY) found.set('backup', { title: 'There’s been no backup for over a week', text: 'You can start one with /backup in Discord.' });

    const push = q.reported.get('push')?.value;
    if (push === 'failing') found.set('push', { title: 'Notifications aren’t reaching your iPhone', text: 'Toad keeps trying. Until it works, look in the app or here.' });
    if (push === 'gone') found.set('push', { title: 'Notifications are off on your iPhone', text: 'Your iPhone stopped accepting them. Open Toad and turn them on again in Settings.' });
    return { found, unsure };
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (!(await online())) return; // without internet everything would look broken
      const { found, unsure } = await look();
      for (const [key, x] of found) q.put.run(key, x.title, x.text, now());
      const night = quiet();
      const fixed = [];
      const bad = [];
      for (const row of q.all.all()) {
        if (found.has(row.key)) {
          if (!night && now() - row.since >= WAIT && now() - row.told_at >= DAY) bad.push(row);
        } else if (!unsure.has(row.key) && !(night && row.told_at)) {
          q.drop.run(row.key);
          if (row.told_at) fixed.push(row);
        }
      }
      // Marked first: if telling fails halfway, it is not told again and again.
      bad.forEach((r) => q.told.run(now(), r.key));
      if (bad.length === 1) await announce(`${bad[0].told_at ? 'Still a problem: ' : ''}${bad[0].title}`, bad[0].text);
      else if (bad.length) await announce(`${bad.length} things have stopped working`, bad.map((r) => `${r.title}. ${r.text}`).join('\n'));
      if (fixed.length === 1) await announce('Fixed', `This works again. Before: ${fixed[0].title}.`);
      else if (fixed.length) await announce('Fixed', `These work again. Before:\n${fixed.map((r) => `${r.title}.`).join('\n')}`);
    } catch (err) {
      log.warn(`[watch] check failed: ${err.message}`);
    } finally {
      busy = false;
    }
  }

  return { tick, look, report: (key, value) => q.report.run(key, value), issues: () => q.all.all().filter((r) => r.told_at) };
}

module.exports = { createWatch, signedOut };
