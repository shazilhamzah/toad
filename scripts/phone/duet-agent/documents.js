'use strict';

// Files Toad makes: Word, Excel, slides, CSV, web pages and notes. The AI gives structured content, never code,
// and make-file.py builds the file. The content is kept, so a file can be changed later and changes can be undone.

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const KINDS = ['docx', 'xlsx', 'pptx', 'csv', 'html'];
const KEEP = 20; // versions per file
const oops = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

// Replaces text everywhere in the content, and counts how often. A number is only replaced as a whole.
function replaceIn(value, find, replace) {
  let hits = 0;
  const walk = (v) => {
    if (typeof v === 'string') {
      const parts = v.split(find);
      hits += parts.length - 1;
      return parts.join(replace);
    }
    if (typeof v === 'number' && String(v) === find) {
      hits += 1;
      return replace.trim() !== '' && Number.isFinite(Number(replace)) ? Number(replace) : replace;
    }
    if (Array.isArray(v)) return v.map(walk);
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
  };
  return { value: walk(value), hits };
}

const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const grid = (rows) => {
  const list = (rows || []).filter(Array.isArray).slice(0, 200);
  const width = Math.max(1, ...list.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: width }, (_, i) => cell(r[i])).join(' | ')} |`;
  return list.length ? [line(list[0]), `|${' --- |'.repeat(width)}`, ...list.slice(1).map(line)].join('\n') : '';
};

// The content as markdown, for showing it in the app.
function toMarkdown(kind, c) {
  if (kind === 'md') return c.text;
  if (kind === 'csv') return grid(c.rows);
  if (kind === 'xlsx') return c.sheets.map((s) => `## ${s.name || 'Sheet'}\n\n${grid(s.rows)}${s.rows.length > 200 ? `\n\nThe first 200 of ${s.rows.length} rows.` : ''}`).join('\n\n');
  const head = [c.title ? `# ${c.title}` : '', c.subtitle || ''];
  if (kind === 'pptx') {
    return [...head, ...c.slides.map((s, i) => [`## ${i + 1}. ${s.title || ''}`, (s.points || []).map((p) => `- ${p}`).join('\n'), s.table ? grid(s.table) : '', s.notes ? `> ${String(s.notes).replace(/\n/g, '\n> ')}` : ''].filter(Boolean).join('\n\n'))].filter(Boolean).join('\n\n');
  }
  return [...head, ...c.blocks.map((b) => (b.h ? `## ${b.h}` : b.h2 ? `### ${b.h2}` : b.list ? b.list.map((x, i) => `${b.numbered ? `${i + 1}.` : '-'} ${x}`).join('\n') : b.table ? grid(b.table) : String(b.p ?? '')))].filter(Boolean).join('\n\n');
}

// agy keeps a copy of every conversation. Its login, settings and skills are in other places and stay.
function clearAgyHistory(dir) {
  let count = 0;
  for (const sub of ['conversations', 'brain', 'implicit', 'log', 'crashes', 'presence']) {
    const full = path.join(dir, sub);
    for (const name of fs.existsSync(full) ? fs.readdirSync(full) : []) {
      fs.rmSync(path.join(full, name), { recursive: true, force: true });
      count += 1;
    }
  }
  for (const f of ['conversation_summaries.db', 'conversation_summaries.db-wal', 'conversation_summaries.db-shm', 'cache/last_conversations.json']) fs.rmSync(path.join(dir, f), { force: true });
  return count;
}

