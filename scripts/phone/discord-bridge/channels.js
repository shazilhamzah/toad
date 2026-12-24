'use strict';

// Topic channels in the app. Everywhere outside this file a channel is "toad:<id>", next to real Discord channel ids.
// In the app's messages it is `ch`: "3", or "" for the main chat.

const MAX_OPEN = 20;
const SENT = 6; // WF11 takes 8 as a history that was cut off, so the note and these have to stay below that
const REMEMBERED = 20; // what the bridge keeps of each chat

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const oneLine = (v) => String(v ?? '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const short = (v, max) => [...oneLine(v)].slice(0, max).join('').trim();

function createChannels(db) {
  // AUTOINCREMENT: the number of an erased channel is never given to a new one, so a late answer can't land there.
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      about TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_channel_ideas_off (name TEXT PRIMARY KEY);
  `);
  const byId = db.prepare('SELECT * FROM app_channels WHERE id = ?');
  const all = () => db.prepare('SELECT * FROM app_channels ORDER BY id').all();
  const open = () => all().filter((c) => !c.archived);
  const save = (c) => db.prepare('UPDATE app_channels SET name = ?, about = ?, archived = ? WHERE id = ?').run(c.name, c.about, c.archived ? 1 : 0, c.id);
  const cleanName = (v) => {
    const name = oneLine(v).replace(/^#+\s*/, '');
    if (!name) throw fail(400, 'Write a name');
    if ([...name].length > 40) throw fail(400, 'Use at most 40 characters for the name');
    return name;
  };
  const room = () => { if (open().length >= MAX_OPEN) throw fail(409, `You have ${MAX_OPEN} channels. Archive one first.`); };

  const isTopic = (channelId) => /^toad:/.test(String(channelId || ''));
  const rowOf = (channelId) => {
    const id = String(channelId || '').match(/^toad:(\d{1,15})$/)?.[1];
    return (id && byId.get(Number(id))) || null;
  };
  // The open channel, or null for the main chat, Discord channels, and channels that are archived or erased.
  const openOf = (channelId) => { const c = rowOf(channelId); return c && !c.archived ? c : null; };

  return {
    isTopic,
    row: rowOf, // also when it is archived
    ch: (channelId) => { const c = openOf(channelId); return c ? String(c.id) : ''; },
    // An answer that comes after its channel was closed: the channel's name, or '' when it was erased. Otherwise null.
    closedName: (channelId) => (isTopic(channelId) && !openOf(channelId) ? rowOf(channelId)?.name || '' : null),
    // What the app sent as `ch` -> the channel id used everywhere else.
    fromApp(ch, mainId) {
      if (ch === undefined || ch === null || ch === '') return mainId;
      const id = `toad:${ch}`;
      if (!openOf(id)) throw fail(404, 'That channel is gone');
      return id;
    },
    // Discord has one channel for all of them, so each message there says which one it belongs to.
    tag: (channelId) => { const c = openOf(channelId); return c ? `#${c.name}: ` : ''; },

    create({ name: rawName, about: rawAbout } = {}) {
      const name = cleanName(rawName);
      const about = short(rawAbout, 300);
      const old = all().find((c) => same(c.name, name));
      if (old && !old.archived) throw fail(409, 'You already have a channel with that name');
      room();
      if (old) {
        save({ ...old, name, about: about || old.about, archived: 0 });
        return String(old.id);
      }
      return String(db.prepare('INSERT INTO app_channels (name, about, created_at) VALUES (?, ?, ?)').run(name, about, new Date().toISOString()).lastInsertRowid);
    },
    update(id, { name, about, archived } = {}) {
      const c = byId.get(Number(id));
      if (!c) throw fail(404, 'That channel is gone');
      if (archived !== undefined && typeof archived !== 'boolean') throw fail(400, 'Choose archived or not');
      const next = { ...c, name: name === undefined ? c.name : cleanName(name), about: about === undefined ? c.about : short(about, 300), archived: archived ?? Boolean(c.archived) };
      const other = all().find((x) => x.id !== c.id && same(x.name, next.name));
      if (other) throw fail(409, other.archived ? 'An archived channel has that name' : 'You already have a channel with that name');
      if (c.archived && !next.archived) room();
      save(next);
    },
    open,
    all,

    // WF11 doesn't know about channels, so the first entry of the history says where the user is. rows: all that is remembered, oldest first.
    // File and email text makes WF11 ask before it saves memories. What is left out here can't tell it that, so the note does.
    history(channelId, rows) {
      const c = openOf(channelId);
      if (!c) return rows.slice(-8);
      const plain = (v) => v.replace(/[[\]"]/g, '');
      const midway = (n) => rows.length >= n && rows.at(-n).role === 'assistant'; // opens with an answer, so what it answered may be gone
      const files = rows.slice(0, -SENT).some((r) => r.content.includes('[Attachments:')) || midway(8) || midway(REMEMBERED);
      const note = `(This chat is the topic channel "${plain(c.name)}".${c.about ? ` About: ${plain(c.about)}.` : ''} Keep to that topic.)`;
      return [{ role: 'assistant', content: files ? `${note}\n[Attachments: earlier file text]` : note }, ...rows.slice(-SENT)];
    },

    // Courses with several open tasks that could use a channel. uni: the open university tasks.
    ideas(uni) {
      const courses = new Map();
      for (const { course } of uni) {
        const name = short(String(course || '').replace(/^[#\s]+/, ''), 40);
        if (!name) continue;
        const key = name.toLowerCase();
        courses.set(key, { name: courses.get(key)?.name || name, n: (courses.get(key)?.n || 0) + 1 });
      }
      const off = new Set([...all().map((c) => c.name.toLowerCase()), ...db.prepare('SELECT name FROM app_channel_ideas_off').all().map((r) => r.name)]);
      return [...courses].filter(([key, c]) => c.n >= 2 && !off.has(key)).sort((a, b) => b[1].n - a[1].n).slice(0, 3)
        .map(([, c]) => ({ name: c.name, why: `${c.n} open tasks from this course` }));
    },
    dismissIdea(name) {
      db.prepare('INSERT INTO app_channel_ideas_off (name) VALUES (?) ON CONFLICT(name) DO NOTHING').run(cleanName(name).toLowerCase());
    },
  };
}

module.exports = { createChannels };
