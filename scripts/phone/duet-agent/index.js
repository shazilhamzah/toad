'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { createAgent } = require('./agent.js');
const { createPool } = require('./warm-agy.js');

const HOST = '127.0.0.1';
const PORT = Number.parseInt(process.env.AGENT_PORT || '3457', 10);
const SECRET = process.env.BRIDGE_SHARED_SECRET || '';
const BRIDGE_URL = process.env.BRIDGE_URL || 'http://127.0.0.1:3456';
const TOOLS_URL = process.env.AGENT_TOOLS_URL || 'http://127.0.0.1:5678/webhook/agent-tools';
const DB_PATH = process.env.STATE_DB_PATH || '/root/n8n-server/state.db';
const WORKSPACE = path.resolve(process.env.WORKSPACE_DIR || '/root/n8n-server/workspace');
const EXTRACT_SCRIPT = process.env.EXTRACT_SCRIPT || '/root/n8n-server/extract-file.py';
const READ_CHUNK = 12000;

const pool = createPool();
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
    throw new Error(String(data?.error || data?.message || `HTTP ${res.status}`).slice(0, 500));
  }
  return data;
}
const bridge = (route, body) => callJson(`${BRIDGE_URL}${route}`, body, { timeoutMs: 20000 });
const n8n = async (tool, args, signal) => (await callJson(TOOLS_URL, { tool, args }, { signal, timeoutMs: 60000 })).data;

function createFiles(root, extract) {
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
      const body = await text(safe(rel));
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

function createServer(agent, models = pool) {
  return http.createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && pathname === '/healthz') return send(200, { ok: true });
      if (!authorized(req)) return send(401, { ok: false, error: 'Unauthorized' });
      if (req.method === 'GET' && pathname === '/tasks') return send(200, { ok: true, tasks: searchParams.get('full') === '1' ? agent.listFull() : agent.list() });
      const action = pathname.match(/^\/tasks\/(\d+)\/(stop|resume)$/);
      if (req.method === 'POST' && action) return send(200, { ok: true, task: await agent[action[2]](action[1]) });
      const answered = pathname.match(/^\/tasks\/(\d+)\/answer$/);
      if (req.method === 'POST' && answered) {
        const { text } = await readBody(req);
        return send(200, { ok: true, task: await agent.answer({ id: answered[1], text }) });
      }
      // The chat workflow (WF0) asks here. Unguarded, like its own agy call, so agy's web search still works.
      if (req.method === 'POST' && pathname === '/ask') {
        const { prompt, model, effort, timeout_sec: seconds } = await readBody(req, 1024 * 1024);
        if (typeof prompt !== 'string' || !prompt.trim()) throw Object.assign(new Error('prompt is required'), { statusCode: 400 });
        const spec = { model, effort, guarded: false };
        const gone = new AbortController();
        res.on('close', () => gone.abort());
        try {
          const response = await models.askOnce(prompt, { ...spec, signal: gone.signal, timeoutMs: Math.min(Math.max(Number(seconds) || 150, 10), 600) * 1000 });
          send(200, { ok: true, response });
        } catch (err) {
          send(502, { ok: false, error: err.message });
        }
        models.warm(spec); // a follow-up is likely
        return undefined;
      }
      // Sent while the app is open or a message is on its way.
      if (req.method === 'POST' && pathname === '/warm') {
        const { model, effort } = await readBody(req);
        return send(200, { ok: true, warm: models.warm({ model, effort, guarded: false }) });
      }
      if (req.method === 'POST' && pathname === '/tasks') return send(200, { ok: true, ...agent.start(await readBody(req)) });
      if (req.method === 'POST' && pathname === '/answer') return send(200, { ok: true, task: await agent.answer(await readBody(req)) });
      return send(404, { ok: false, error: 'Not found' });
    } catch (err) {
      if (!err.statusCode) console.error('[duet-agent] request failed:', err);
      return send(err.statusCode || 500, { ok: false, error: err.message });
    }
  });
}

if (require.main === module) {
  if (!SECRET) {
    console.error('[duet-agent] BRIDGE_SHARED_SECRET is not set');
    process.exit(1);
  }
  const agent = createAgent({
    db: new DatabaseSync(DB_PATH),
    askModel,
    warmModel: (options) => pool.warm(options),
    n8n,
    bridge,
    files: createFiles(WORKSPACE, extractText),
    limits: { readOnly: process.env.AGENT_READ_ONLY === '1' },
  });
  createServer(agent).listen(PORT, HOST, () => {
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
  setInterval(() => agent.retryDeliveries().catch(() => {}), 60000);
}

module.exports = { askModel, createFiles, createServer };