function createDocuments({ db, root, script, python = 'python3', now = () => Date.now() }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_files (
      path TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      task_id INTEGER,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_file_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_app_file_versions ON app_file_versions (path, id);
  `);
  const iso = () => new Date(now()).toISOString();
  const q = {
    get: db.prepare('SELECT * FROM app_files WHERE path = ?'),
    put: db.prepare(`INSERT INTO app_files (path, kind, content, task_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET kind = excluded.kind, content = excluded.content, task_id = COALESCE(excluded.task_id, task_id), updated_at = excluded.updated_at`),
    pin: db.prepare('INSERT INTO app_files (path, pinned, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET pinned = excluded.pinned'),
    all: db.prepare("SELECT f.path, f.kind, f.content <> '' AS editable, f.task_id, f.pinned, (SELECT count(*) FROM app_file_versions v WHERE v.path = f.path) AS versions FROM app_files f"),
    keep: db.prepare('INSERT INTO app_file_versions (path, content, created_at) VALUES (?, ?, ?)'),
    last: db.prepare('SELECT * FROM app_file_versions WHERE path = ? ORDER BY id DESC LIMIT 1'),
    drop: db.prepare('DELETE FROM app_file_versions WHERE id = ?'),
    trim: db.prepare(`DELETE FROM app_file_versions WHERE path = ? AND id NOT IN (SELECT id FROM app_file_versions WHERE path = ? ORDER BY id DESC LIMIT ${KEEP})`),
  };
  let queue = Promise.resolve(); // one file at a time: the phone has little memory
  const inTurn = (fn) => {
    const mine = queue.then(fn);
    queue = mine.catch(() => {});
    return mine;
  };

  // Only names directly inside the workspace's folders, never through a link.
  function place(rel, { exists = false } = {}) {
    const m = /^(research|uni|uploads|inbox)\/([^/\\\0]+)$/.exec(String(rel || ''));
    if (!m || m[2].startsWith('.')) throw oops('File not found. Use a path from list_files', 404);
    const full = path.join(root, m[1], m[2]);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (stat ? !stat.isFile() : exists) throw oops('File not found. Use a path from list_files', 404);
    return full;
  }

  function build(kind, content, full) {
    if (kind === 'md') {
      const part = path.join(path.dirname(full), `.making-${process.pid}.md`);
      fs.writeFileSync(part, content.text, 'utf8');
      fs.renameSync(part, full);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      // Nothing from this process's environment, so no secret can reach it.
      const child = execFile(python, ['-I', script, kind, full], { timeout: 60000, maxBuffer: 1024 * 1024, env: { PATH: process.env.PATH, LANG: 'C.UTF-8', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) } }, (err, out) => {
        let res = null;
        try { res = JSON.parse(out); } catch { /* it didn't get far enough to answer */ }
        if (res?.ok) resolve();
        else reject(oops(res?.error || `The file could not be built${err?.killed ? ': it took too long' : ''}`));
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(content));
    });
  }

  // A note saved before this existed can still be changed.
  function load(rel) {
    const full = place(rel, { exists: true });
    const row = q.get.get(rel);
    if (row?.content) return { full, kind: row.kind, content: JSON.parse(row.content), task: row.task_id };
    if (/^research\/.+\.md$/i.test(rel)) return { full, kind: 'md', content: { text: fs.readFileSync(full, 'utf8') }, task: null };
    throw oops('This file was not made here, so it cannot be changed. Read it and make a new one with make_file');
  }
  const save = (rel, kind, content, task) => q.put.run(rel, kind, JSON.stringify(content), task ?? null, iso(), iso());

  return {
    make: ({ name, kind, content, taskId }) => inTurn(async () => {
      if (!KINDS.includes(kind) && kind !== 'md') throw oops(`"kind" must be one of ${KINDS.join(', ')}`);
      if (!content || typeof content !== 'object' || Array.isArray(content)) throw oops('"content" must be an object');
      const base = String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+|-+$/g, '').slice(0, 60) || 'file';
      let rel;
      for (let n = 1; n < 100; n += 1) {
        rel = `research/${taskId ? `task${taskId}-` : ''}${base}${n > 1 ? `-${n}` : ''}.${kind}`;
        if (!fs.existsSync(path.join(root, rel))) break;
      }
      const full = place(rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      await build(kind, content, full);
      save(rel, kind, content, taskId);
      return { path: full, rel, name: path.basename(full) };
    }),
    // Either small replacements or the whole new content. The version before is kept.
    edit: (rel, { changes, content }, taskId) => inTurn(async () => {
      const old = load(rel);
      let next = content;
      if (Array.isArray(changes) && changes.length) {
        next = old.content;
        for (const c of changes.slice(0, 50)) {
          const find = String(c?.find ?? '');
          if (!find) throw oops('Each change needs "find"');
          const done = replaceIn(next, find, String(c.replace ?? ''));
          if (!done.hits) throw oops(`"${find.slice(0, 80)}" is not in the file. Read it first and copy the text exactly`);
          next = done.value;
        }
      }
      if (typeof next === 'string' && old.kind === 'md') next = { text: next };
      if (!next || typeof next !== 'object' || Array.isArray(next) || (old.kind === 'md' && typeof next.text !== 'string')) throw oops('Give "changes" or the whole new "content"');
      if (JSON.stringify(next) === JSON.stringify(old.content)) throw oops('That changes nothing');
      await build(old.kind, next, old.full);
      q.keep.run(rel, JSON.stringify(old.content), iso());
      q.trim.run(rel, rel);
      save(rel, old.kind, next, taskId);
      return { path: old.full, rel, name: path.basename(old.full) };
    }),
    undo: (rel) => inTurn(async () => {
      const old = load(rel);
      const before = q.last.get(rel);
      if (!before) throw oops('There is nothing to undo', 409);
      const content = JSON.parse(before.content);
      await build(old.kind, content, old.full);
      save(rel, old.kind, content, null);
      q.drop.run(before.id);
      return { left: q.all.all().find((f) => f.path === rel).versions };
    }),
    // Every file in the workspace, uploads included, and what is known about them.
    clear: () => inTurn(async () => {
      let files = 0;
      for (const dir of ['research', 'uni', 'uploads', 'inbox']) {
        const full = path.join(root, dir);
        for (const e of fs.existsSync(full) ? fs.readdirSync(full, { withFileTypes: true }) : []) {
          if (!e.isFile()) continue;
          fs.unlinkSync(path.join(full, e.name));
          files += 1;
        }
      }
      db.exec('DELETE FROM app_files; DELETE FROM app_file_versions;');
      return files;
    }),
    pin(rel, on) {
      place(rel, { exists: true });
      q.pin.run(rel, on ? 1 : 0, iso(), iso());
    },
    // null when the file wasn't made here.
    content(rel) {
      const row = q.get.get(String(rel || ''));
      return row?.content && fs.existsSync(place(rel)) ? { kind: row.kind, content: JSON.parse(row.content) } : null;
    },
    preview(rel) {
      const it = this.content(rel);
      if (!it) throw oops('No preview', 404);
      return { kind: it.kind, markdown: toMarkdown(it.kind, it.content) };
    },
    list: () => q.all.all().map((f) => ({ ...f, editable: Boolean(f.editable) || /^research\/.+\.md$/i.test(f.path), pinned: Boolean(f.pinned) })),
  };
}

module.exports = { createDocuments, clearAgyHistory, KINDS };
