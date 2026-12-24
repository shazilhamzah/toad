'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { createAgent } = require('./agent.js');
const { createPool } = require('./warm-agy.js');
const { review } = require('./review.js');
const { createDocuments, clearAgyHistory } = require('./documents.js');
const { createMail } = require('./mail.js');
const { createCheckin } = require('./checkin.js');

const HOST = '127.0.0.1';
const PORT = Number.parseInt(process.env.AGENT_PORT || '3457', 10);
const SECRET = process.env.BRIDGE_SHARED_SECRET || '';
const BRIDGE_URL = process.env.BRIDGE_URL || 'http://127.0.0.1:3456';
const TOOLS_URL = process.env.AGENT_TOOLS_URL || 'http://127.0.0.1:5678/webhook/agent-tools';
const DB_PATH = process.env.STATE_DB_PATH || '/root/n8n-server/state.db';
const WORKSPACE = path.resolve(process.env.WORKSPACE_DIR || '/root/n8n-server/workspace');
const EXTRACT_SCRIPT = process.env.EXTRACT_SCRIPT || '/root/n8n-server/extract-file.py';
const AGY_DIR = process.env.AGY_DIR || '/root/.gemini/antigravity-cli';
const MAKE_SCRIPT = process.env.MAKE_SCRIPT || '/root/n8n-server/make-file.py';
const DOC_PYTHON = process.env.DOC_PYTHON || '/root/n8n-server/doc-venv/bin/python3';
const READ_CHUNK = 12000;

let saveMemory = () => false; // the owner's setting, once the database is open
const pool = createPool({ allowed: () => !saveMemory() });
// Whether the AI answers at all, for the bridge's watch. Being stopped, or trying a tool it may not use, isn't a fault.
let aiFails = 0;
const askOnce = pool.askOnce;
pool.askOnce = (prompt, options) => askOnce(prompt, options).then((r) => { aiFails = 0; return r; }, (err) => {
  if (err.code !== 'NATIVE_TOOL' && !options?.signal?.aborted) aiFails += 1;
  throw err;
});
const askModel = (prompt, options) => pool.askOnce(prompt, options);

async function callJson(url, body, { signal, timeoutMs }) {
  const res = await fetch(url, {
    method: body === null ? 'GET' : 'POST',
    headers: { 'X-Bridge-Secret': SECRET, 'Content-Type': 'application/json' },
    ...(body === null ? {} : { body: JSON.stringify(body) }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    // logged: the app has the message, only Discord couldn't be reached.
    throw Object.assign(new Error(String(data?.error || data?.message || `HTTP ${res.status}`).slice(0, 500)), { logged: data?.logged === true });
  }
  return data;
}
const bridge = (route, body) => callJson(`${BRIDGE_URL}${route}`, body, { timeoutMs: 20000 });
// Tasks and calendars are read through the bridge, which keeps everything that shows them the same.
const lists = new Map(); // task id -> the Google list it is in
const n8n = async (tool, args, signal) => {
  if (tool === 'list_tasks') {
    const { tasks } = await callJson(`${BRIDGE_URL}/tasks?age=20`, null, { signal, timeoutMs: 60000 });
    lists.clear();
    tasks.forEach((t) => lists.set(t.id, t.list));
    return tasks.map(({ list, list_name: name, ...t }) => ({ ...t, ...(name ? { list: name } : {}) }));
  }
  if (tool === 'get_calendar') return (await callJson(`${BRIDGE_URL}/calendar`, args, { signal, timeoutMs: 60000 })).events;
  const list = lists.get(args?.id);
  const { data } = await callJson(TOOLS_URL, { tool, args: list ? { ...args, list } : args }, { signal, timeoutMs: 60000 });
  if (/^(create|update|complete|reopen)_task$/.test(tool)) {
    await bridge('/tasks/changed', { id: args.id, ...(tool === 'complete_task' ? { done: true } : tool === 'reopen_task' ? { done: false } : {}) }).catch(() => {}); // it notices by itself within minutes
  }
  return data;
};

function createFiles(root, extract, docs) {
  const cache = new Map();
  // Real paths only, so a link inside the workspace can't point outside it.
  function safe(rel) {
    const base = fs.realpathSync(root);
    let full;
    try {
      full = fs.realpathSync(path.resolve(base, rel));
    } catch {
      throw new Error('File not found. Use a path from list_files');
    }
    if (!full.startsWith(base + path.sep) || !fs.statSync(full).isFile()) throw new Error('File not found. Use a path from list_files');
    return full;
  }
  async function text(full) {
    const key = `${full}:${fs.statSync(full).mtimeMs}`;
    if (!cache.has(key)) {
      if (cache.size > 30) cache.clear();
      cache.set(key, await extract(full));
    }
    return cache.get(key);
  }
  function all() {
    if (!fs.existsSync(root)) return [];
    const base = fs.realpathSync(root);
    return fs.readdirSync(base, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.join(e.parentPath, e.name))
      .map((full) => ({ full, path: path.relative(base, full).split(path.sep).join('/'), at: fs.statSync(full).mtimeMs }))
      .sort((a, b) => b.at - a.at);
  }
  return {
    async list(query) {
      const files = all();
      const show = (f) => ({ path: f.path, modified: new Date(f.at).toISOString().slice(0, 10) });
      if (!query) return { total: files.length, files: files.slice(0, 30).map(show) };
      const word = query.toLowerCase();
      const hits = files.filter((f) => f.path.toLowerCase().includes(word));
      const rest = files.filter((f) => !hits.includes(f));
      for (const f of rest.slice(0, 12)) {
        const body = await text(f.full).catch(() => '');
        if (body.toLowerCase().includes(word)) hits.push(f);
      }
      return {
        files: hits.slice(0, 30).map(show),
        ...(rest.length > 12 ? { note: `Only the 12 newest other files were searched inside, out of ${rest.length}` } : {}),
      };
    },
    async read(rel, offset) {
      const full = safe(rel);
      const made = docs?.content(rel);
      const body = !made ? await text(full) : made.kind === 'md' ? made.content.text : JSON.stringify(made.content);
      return { path: rel, total_characters: body.length, offset, text: body.slice(offset, offset + READ_CHUNK) };
    },
  };
}

function extractText(full) {
  return new Promise((resolve, reject) => {
    execFile('python3', [EXTRACT_SCRIPT, full, '--max-chars', '200000'], { timeout: 30000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return reject(new Error(`Could not read this file: ${err.message.slice(0, 200)}`));
      try {
        const parsed = JSON.parse(out.trim());
        if (parsed.ok === false) return reject(new Error(parsed.error || 'Could not read this file'));
        resolve(String(parsed.text || ''));
      } catch {
        reject(new Error('Could not read this file'));
      }
    });
  });
}

function authorized(req) {
  const a = Buffer.from(String(req.headers['x-bridge-secret'] || ''));
  const b = Buffer.from(SECRET);
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readBody(req, limit = 256 * 1024) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw Object.assign(new Error('Body too large'), { statusCode: 413 });
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { statusCode: 400 });
  }
}

