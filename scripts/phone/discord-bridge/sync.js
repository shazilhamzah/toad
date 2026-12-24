'use strict';

// Keeps university tasks the same in Google Tasks, Toad, Discord and the Outlook calendar.
// The bridge reads the Google lists for everyone (GET /tasks). After each reading, whatever doesn't match is put right:
// Google decides about names, dates and ticks, unless a change made here hasn't reached Google yet.

const crypto = require('node:crypto');

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const RECENT = 14 * DAY; // how long a finished card can still be opened again from Google
const TIMED = / \((1[0-2]|[1-9]):([0-5]\d) ([AP])M\)$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
const clock = (t) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)} ${Number(t.slice(0, 2)) < 12 ? 'AM' : 'PM'}`;
const parse = (s) => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
const listOf = (row) => row.tasklist_id || '@default';

// Google Tasks keeps only a day, so the time is at the end of the name.
const googleTitle = (p) => `${clean(p.title) || 'University task'}${!p.cancelled && TIME.test(p.due_time || '') ? ` (${clock(p.due_time)})` : ''}`;
function fromGoogle(item) {
  const m = String(item.title).trim().match(TIMED);
  const hour = m ? (Number(m[1]) % 12) + (m[3] === 'P' ? 12 : 0) : 0;
  return { title: clean(String(item.title).trim().replace(TIMED, '')), due_date: DATE.test(item.due || '') ? item.due : '', due_time: m ? `${String(hour).padStart(2, '0')}:${m[2]}` : '' };
}

// The calendar event for a task: exams and quizzes take an hour, a deadline ends at its time and leaves you free.
function eventFor(row, p, today) {
  const over = row.status !== 'open' || p.cancelled || !DATE.test(p.due_date || '');
  const exam = ['exam', 'quiz'].includes(String(p.type || '').toLowerCase());
  if (over && !p.event?.id) return null;
  if (!p.event?.id && (p.due_date < today || String(p.type).toLowerCase() === 'reply_needed')) return null;
  const label = row.status === 'completed' ? 'Done: ' : row.status === 'dismissed' ? 'Dismissed: ' : p.cancelled ? 'Cancelled: ' : over ? 'No date now: ' : exam ? '' : 'Due: ';
  const name = clean(p.title).replace(/ \(cancelled\)$/, '') || 'University task';
  // The mark keeps deadlines out of clash warnings and meeting briefs.
  const body = { subject: `${label}${name}`, showAs: !over && exam ? 'busy' : 'free', categories: ['Toad'] };
  if (over) return { ...body, isReminderOn: false };
  const zone = 'Pakistan Standard Time';
  const text = [p.course ? `Course: ${clean(p.course)}` : '', 'Added by Toad from your university email.'].filter(Boolean).join('\n');
  if (!TIME.test(p.due_time || '')) {
    const next = new Date(Date.parse(`${p.due_date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
    return { ...body, isAllDay: true, isReminderOn: false, start: { dateTime: `${p.due_date}T00:00:00`, timeZone: zone }, end: { dateTime: `${next}T00:00:00`, timeZone: zone }, body: { contentType: 'Text', content: text } };
  }
  const at = Date.parse(`${p.due_date}T${p.due_time}:00Z`);
  const local = (ms) => new Date(ms).toISOString().slice(0, 19);
  const [from, to] = exam ? [at, at + 60 * MIN] : [at - 30 * MIN, at];
  return { ...body, isAllDay: false, isReminderOn: true, start: { dateTime: local(from), timeZone: zone }, end: { dateTime: local(to), timeZone: zone }, body: { contentType: 'Text', content: text } };
}