function createServer(agent, models = pool, { checkin, mail, docs } = {}) {
  return http.createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && pathname === '/healthz') return send(200, { ok: true, ai_failing: aiFails >= 3 });
      if (!authorized(req)) return send(401, { ok: false, error: 'Unauthorized' });
      if (req.method === 'GET' && pathname === '/tasks') return send(200, { ok: true, tasks: searchParams.get('full') === '1' ? agent.listFull() : agent.list() });
      const action = pathname.match(/^\/tasks\/(\d+)\/(stop|resume)$/);
      const steered = pathname.match(/^\/tasks\/(\d+)\/steer$/);
      if (req.method === 'POST' && steered) return send(200, { ok: true, task: await agent.steer(steered[1], (await readBody(req)).text) });
      if (req.method === 'POST' && action) return send(200, { ok: true, task: await agent[action[2]](action[1]) });
      const answered = pathname.match(/^\/tasks\/(\d+)\/answer$/);
      if (req.method === 'POST' && answered) {
        const { text } = await readBody(req);
        return send(200, { ok: true, task: await agent.answer({ id: answered[1], text }) });
      }
      // The n8n workflows (WF0) ask here. Only chat and research get web search: the others read
      // other people's email, which must not be able to make the assistant look anything up.
      if (req.method === 'POST' && pathname === '/ask') {
        const { prompt, model, effort, timeout_sec: seconds, tools, warm = true } = await readBody(req, 1024 * 1024);
        if (typeof prompt !== 'string' || !prompt.trim()) throw Object.assign(new Error('prompt is required'), { statusCode: 400 });
        const spec = { model, effort, tools: tools === 'search' ? 'search' : 'none' };
        const gone = new AbortController();
        res.on('close', () => gone.abort());
        try {
          const options = { ...spec, signal: gone.signal, timeoutMs: Math.min(Math.max(Number(seconds) || 150, 10), 600) * 1000 };
          const response = await models.askOnce(prompt, options).catch((err) => {
            if (err.code !== 'NATIVE_TOOL') throw err;
            const allowed = spec.tools === 'search' ? 'Web search is the only built-in tool you may use' : 'You may not use any built-in tool';
            return models.askOnce(`${prompt}\n\nIMPORTANT: ${allowed}. Answer from what is written above.`, options);
          });
          send(200, { ok: true, response });
        } catch (err) {
          send(502, { ok: false, error: err.message });
        }
        if (warm) models.warm(spec); // a follow-up is likely
        return undefined;
      }
      // Sent while the app is open or a message is on its way.
      if (req.method === 'POST' && pathname === '/warm') {
        const { model, effort } = await readBody(req);
        return send(200, { ok: true, warm: models.warm({ model, effort, tools: 'search' }) });
      }
      // Does this action match what the user asked for? Asked by the bridge for each approval card.
      if (req.method === 'POST' && pathname === '/review') return send(200, { ok: true, ...(await review(models.askOnce, await readBody(req))) });
      // Check-ins. /brief is asked by WF12 and /related by WF14.
      if (req.method === 'GET' && pathname === '/suggestions') return send(200, { ok: true, suggestions: checkin.list() });
      const decided = pathname.match(/^\/suggestions\/(\d+)\/(start|later|dismiss|reopen)$/);
      if (req.method === 'POST' && decided) return send(200, { ok: true, ...(await checkin.act(decided[1], decided[2])) });
      if (req.method === 'POST' && pathname === '/checkin') {
        runCheckin(checkin.checkin);
        return send(200, { ok: true, started: true });
      }
      if (req.method === 'POST' && pathname === '/brief') return send(200, { ok: true, ...(await checkin.brief()) });
      if (req.method === 'POST' && pathname === '/related') {
        const { subject, people } = await readBody(req);
        return send(200, { ok: true, emails: await mail.related(subject, Array.isArray(people) ? people : []) });
      }
      // Files made here: what the app shows beside the plain file list.
      if (req.method === 'GET' && pathname === '/files') {
        return send(200, { ok: true, files: docs.list().map((f) => ({ ...f, sources: f.task_id ? agent.sources(f.task_id) : [] })) });
      }
      if (req.method === 'GET' && pathname === '/files/preview') return send(200, { ok: true, ...docs.preview(searchParams.get('path')) });
      if (req.method === 'POST' && pathname === '/files/pin') {
        const { path: rel, on } = await readBody(req);
        docs.pin(rel, on === true);
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && pathname === '/erase') {
        if ((await readBody(req)).confirm !== 'DELETE') throw Object.assign(new Error('Not confirmed'), { statusCode: 400 });
        const tasks = await agent.clear();
        const files = await docs.clear();
        models.close?.(); // the waiting agy would write its history again
        return send(200, { ok: true, deleted: { tasks, suggestions: checkin.clear(), files, ai_history: clearAgyHistory(AGY_DIR) } });
      }
      if (req.method === 'POST' && pathname === '/files/undo') return send(200, { ok: true, ...(await docs.undo((await readBody(req)).path)) });
      if (req.method === 'POST' && pathname === '/tasks') return send(200, { ok: true, ...agent.start(await readBody(req)) });
      if (req.method === 'POST' && pathname === '/answer') return send(200, { ok: true, task: await agent.answer(await readBody(req)) });
      return send(404, { ok: false, error: 'Not found' });
    } catch (err) {
      if (!err.statusCode) console.error('[duet-agent] request failed:', err);
      return send(err.statusCode || 500, { ok: false, error: err.message });
    }
  });
}

// Runs in the background. Only counts are logged, never what an email said.
const runCheckin = (run) => run()
  .then((r) => r && console.log(`[duet-agent] check-in: ${r.added} new, ${r.urgent} urgent, ${r.settled} settled${r.missing.length ? `, could not read ${r.missing.join(', ')}` : ''}`))
  .catch((err) => console.warn(`[duet-agent] check-in failed: ${err.message}`));

if (require.main === module) {
  if (!SECRET) {
    console.error('[duet-agent] BRIDGE_SHARED_SECRET is not set');
    process.exit(1);
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA secure_delete = ON'); // deleted text is overwritten on disk
  // The bridge owns this table and creates it, so it may not be there on the very first start.
  saveMemory = () => {
    try {
      return db.prepare("SELECT value FROM assistant_settings WHERE key = 'save_memory'").get()?.value === '1';
    } catch {
      return false;
    }
  };
  const mail = createMail({ db, n8n });
  const docs = createDocuments({ db, root: WORKSPACE, script: MAKE_SCRIPT, python: fs.existsSync(DOC_PYTHON) ? DOC_PYTHON : 'python3' });
  const agent = createAgent({
    db,
    mail,
    docs,
    askModel,
    warmModel: (options) => pool.warm(options),
    n8n,
    bridge,
    files: createFiles(WORKSPACE, extractText, docs),
    limits: { readOnly: process.env.AGENT_READ_ONLY === '1' },
  });
  const checkin = createCheckin({ db, askModel, n8n, bridge, mail, startTask: (task) => agent.start(task) });
  createServer(agent, pool, { checkin, mail, docs }).listen(PORT, HOST, () => {
    console.log(`[duet-agent] Listening on http://${HOST}:${PORT}`);
    // Give the bridge time to reach Discord after a reboot.
    setTimeout(() => agent.recover().catch((err) => console.error('[duet-agent] recovery failed:', err)), 15000);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      pool.close();
      process.exit(0);
    });
  }
  setInterval(() => runCheckin(checkin.tick), 60000);
  setInterval(() => agent.retryDeliveries().catch(() => {}), 60000);
}

module.exports = { askModel, callJson, createFiles, createServer };