// tool(name, args): one call to WF15. setStatus, changed and post belong to the bridge: they change the card everywhere.
function createSync({ db, tool, setStatus, changed, post, today, now = Date.now, log = console }) {
  const q = {
    get: db.prepare('SELECT * FROM uni_tasks WHERE discord_message_id = ?'),
    byGoogle: db.prepare('SELECT * FROM uni_tasks WHERE google_task_id = ? ORDER BY created_at DESC LIMIT 1'),
    open: db.prepare("SELECT * FROM uni_tasks WHERE status = 'open' ORDER BY created_at"),
    closed: db.prepare("SELECT * FROM uni_tasks WHERE status <> 'open' AND updated_at > ? ORDER BY created_at"),
    payload: db.prepare('UPDATE uni_tasks SET payload_json = ?, updated_at = ? WHERE discord_message_id = ?'),
    google: db.prepare('UPDATE uni_tasks SET google_task_id = ?, tasklist_id = ? WHERE discord_message_id = ?'),
  };
  let cache = { at: 0, items: null };
  let reading = null;
  let staleSince = 0; // when something was last changed: a reading that began before then is too old
  let rev = 0;
  let fixing = null;
  let calendarOff = 0;

  // Notes about what still has to be done. Read again right before writing, so nothing that changed meanwhile is lost.
  // The new time also makes a list that was read before this too old to judge the task by.
  function note(id, change) {
    const row = q.get.get(id);
    if (!row) return;
    const p = parse(row.payload_json);
    change(p);
    q.payload.run(JSON.stringify(p), new Date(now()).toISOString(), id);
  }
  function invalidate() {
    staleSince = now();
    rev += 1;
  }

  async function read(maxAge = 0) {
    const fits = () => cache.items && cache.at > staleSince && now() - cache.at <= maxAge;
    if (fits()) return cache;
    if (reading) {
      await reading;
      if (cache.at > staleSince) return cache;
    }
    reading ||= (async () => {
      const at = now();
      const items = await tool('list_tasks', {});
      if (!Array.isArray(items)) throw new Error('Google Tasks returned no list');
      cache = { at, items };
    })().finally(() => { reading = null; });
    await reading;
    void fix();
    return cache;
  }

  const fresh = (row, at) => Date.parse(row.updated_at) >= at; // changed here after Google was read

  async function fixTask(old, found, at) {
    const id = old.discord_message_id;
    const p = parse(old.payload_json);
    let item = found.get(old.google_task_id);
    if (fresh(old, at)) return;
    if (item?.list && item.list !== old.tasklist_id) {
      q.google.run(old.google_task_id, item.list, id);
      old = { ...old, tasklist_id: item.list };
    }
    if (old.status !== 'open') {
      if (!item) return;
      if (p.google_tick) {
        await tool('complete_task', { id: old.google_task_id, list: listOf(old) });
        note(id, (x) => { delete x.google_tick; });
        invalidate();
      } else setStatus(id, 'open', 'Put back on your list in Google Tasks.');
      return;
    }
    if (!item) {
      const t = await tool('get_task', { id: old.google_task_id, list: listOf(old) });
      const row = q.get.get(id);
      if (row?.status !== 'open' || fresh(row, at)) return;
      if (t.gone) {
        // Moved to another list, where it can get a new number: the same task, not a deleted one.
        const twin = [...found.values()].find((x) => x.title.trim() === googleTitle(p) && (x.due || '') === (p.due_date || '') && !q.byGoogle.get(x.id));
        if (twin) return void q.google.run(twin.id, twin.list || '@default', id);
        return void setStatus(id, 'dismissed', 'Deleted in Google Tasks.');
      }
      if (t.status === 'completed') return void setStatus(id, 'completed', 'Ticked off in Google Tasks.');
      if (!t.title) return;
      item = t;
    }
    if (p.google_push) {
      const sent = p.google_push;
      await tool('update_task', { id: old.google_task_id, list: listOf(old), body: { title: googleTitle(p), due: DATE.test(p.due_date || '') ? `${p.due_date}T00:00:00.000Z` : null } });
      note(id, (x) => { if (x.google_push === sent) delete x.google_push; });
      return invalidate();
    }
    const theirs = fromGoogle(item);
    const same = theirs.title === clean(p.title) && theirs.due_date === (p.due_date || '') && (p.cancelled || theirs.due_time === (p.due_time || ''));
    if (!same && theirs.title) await changed({ id, by_user: true, google_ok: true, ...theirs, ...(p.cancelled ? { due_time: p.due_time || '', cancelled: true } : {}) });
  }

  // Google was down when the email came. One with the same name is taken over, so it never gets added twice.
  async function addMissing(row, items) {
    const p = parse(row.payload_json);
    const title = googleTitle(p);
    const twin = items.find((t) => t.title.trim() === title && (t.due || '') === (p.due_date || '') && !q.byGoogle.get(t.id));
    const made = twin || await tool('create_task', { title, due_date: DATE.test(p.due_date || '') ? p.due_date : '', notes: [p.summary, p.course ? `Course: ${p.course}` : ''].filter(Boolean).join('\n').slice(0, 1000) });
    if (!made?.id) throw new Error('Google returned no task');
    q.google.run(made.id, made.list || '@default', row.discord_message_id);
    note(row.discord_message_id, (x) => { delete x.google_missing; });
    invalidate();
  }

  async function fixEvent(row) {
    const id = row.discord_message_id;
    const p = parse(row.payload_json);
    if (p.event?.gone) return; // the owner deleted it, so it stays away
    const want = eventFor(row, p, today());
    if (!want) return;
    const sig = crypto.createHash('sha1').update(JSON.stringify(want)).digest('hex').slice(0, 12);
    if (p.event?.sig === sig) return;
    const made = p.event?.id
      ? await tool('move_deadline', { id: p.event.id, body: want })
      // The same number each time: Outlook then ignores a second try of the same event.
      : await tool('add_deadline', { body: { ...want, transactionId: `toad-${crypto.createHash('sha1').update(`${id} ${row.created_at}`).digest('hex').slice(0, 24)}` } });
    if (!made?.id && !made?.gone) throw new Error('Outlook returned no event');
    note(id, (x) => { x.event = made.gone ? { gone: true } : { id: made.id, sig }; });
  }

  // One at a time. A problem with one task never holds up the others; it is tried again after the next reading.
  function fix() {
    if (fixing) return fixing;
    fixing = (async () => {
      const { at, items } = cache;
      const found = new Map(items.map((t) => [t.id, t]));
      const each = async (rows, what, work) => {
        for (const r of rows) {
          const row = q.get.get(r.discord_message_id);
          if (!row) continue;
          try {
            await work(row);
          } catch (err) {
            log.warn(`[sync] ${what} failed: ${err.message}`);
            if (what === 'calendar') { calendarOff = now() + 30 * MIN; return; }
          }
        }
      };
      const recent = new Date(now() - RECENT).toISOString();
      await each(q.open.all().filter((r) => parse(r.payload_json).google_missing && !r.google_task_id), 'adding to Google Tasks', (r) => addMissing(r, items));
      await each([...q.open.all(), ...q.closed.all(recent)].filter((r) => r.google_task_id), 'matching a task', (r) => fixTask(r, found, at));
      await each(q.open.all().filter((r) => parse(r.payload_json).no_card), 'posting a card', post);
      if (now() > calendarOff) await each([...q.open.all(), ...q.closed.all(recent)], 'calendar', fixEvent);
    })().catch((err) => log.warn(`[sync] ${err.message}`)).finally(() => { fixing = null; });
    return fixing;
  }

  // Something was ticked, put back or changed in Toad, by a task or by a workflow. No need to wait for the next reading.
  function told({ id, done } = {}) {
    if (cache.items && id && done === true) cache.items = cache.items.filter((t) => t.id !== id);
    invalidate();
    const row = id ? q.byGoogle.get(String(id)) : null;
    if (row && done === true && row.status === 'open') setStatus(row.discord_message_id, 'completed', 'Ticked off in your list.');
    if (row && done === false && row.status !== 'open') {
      note(row.discord_message_id, (x) => { delete x.google_tick; });
      setStatus(row.discord_message_id, 'open', 'Put back on your list.');
    }
  }

  return { read, last: () => cache, told, note, invalidate, settled: () => fixing || Promise.resolve(), rev: () => rev };
}

module.exports = { createSync, eventFor, fromGoogle, googleTitle };
