'use strict';

// Toad's web server: the app's files, its login, and a small API in front of the bridge and the task agent.
// Only this computer and the owner's Tailscale devices can reach it. The bridge secret never leaves the server.

const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream');
const { createPush, createNotifier } = require('./push.js');
const { memoryUse } = require('./memory.js');

const scrypt = promisify(crypto.scrypt);
const DAY = 24 * 60 * 60 * 1000;
const SESSION_MS = 60 * DAY;
const LOCK_MS = 15 * 60 * 1000;
const MAX_TRIES = 5;
const UPLOAD_BYTES = 15 * 1024 * 1024;
const UPLOAD_KEEP_MS = 60 * 60 * 1000;
const TEXT_CAP = 200 * 1024;
const TODOS_MS = 60 * 1000;
const TODOS_AWAY_MS = 10 * 60 * 1000; // how often the list is read for notifications while the app is closed
const NEWS_MS = 10 * 1000;
const ACTIVE_MS = 9 * 1000; // an open app asks for news at least every 6 s
const AWAKE_MS = 10 * 60 * 1000;
const FILE_DIRS = ['research', 'uni', 'uploads', 'inbox'];
const MAX_CHANNELS = 20; // the bridge's limit, for saying which of its two reasons it was
const NOTE_BYTES = 16000 * 2 * 302; // five minutes of 16-bit sound at 16 kHz
const STATIC = {
  'index.html': 'text/html; charset=utf-8',
  'app.css': 'text/css; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'live.js': 'text/javascript; charset=utf-8',
  'call.js': 'text/javascript; charset=utf-8',
  'note.js': 'text/javascript; charset=utf-8',
  'audio.js': 'text/javascript; charset=utf-8',
  'icons.js': 'text/javascript; charset=utf-8',
  'manifest.webmanifest': 'application/manifest+json',
  'sw.js': 'text/javascript; charset=utf-8',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
  'apple-touch-icon.png': 'image/png',
};
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'microphone=(self), camera=(self), geolocation=()',
};

const fail = (statusCode, message, extra) => Object.assign(new Error(message), { statusCode, extra });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sameHex = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

function readConfig(env = process.env) {
  const hosts = list(env.TOAD_HOSTS || '127.0.0.1');
  return {
    port: Number.parseInt(env.TOAD_PORT || '3458', 10),
    hosts,
    allowedHosts: env.TOAD_ALLOWED_HOSTS ? list(env.TOAD_ALLOWED_HOSTS) : [...hosts, 'localhost'],
    appDir: env.APP_DIR || path.resolve(__dirname, '../../../app'),
    authFile: env.TOAD_AUTH_FILE || '/root/n8n-server/.toad-auth.json',
    setupFile: env.TOAD_SETUP_FILE || '/root/n8n-server/.toad-setup',
    secureFile: env.TOAD_SECURE_FILE || '', // written by toad-tailscale.sh once https works
    pushFile: env.TOAD_PUSH_FILE || '/root/n8n-server/.toad-push.json',
    voicePort: Number.parseInt(env.VOICE_PORT || '3459', 10),
    workspaceDir: env.WORKSPACE_DIR || '/root/n8n-server/workspace',
    batteryFile: env.BATTERY_FILE || '/root/n8n-server/.battery.json',
    bridgeUrl: env.BRIDGE_URL || 'http://127.0.0.1:3456',
    agentUrl: env.AGENT_URL || 'http://127.0.0.1:3457',
    n8nUrl: env.N8N_URL || 'http://127.0.0.1:5678',
    secret: env.BRIDGE_SHARED_SECRET || '',
  };
}

// Loopback or Tailscale (100.64.0.0/10) only.
function isPrivatePeer(address) {
  const ip = String(address || '').replace(/^::ffff:/i, '');
  if (ip === '::1' || /^127\.\d+\.\d+\.\d+$/.test(ip)) return true;
  const m = ip.match(/^100\.(\d+)\.\d+\.\d+$/);
  return Boolean(m && m[1] >= 64 && m[1] <= 127);
}

function hostName(header) {
  const m = String(header || '').match(/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d+)?$/i);
  return m ? m[1].replace(/^\[|\]$/g, '').toLowerCase() : '';
}

/* ── Login ── */
function createAuth({ authFile, setupFile, now, scryptOptions }) {
  // A damaged file stops the server; treating it as "no passcode yet" would reopen setup.
  const data = { sessions: {}, tries: 0, locked_until: 0, ...(fs.existsSync(authFile) ? JSON.parse(fs.readFileSync(authFile, 'utf8')) : {}) };
  const writePrivate = (file, text) => {
    const tmp = `${file}.tmp`;
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const save = () => writePrivate(authFile, JSON.stringify(data));

  let setupCode = '';
  if (data.hash) fs.rmSync(setupFile, { force: true });
  else {
    setupCode = fs.existsSync(setupFile) ? fs.readFileSync(setupFile, 'utf8').trim() : '';
    if (setupCode.length < 10) {
      const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      setupCode = Array.from({ length: 10 }, () => letters[crypto.randomInt(letters.length)]).join('');
    }
    writePrivate(setupFile, `${setupCode}\n`);
  }

  // Counted before checking, so many guesses at once can't slip past the limit.
  const countTry = () => {
    const t = now();
    if (data.locked_until > t) {
      const wait = Math.ceil((data.locked_until - t) / 1000);
      throw fail(429, 'Too many wrong tries. Wait a few minutes and try again.', { retry_after: wait });
    }
    data.tries += 1;
    if (data.tries >= MAX_TRIES) {
      data.locked_until = t + LOCK_MS;
      data.tries = 0;
    }
    save();
  };
  const clearTries = () => Object.assign(data, { tries: 0, locked_until: 0 });
  const hash = async (passcode, salt) => (await scrypt(passcode, salt, 32, scryptOptions)).toString('hex');
  const checkPasscode = (p) => {
    if (typeof p !== 'string' || p.length < 6 || p.length > 200) throw fail(400, 'Choose a passcode with at least 6 characters.');
  };
  const startSession = () => {
    const token = crypto.randomBytes(32).toString('base64url');
    const t = now();
    data.sessions[sha256(token)] = { created: t, last: t };
    const live = Object.entries(data.sessions).filter(([, s]) => s.last > t - SESSION_MS);
    data.sessions = Object.fromEntries(live.sort((a, b) => b[1].last - a[1].last).slice(0, 20));
    save();
    return token;
  };

  return {
    needsSetup: () => !data.hash,
    async setup(code, passcode) {
      if (data.hash) throw fail(409, 'A passcode is already set. Sign in with it.');
      checkPasscode(passcode);
      countTry();
      const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!sameHex(sha256(clean), sha256(setupCode))) throw fail(401, 'That setup code is wrong.');
      const salt = crypto.randomBytes(16).toString('hex');
      const hashed = await hash(passcode, salt);
      if (data.hash) throw fail(409, 'A passcode is already set. Sign in with it.');
      Object.assign(data, { salt, hash: hashed, sessions: {} });
      clearTries();
      const token = startSession();
      fs.rmSync(setupFile, { force: true });
      setupCode = '';
      return token;
    },
    async login(passcode) {
      if (!data.hash) throw fail(409, 'Choose a passcode first.');
      countTry();
      if (!sameHex(await hash(String(passcode ?? '').slice(0, 200), data.salt), data.hash)) throw fail(401, 'Wrong passcode.');
      clearTries();
      return startSession();
    },
    // Returns the session's key, and whether the cookie should be sent again to extend it.
    check(token) {
      if (!/^[\w-]{43}$/.test(token || '')) return null;
      const key = sha256(token);
      const session = Object.hasOwn(data.sessions, key) ? data.sessions[key] : null;
      const t = now();
      if (!session || session.last <= t - SESSION_MS) return null;
      const renew = t - session.last > DAY;
      if (renew) {
        session.last = t;
        save();
      }
      return { key, renew };
    },
    alive: (key) => Object.hasOwn(data.sessions, key) && data.sessions[key].last > now() - SESSION_MS,
    logout(key) {
      delete data.sessions[key];
      save();
    },
  };
}

/* ── Server ── */
function createToad(config, { now = Date.now, log = console, retryMs = 15000, newsMs = NEWS_MS, sendPush = fetch, scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } } = {}) {
  if (!config.secret) throw new Error('BRIDGE_SHARED_SECRET is required');
  const allowedHosts = new Set(config.allowedHosts.map((h) => h.toLowerCase()));
  const auth = createAuth({ ...config, now, scryptOptions });
  const uploads = new Map(); // id -> { session, at, file }
  const push = createPush({ file: config.pushFile, now, log, send: sendPush });
  let readyAt = 0;
  function secureUrl() {
    try {
      const url = fs.readFileSync(config.secureFile, 'utf8').trim();
      return /^https:\/\/[a-z0-9.-]+$/.test(url) ? url : '';
    } catch {
      return '';
    }
  }
  const lastSeen = new Map(); // session -> when its app last asked for news
  const seenWithin = (session, ms) => now() - (lastSeen.get(session) ?? -Infinity) < ms;

  // `messages` turns an upstream status into a sentence of ours; its own error text stays in here.
  async function call(url, { method = 'GET', body, timeout = 10000, messages = {}, partial = false } = {}) {
    let res;
    let data;
    try {
      res = await fetch(url, {
        method,
        headers: { 'X-Bridge-Secret': config.secret, 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
      data = await res.json().catch(() => ({}));
    } catch {
      throw fail(502, "Toad's assistant isn't answering right now. Try again in a moment.");
    }
    if (messages[res.status]) throw fail(res.status, messages[res.status]);
    if (!res.ok || (data?.ok === false && !partial)) throw fail(502, "That didn't work. Try again in a moment.");
    return data ?? {};
  }
  const bridge = (route, options) => call(config.bridgeUrl + route, options);
  const agent = (route, options) => call(config.agentUrl + route, options);
  const n8n = (route, options) => call(config.n8nUrl + route, options);

  const notifier = createNotifier({
    push,
    now,
    log,
    report: (state) => bridge('/watch/report', { method: 'POST', body: { push: state }, timeout: 4000 }),
    active: (session) => seenWithin(session, ACTIVE_MS) || !auth.alive(session),
    awake: () => [...lastSeen.keys()].some((s) => seenWithin(s, AWAKE_MS)),
    async load() {
      const [b, a] = await Promise.all([bridge('/app/state', { timeout: 4000 }).catch(() => null), agent('/tasks?full=1', { timeout: 4000 }).catch(() => null)]);
      refreshTodos(TODOS_AWAY_MS);
      return { bridge: b, agent: a, todos: todos.loaded ? todos.items : null };
    },
  });

  /* State */
  const known = { bridge: null, agent: null, suggestions: [], files: [] };
  const todos = { at: 0, busy: false, loaded: false, items: [], ticked: new Map(), error: '' };
  function refreshTodos(every = TODOS_MS) {
    if (todos.busy || now() - todos.at < every) return;
    todos.busy = true;
    const rev = known.bridge?.tasks_rev;
    bridge('/tasks?age=30', { timeout: 50000 })
      .then(({ tasks: data }) => {
        if (!Array.isArray(data)) throw new Error('no list');
        todos.rev = rev;
        todos.items = data.slice(0, 200).map((t) => ({ id: String(t.id || ''), title: String(t.title || ''), due: String(t.due || ''), notes: String(t.notes || ''), list: String(t.list || ''), ...(t.list_name ? { list_name: String(t.list_name) } : {}) }));
        todos.error = '';
        todos.loaded = true;
      })
      .catch(() => { todos.error = "Couldn't load your Google Tasks."; })
      .finally(() => Object.assign(todos, { busy: false, at: now() }));
  }
  async function listFiles() {
    const made = new Map((known.files || []).map((f) => [f.path, f]));
    const lists = await Promise.all(FILE_DIRS.map(async (dir) => {
      const entries = await fs.promises.readdir(path.join(config.workspaceDir, dir), { withFileTypes: true }).catch(() => []);
      return Promise.all(entries.filter((e) => e.isFile() && !e.name.startsWith('.')).map(async (e) => {
        const s = await fs.promises.stat(path.join(config.workspaceDir, dir, e.name)).catch(() => null);
        const m = made.get(`${dir}/${e.name}`);
        return s && { dir, name: e.name, size: s.size, at: s.mtime.toISOString(), ...(m ? { editable: m.editable, pinned: m.pinned, versions: m.versions, sources: m.sources } : {}) };
      }));
    }));
    const all = lists.flat().filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
    return all.filter((f, i) => i < 60 || f.pinned);
  }
  async function readBattery() {
    try {
      const b = JSON.parse(await fs.promises.readFile(config.batteryFile, 'utf8'));
      const battery = Number(b.percentage ?? b.level);
      return { battery: Number.isFinite(battery) ? battery : null, charging: Boolean(b.plugged && b.plugged !== 'UNPLUGGED') };
    } catch {
      return { battery: null, charging: false };
    }
  }
  async function getState() {
    refreshTodos();
    const [b, a, s, f, device] = await Promise.all([
      bridge('/app/state', { timeout: 4000 }).catch(() => null),
      agent('/tasks?full=1', { timeout: 4000 }).catch(() => null),
      agent('/suggestions', { timeout: 4000 }).catch(() => null),
      agent('/files', { timeout: 4000 }).catch(() => null),
      readBattery(),
    ]);
    // When a part is down, keep showing its last answer; `health` tells the app it's stale.
    if (b) known.bridge = b;
    // Something was ticked, added or changed elsewhere: read the list now instead of within a minute.
    if (b && todos.loaded && b.tasks_rev !== todos.rev) refreshTodos(3000);
    if (a) known.agent = a;
    if (s) known.suggestions = s.suggestions;
    if (f) known.files = f.files;
    const files = await listFiles();
    const from = known.bridge || {};
    return {
      ok: true,
      busy: Boolean(b && b.busy),
      busy_main: Boolean(b && b.busy_main),
      messages: from.messages || [],
      channels: (from.channels || []).map((c) => ({ ...c, busy: Boolean(b && c.busy) })),
      channel_ideas: from.channel_ideas || [],
      tasks: known.agent?.tasks || [],
      suggestions: known.suggestions || [],
      approvals: from.approvals || [],
      permissions: from.permissions || [],
      uni: from.uni || [],
      exams: from.exams || null,
      budget_waiting: from.budget_waiting || 0,
      budget_rev: from.budget_rev || 0,
      memory: from.memory || { profile: {}, rules: [], reminders: [], skills: [], settings: {}, model: null, models: [] },
      files,
      todos: todos.items,
      ...(todos.error ? { todos_error: todos.error } : {}),
      device,
      health: { bridge: Boolean(b), agent: Boolean(a), discord: Boolean(b && b.discord) },
    };
  }

  /* Files */
  async function openWorkspaceFile(dir, name) {
    const missing = fail(404, "That file isn't there any more.");
    if (!FILE_DIRS.includes(dir) || !name || name.startsWith('.') || /[\\/\0]/.test(name) || path.basename(name) !== name) throw missing;
    try {
      const root = await fs.promises.realpath(path.join(config.workspaceDir, dir));
      const home = await fs.promises.realpath(config.workspaceDir);
      const real = await fs.promises.realpath(path.join(root, name));
      if (path.dirname(root) !== home || path.dirname(real) !== root) throw missing;
      const handle = await fs.promises.open(real, 'r');
      const stat = await handle.stat();
      if (stat.isFile()) return { handle, size: stat.size };
      await handle.close();
    } catch {
      // Same answer for every reason, so nothing outside the folder can be probed.
    }
    throw missing;
  }
  async function sendFile(res, query) {
    const name = query.get('name') || '';
    const { handle, size } = await openWorkspaceFile(query.get('dir') || '', name);
    if (query.get('download') === '1') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt().toString(16)}`)}`,
      });
      if (!size) {
        await handle.close();
        return res.end();
      }
      return pipeline(handle.createReadStream({ end: size - 1 }), res, () => {});
    }
    try {
      const buffer = Buffer.alloc(Math.min(size, TEXT_CAP));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const part = buffer.subarray(0, bytesRead);
      if (part.includes(0)) throw fail(415, "This file can't be shown here. Download it instead.");
      const text = new TextDecoder('utf-8').decode(part, { stream: size > TEXT_CAP });
      return sendJson(res, 200, { ok: true, name, text, truncated: size > TEXT_CAP });
    } finally {
      await handle.close();
    }
  }

  // A web page opens in a locked frame: no scripts, nothing loaded from outside, no access to Toad's login.
  async function sendPage(res, query) {
    const name = query.get('name') || '';
    if (!/\.html?$/i.test(name)) throw fail(404, 'Not found.');
    const { handle, size } = await openWorkspaceFile(query.get('dir') || '', name);
    try {
      const buffer = Buffer.alloc(Math.min(size, 2 * 1024 * 1024));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        'X-Frame-Options': 'SAMEORIGIN',
        'X-DNS-Prefetch-Control': 'off',
        'Cache-Control': 'no-store',
      });
      res.end(buffer.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  }

  /* Requests */
  function sendJson(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
    res.end(JSON.stringify(body));
  }
  function sendTagged(req, res, body, type) {
    const etag = `"${sha256(body).slice(0, 32)}"`;
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    res.writeHead(200, { 'Content-Type': type });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  async function readBody(req, limit = 64 * 1024) {
    const tooBig = fail(413, "That's too big to send.");
    if (Number(req.headers['content-length']) > limit) throw tooBig;
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw tooBig;
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch {
      // Answered below.
    }
    throw fail(400, "Toad couldn't read that request.");
  }
  // Tailscale adds https in front, on this phone, and says so. Nobody else is believed.
  const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https' && /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress || '');
  const sameOrigin = (req) => String(req.headers.origin || '').toLowerCase() === `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`.toLowerCase();
  function checkWrite(req) {
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'Requests must be JSON.');
    if (req.headers.origin !== undefined && !sameOrigin(req)) throw fail(403, 'That request came from another site.');
  }
  const setCookie = (req, res, token) =>
    res.setHeader('Set-Cookie', `toad=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? SESSION_MS / 1000 : 0}${isHttps(req) ? '; Secure' : ''}`);
  const readCookie = (req) => (req.headers.cookie || '').match(/(?:^|;\s*)toad=([\w-]*)/)?.[1] || '';
  const text = (value, max, empty) => {
    const s = typeof value === 'string' ? value.trim() : '';
    if (!s) throw fail(400, empty);
    if (s.length > max) throw fail(400, `Keep it under ${max} characters.`);
    return s;
  };
  const line = (value, max, empty) => text(typeof value === 'string' ? value.replace(/[\s\p{Cc}]+/gu, ' ') : value, max, empty);
  // Which chat something belongs to: '' is the main one, '3' is channel 3.
  function chatKey(value) {
    if (value === undefined || value === null || value === '') return '';
    if (!/^[1-9]\d{0,11}$/.test(value)) throw fail(400, 'Choose a channel.');
    return String(value);
  }
  function cleanChannel(body, isNew) {
    const out = {};
    if (isNew || body.name !== undefined) out.name = line(body.name, 40, 'Give the channel a name.');
    if (isNew || body.about !== undefined) out.about = typeof body.about === 'string' && body.about.trim() ? text(body.about, 300, '') : '';
    if (!isNew && typeof body.archived === 'boolean') out.archived = body.archived;
    if (!Object.keys(out).length) throw fail(400, 'There was nothing to save.');
    return out;
  }
  const refusedChannel = (opens) => (opens && known.bridge?.channels?.length >= MAX_CHANNELS
    ? `You have ${MAX_CHANNELS} channels. Archive one first.`
    : 'There is already a channel with that name. It may be archived.');
  // `when` is Pakistan time, which has no daylight saving. The bridge reads it the same way.
  function cleanReminder(body) {
    const title = line(body.title, 140, 'Say what the reminder is for.');
    const [, date, time] = String(body.when ?? '').match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/) || [];
    const local = date ? Date.parse(`${date}T${time}:00Z`) : NaN;
    // Comparing it with itself catches 30 February, which would otherwise quietly become 2 March.
    if (!Number.isFinite(local) || new Date(local).toISOString().slice(0, 16) !== `${date}T${time}`) throw fail(400, 'Choose a real date and time.');
    if (local - 5 * 3600 * 1000 <= now()) throw fail(400, 'That time has already passed. Choose a later one.');
    const recurrence = body.recurrence ?? 'once';
    if (!['once', 'daily', 'weekdays', 'weekly', 'monthly'].includes(recurrence)) throw fail(400, 'Choose how often it repeats.');
    const skill = body.skill_name ?? '';
    if (skill !== '' && !(typeof skill === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(skill))) throw fail(400, 'Choose a skill from the list.');
    return { title, when: `${date} ${time}`, recurrence, skill_name: skill };
  }
  function takeUploads(ids, session) {
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.length > 3) throw fail(400, 'You can attach up to 3 files.');
    return [...new Set(ids)].map((id) => {
      const u = uploads.get(id);
      if (!u || u.session !== session || now() - u.at > UPLOAD_KEEP_MS) throw fail(400, 'An attached file has expired. Attach it again.');
      return u.file;
    });
  }
  function cleanMemory(body) {
    const out = {};
    if (Array.isArray(body.add_rules)) {
      out.add_rules = body.add_rules.slice(0, 20).map((r) => ({ kind: r?.kind === 'fact' ? 'fact' : 'rule', content: text(r?.content, 800, 'Write something to save.') }));
    }
    if (Array.isArray(body.delete_rule_ids)) out.delete_rule_ids = body.delete_rule_ids.filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 100);
    const { model_profile: model, quiet_hours: quiet, paused, save_memory: saveMemory } = body.set_settings || {};
    const settings = {};
    if (typeof model === 'string' && /^[a-z-]{1,40}$/.test(model)) settings.model_profile = model;
    if (typeof quiet === 'string' && /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(quiet)) settings.quiet_hours = quiet;
    if (typeof paused === 'boolean') settings.paused = paused;
    if (typeof saveMemory === 'boolean') settings.save_memory = saveMemory;
    if (Object.keys(settings).length) out.set_settings = settings;
    if (!Object.keys(out).length) throw fail(400, 'There was nothing to save.');
    return out;
  }

  async function api(req, res, pathname, query) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'That request came from another site.');
    const read = req.method === 'GET';
    if (!read && req.method !== 'POST') throw fail(405, 'Not allowed.');
    if (!read) checkWrite(req);
    const session = auth.check(readCookie(req));

    if (read && pathname === '/api/session') return sendJson(res, 200, { ok: true, setup: auth.needsSetup(), signed_in: Boolean(session), secure_url: secureUrl() });
    if (!read && (pathname === '/api/setup' || pathname === '/api/login')) {
      const body = await readBody(req, 4096);
      const token = pathname === '/api/setup' ? await auth.setup(body.code, body.passcode) : await auth.login(body.passcode);
      setCookie(req, res, token);
      return sendJson(res, 200, { ok: true });
    }
    if (!session) throw fail(401, 'Sign in to continue.');
    if (session.renew) setCookie(req, res, readCookie(req));

    if (read && pathname === '/api/state') lastSeen.set(session.key, now());
    if (read && pathname === '/api/push') return sendJson(res, 200, { ok: true, key: push.publicKey, on: push.has(session.key) });
    if (read && pathname === '/api/state') return sendTagged(req, res, JSON.stringify(await getState()), 'application/json; charset=utf-8');
    if (read && pathname === '/api/search') {
      const { results } = await bridge(`/app/search?q=${encodeURIComponent(String(query.get('q') || '').slice(0, 100))}`, { timeout: 8000 });
      return sendJson(res, 200, { ok: true, results });
    }
    // A file made here is shown from its content, so Word, Excel and slides can be read in the app too.
    if (read && pathname === '/api/preview') {
      const { kind, markdown } = await agent(`/files/preview?path=${encodeURIComponent(`${query.get('dir')}/${query.get('name')}`)}`, { timeout: 8000, messages: { 404: "This file can't be shown here. Download it instead." } });
      return sendJson(res, 200, { ok: true, kind, text: markdown, md: true });
    }
    if (read && pathname === '/api/budget') {
      const month = String(query.get('month') || '').slice(0, 20);
      const { options, today, pending, budget } = await bridge(`/app/budget?month=${encodeURIComponent(month)}`, { timeout: 20000, messages: { 400: 'Choose a month.' } });
      return sendJson(res, 200, { ok: true, options, today, pending, budget });
    }
    // The phone's own numbers. What uses its memory is read here; the rest comes from the monitor workflow.
    if (read && pathname === '/api/status') {
      const [monitor, memory] = await Promise.all([n8n('/webhook/homelab-status', { timeout: 25000, partial: true }).catch(() => null), memoryUse()]);
      const issues = Array.isArray(monitor?.issues) ? monitor.issues.map((i) => ({ severity: String(i.severity || ''), message: String(i.message || '') })) : [];
      return sendJson(res, 200, { ok: true, metrics: monitor?.metrics || null, issues, memory, checked_at: monitor?.checked_at || '' });
    }
    if (read && pathname === '/api/page') return sendPage(res, query);
    if (read && pathname === '/api/file') return sendFile(res, query);
    if (read) throw fail(404, 'Not found.');

    // A voice message becomes text on this phone. The recording isn't kept.
    if (pathname === '/api/transcribe') {
      const body = await readBody(req, Math.ceil(NOTE_BYTES / 3) * 4 + 1024);
      const audio = typeof body.audio === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(body.audio) ? Buffer.from(body.audio, 'base64') : null;
      if (!audio || audio.length < 2 || audio.length % 2) throw fail(400, "Toad couldn't read that recording.");
      if (audio.length > NOTE_BYTES) throw fail(413, 'Voice messages can be up to five minutes.');
      const r = await fetch(`http://127.0.0.1:${config.voicePort}/transcribe`, {
        method: 'POST', headers: { 'X-Bridge-Secret': config.secret, 'Content-Type': 'application/octet-stream' }, body: audio, signal: AbortSignal.timeout(110000),
      }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r || typeof r.text !== 'string') throw fail(502, "Toad couldn't listen to that. Try again.");
      return sendJson(res, 200, { ok: true, text: r.text.slice(0, 8000) });
    }

    if (pathname === '/api/upload') {
      const body = await readBody(req, Math.ceil(UPLOAD_BYTES / 3) * 4 + 4096);
      const filename = text(body.filename, 200, 'That file has no name.');
      const content = typeof body.content_base64 === 'string' ? body.content_base64 : '';
      if (!content || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) throw fail(400, "Toad couldn't read that file.");
      if (Buffer.byteLength(content, 'base64') > UPLOAD_BYTES) throw fail(413, 'Files can be up to 15 MB.');
      const file = await bridge('/workspace/extract', { method: 'POST', body: { filename, content_base64: content, subdir: 'uploads' }, timeout: 90000, partial: true });
      // A file whose text can't be read (a photo, say) is still saved, so it can still be attached.
      if (!file.path) throw fail(502, "Toad couldn't save that file. Try again.");
      for (const [id, u] of uploads) if (now() - u.at > UPLOAD_KEEP_MS || uploads.size >= 50) uploads.delete(id);
      const id = crypto.randomUUID();
      uploads.set(id, { session: session.key, at: now(), file });
      return sendJson(res, 200, { ok: true, id, name: filename });
    }

    // The app tells us when it goes out of sight, so a notification isn't held back for the next few seconds.
    // The body isn't read: iOS often cuts the request off as the app closes, and it says nothing anyway.
    if (pathname === '/api/away') {
      if (seenWithin(session.key, ACTIVE_MS)) lastSeen.set(session.key, now() - ACTIVE_MS);
      return sendJson(res, 200, { ok: true });
    }
    const body = await readBody(req);
    if (pathname === '/api/logout') {
      auth.logout(session.key);
      push.unsubscribe(session.key);
      setCookie(req, res, '');
      return sendJson(res, 200, { ok: true });
    }
    // A call or voice message is about to start, so the voice service may load what it needs. It's only a head start: failing is fine.
    if (pathname === '/api/ready') {
      if (now() - readyAt > 60000) {
        readyAt = now();
        fetch(`http://127.0.0.1:${config.voicePort}/warm${body.for === 'note' ? '?for=note' : ''}`, { method: 'POST', headers: { 'X-Bridge-Secret': config.secret }, signal: AbortSignal.timeout(3000) }).then((r) => r.arrayBuffer()).catch(() => {});
      }
      return sendJson(res, 200, { ok: true });
    }
    // What the iPhone says about its screen, for finding layout bugs that only happen there. Numbers only.
    if (pathname === '/api/screen') {
      const steps = (Array.isArray(body.log) ? body.log : []).slice(0, 8).filter((x) => x && typeof x === 'object').map((x) => [
        /^[a-z]{1,8}$/.test(x.at) ? x.at : '?',
        ...Object.entries(x).filter(([k, v]) => /^[a-z]{2,4}$/.test(k) && Number.isFinite(v)).slice(0, 20).map(([k, v]) => `${k}=${Math.round(v * 10) / 10}`),
      ].join(' '));
      if (steps.length) log.log(`[toad-app] screen ${new Date(now()).toISOString()}\n  ${steps.join('\n  ')}`);
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/push') {
      if (body.on === false) push.unsubscribe(session.key);
      else if (!push.subscribe(session.key, body.subscription || {})) throw fail(400, "This browser's notifications aren't supported.");
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/push/test') {
      const sent = await push.notify({ title: 'Toad', body: 'Notifications are working.', tag: 'test', open: 'chat' }, (s) => s.session === session.key);
      if (!sent) throw fail(502, "The notification didn't go out. Turn notifications off and on again.");
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/chat') {
      const ch = chatKey(body.ch);
      const attachments = takeUploads(body.files, session.key);
      const message = attachments.length && !String(body.text || '').trim() ? '' : text(body.text, 8000, 'Write a message first.');
      const { id } = await bridge('/app/chat', { method: 'POST', body: { text: message, attachments, ...(ch ? { ch } : {}) }, timeout: 20000, messages: ch ? { 404: "That channel isn't there any more." } : {} });
      for (const fileId of body.files || []) uploads.delete(fileId);
      return sendJson(res, 200, { ok: true, id });
    }
    if (pathname === '/api/channels') {
      const { id } = await bridge('/app/channels', { method: 'POST', body: cleanChannel(body, true), messages: { 400: 'Give the channel a name of up to 40 characters.', 409: refusedChannel(true) } });
      return sendJson(res, 200, { ok: true, id: String(id) });
    }
    if (pathname === '/api/channels/dismiss') {
      await bridge('/app/channels/dismiss', { method: 'POST', body: { name: line(body.name, 200, 'Choose an idea.') }, messages: { 404: "That idea isn't there any more." } });
      return sendJson(res, 200, { ok: true });
    }
    const channel = pathname.match(/^\/api\/channels\/(\d{1,12})$/);
    if (channel) {
      await bridge(`/app/channels/${channel[1]}`, { method: 'POST', body: cleanChannel(body, false), messages: { 400: 'Give the channel a name of up to 40 characters.', 404: "That channel isn't there any more.", 409: refusedChannel(body.archived === false) } });
      return sendJson(res, 200, { ok: true });
    }
    // What Toad may do without asking. The bridge decides which kinds can be allowed at all.
    if (pathname === '/api/permissions') {
      if (typeof body.action_type !== 'string' || !/^[a-z_]{1,40}$/.test(body.action_type)) throw fail(400, 'Choose what to allow.');
      if (typeof body.on !== 'boolean') throw fail(400, 'Choose on or off.');
      await bridge('/app/permissions', { method: 'POST', body: { action_type: body.action_type, on: body.on }, messages: { 400: 'Toad always asks before doing that.' } });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/tasks') {
      const ch = chatKey(body.ch);
      const goal = text(body.goal, 2000, 'Say what Toad should do.');
      // `request` is what the task's later steps are checked against. `outside`: these aren't the user's own words, so nothing is done without asking.
      const { id, ahead } = await agent('/tasks', { method: 'POST', body: { goal, request: goal, outside: body.outside === true, channel_id: ch && `toad:${ch}` } });
      return sendJson(res, 200, { ok: true, id, ahead });
    }
    const task = pathname.match(/^\/api\/tasks\/(\d{1,12})\/(stop|resume|answer|steer)$/);
    if (task) {
      const [, id, action] = task;
      await agent(`/tasks/${id}/${action}`, {
        method: 'POST',
        body: ['answer', 'steer'].includes(action) ? { text: text(body.text, 4000, 'Write something first.') } : {},
        messages: { 404: "That task isn't there any more.", 409: action === 'steer' ? 'Too many tasks are open. Stop one first.' : action === 'answer' ? "That task isn't waiting for an answer." : `That task can't be ${action === 'stop' ? 'stopped' : 'resumed'} now.` },
      });
      return sendJson(res, 200, { ok: true });
    }
    const filed = pathname.match(/^\/api\/files\/(pin|undo)$/);
    if (filed) {
      const rel = `${text(body.dir, 20, 'Choose a file.')}/${text(body.name, 200, 'Choose a file.')}`;
      await agent(`/files/${filed[1]}`, { method: 'POST', body: { path: rel, ...(filed[1] === 'pin' ? { on: body.on === true } : {}) }, timeout: 70000, messages: { 404: "That file isn't there any more.", 409: 'There is nothing left to undo.' } });
      return sendJson(res, 200, { ok: true });
    }
    // Ticks a Google Task off, or puts it back.
    const todo = pathname.match(/^\/api\/todos\/([\w-]{1,200})\/(done|undo)$/);
    if (todo) {
      const [, id, action] = todo;
      const item = todos.items.find((t) => t.id === id) || todos.ticked.get(id);
      await bridge('/tasks/tick', { method: 'POST', body: { id, done: action === 'done', list: item?.list || '' }, timeout: 50000, messages: { 502: "Google Tasks didn't take that. Try again." } });
      // Shown right away, before Google's list is read again.
      if (item) todos.ticked.set(id, item);
      todos.items = [...todos.items.filter((t) => t.id !== id), ...(action === 'undo' && item ? [item] : [])];
      todos.at = 0;
      return sendJson(res, 200, { ok: true });
    }
    const approval = pathname.match(/^\/api\/approvals\/([\w-]{1,64})$/);
    if (approval) {
      if (!['yes', 'no'].includes(body.action)) throw fail(400, 'Choose yes or no.');
      const { status } = await bridge(`/app/approvals/${approval[1]}`, {
        method: 'POST',
        body: { action: body.action },
        timeout: 45000,
        messages: { 404: "That request isn't there any more.", 409: 'This was already decided.', 422: 'This holds a password, card or ID number, so Toad won’t send it.' },
      });
      return sendJson(res, 200, { ok: true, status });
    }
    // Money: the bridge checks every field again and writes through the same workflow as the Discord form.
    if (pathname === '/api/budget/entry') {
      const { pending_id: pendingId, key, entry } = body;
      if (pendingId !== undefined && !/^[\w-]{1,80}$/.test(pendingId)) throw fail(400, 'Choose an entry.');
      if (!entry || typeof entry !== 'object') throw fail(400, 'Fill in the entry first.');
      const { saved, error } = await bridge('/app/budget/entry', {
        method: 'POST',
        body: { ...(pendingId ? { pending_id: pendingId } : { key: String(key || '') }), entry },
        timeout: 40000,
        messages: { 400: 'Something is missing or wrong. Check the amount, the date and your choices.', 404: "That entry isn't there any more.", 409: 'That entry was already handled.', 502: "The budget sheet can't be reached, so nothing was saved. Try again in a moment." },
      });
      if (!saved && error) throw fail(502, "That wasn't confirmed. Check your sheet before you try again: it may already be there.");
      return sendJson(res, 200, { ok: true, saved: Boolean(saved) });
    }
    const skipped = pathname.match(/^\/api\/budget\/([\w-]{1,80})\/skip$/);
    if (skipped) {
      await bridge(`/app/budget/${skipped[1]}/skip`, { method: 'POST', body: {}, messages: { 404: "That entry isn't there any more.", 409: 'That entry was already handled.' } });
      return sendJson(res, 200, { ok: true });
    }
    const uni = pathname.match(/^\/api\/uni\/([\w-]{1,80})\/(done|dismiss|draft|kickstart|notes|subtasks)$/);
    if (uni) {
      const { done } = await bridge(`/app/uni/${uni[1]}/${uni[2]}`, {
        method: 'POST',
        body: uni[2] === 'draft' ? { subject: text(body.subject, 150, 'Write a subject.'), text: text(body.text, 5000, 'Write the message first.') } : {},
        timeout: 50000,
        messages: { 502: uni[2] === 'done' ? "Google Tasks couldn't be updated, so it isn't marked as done. Try again in a minute." : uni[2] === 'draft' ? "Gmail didn't save the draft. Try again in a minute." : "Toad's workflows aren't running right now. Try again in a minute.", 404: "That task isn't there any more.", 409: ['done', 'dismiss', 'draft'].includes(uni[2]) ? 'That task was already handled.' : 'Toad is already working on that, or the task is closed.' },
      });
      if (uni[2] === 'done' || uni[2] === 'dismiss') todos.at = 0; // it leaves the Google list as well
      return sendJson(res, 200, { ok: true, done: Boolean(done) });
    }
    const exams = pathname.match(/^\/api\/exams\/([\w-]{1,64})\/(add|plan)$/);
    if (exams) {
      await bridge(`/app/exams/${exams[1]}/${exams[2]}`, { method: 'POST', body: {}, timeout: 35000, messages: { 404: "That datesheet isn't there any more.", 409: exams[2] === 'add' ? 'Those exams were already added, or are waiting for your OK in the chat.' : 'Toad is already working on that.' } });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/memory') {
      await bridge('/assistant/memory', { method: 'POST', body: cleanMemory(body) });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/reminders') {
      const { id } = await bridge('/assistant/reminders', { method: 'POST', body: cleanReminder(body), messages: { 400: 'Choose a real date and time.' } });
      return sendJson(res, 200, { ok: true, id });
    }
    const reminder = pathname.match(/^\/api\/reminders\/(\d{1,12})\/cancel$/);
    if (reminder) {
      await bridge(`/app/reminders/${reminder[1]}/cancel`, { method: 'POST', body: {}, messages: { 404: "That reminder isn't there any more." } });
      return sendJson(res, 200, { ok: true });
    }
    const suggestion = pathname.match(/^\/api\/suggestions\/(\d{1,12})\/(start|later|dismiss|reopen)$/);
    if (suggestion) {
      const { task_id: id } = await agent(`/suggestions/${suggestion[1]}/${suggestion[2]}`, {
        method: 'POST',
        body: {},
        messages: { 404: "That suggestion isn't there any more.", 409: suggestion[2] === 'reopen' ? 'That suggestion is already back on your list.' : 'That was already decided, or too many tasks are open.' },
      });
      return sendJson(res, 200, { ok: true, ...(id ? { id } : {}) });
    }
    // Deletes chat, tasks, suggestions, memory and files. Safe to repeat if one part fails.
    if (pathname === '/api/erase') {
      if (body.confirm !== 'DELETE') throw fail(400, 'Type DELETE to confirm.');
      // Asked before anything is deleted, so a refusal never leaves half of it. An older bridge only has its state.
      const { busy } = await bridge('/app/busy', { timeout: 8000, messages: { 404: 'no such route' } }).catch((err) => {
        if (err.statusCode !== 404) throw err;
        return bridge('/app/state', { timeout: 8000 });
      });
      if (busy) throw fail(409, 'Toad is still answering. Try again in a moment.');
      const a = await agent('/erase', { method: 'POST', body: { confirm: 'DELETE' }, timeout: 90000 });
      const b = await bridge('/app/erase', { method: 'POST', body: { confirm: 'DELETE', reminders: body.reminders === true, backups: body.backups === true }, timeout: 30000, messages: { 409: 'Your tasks and files are deleted, but Toad is still answering. Try again in a moment for the rest.' } });
      push.forget();
      known.bridge = known.agent = null;
      known.suggestions = [];
      known.files = [];
      return sendJson(res, 200, { ok: true, deleted: { ...a.deleted, ...b.deleted } });
    }
    if (pathname === '/api/run' && body.what === 'checkin') {
      await agent('/checkin', { method: 'POST', body: {} });
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/run') {
      const hooks = { briefing: 'run-briefing', backup: 'run-backup' };
      if (!Object.hasOwn(hooks, body.what)) throw fail(400, "Toad can't run that.");
      await n8n(`/webhook/${hooks[body.what]}`, { method: 'POST', body: { source: 'toad_app' }, timeout: 20000 });
      return sendJson(res, 200, { ok: true });
    }
    throw fail(404, 'Not found.');
  }

  async function serveStatic(req, res, pathname) {
    if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Not allowed.');
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!Object.hasOwn(STATIC, name)) throw fail(404, 'Not found.');
    let body = await fs.promises.readFile(path.join(config.appDir, name)).catch(() => { throw fail(404, 'Not found.'); });
    if (name === 'index.html') body = body.toString('utf8').replace(/<html([^>]*)>/i, '<html$1 data-live="1">');
    res.setHeader('Cache-Control', 'no-cache');
    return sendTagged(req, res, body, STATIC[name]);
  }

  async function handler(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    let pathname = '';
    try {
      if (!isPrivatePeer(req.socket.remoteAddress)) return req.socket.destroy();
      if (!allowedHosts.has(hostName(req.headers.host))) throw fail(421, 'Wrong address.');
      const url = URL.parse(req.url, 'http://toad');
      if (!url) throw fail(400, 'Not found.');
      pathname = url.pathname;
      return await (pathname.startsWith('/api/') ? api(req, res, pathname, url.searchParams) : serveStatic(req, res, pathname));
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) log.warn(`[toad-app] ${req.method} ${pathname} ${status}${err.statusCode ? '' : ` ${err.name}`}`);
      if (res.headersSent) return res.destroy();
      const extra = err.extra || {};
      if (extra.retry_after) res.setHeader('Retry-After', extra.retry_after);
      if (!req.complete) res.setHeader('Connection', 'close');
      return sendJson(res, status, { ok: false, error: err.statusCode ? err.message : 'Something went wrong. Try again.', ...extra });
    }
  }

  // Voice calls: check who is asking exactly like the API does, then connect them to the voice service on this phone.
  const calls = new Set();
  function upgrade(req, socket, head) {
    socket.on('error', () => {});
    const refuse = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    if (!isPrivatePeer(req.socket.remoteAddress)) return socket.destroy();
    if (!allowedHosts.has(hostName(req.headers.host))) return refuse('421 Misdirected Request');
    if (req.url !== '/api/call') return refuse('404 Not Found');
    if (!sameOrigin(req)) return refuse('403 Forbidden');
    const session = auth.check(readCookie(req));
    if (!session) return refuse('401 Unauthorized');
    lastSeen.set(session.key, now());
    const voice = net.connect(config.voicePort, '127.0.0.1');
    voice.setNoDelay(true);
    socket.setNoDelay(true);
    let joined = false;
    voice.on('error', () => (joined ? socket.destroy() : refuse('502 Bad Gateway')));
    voice.on('connect', () => {
      joined = true;
      const keep = ['connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version'];
      const lines = keep.map((h) => `${h}: ${String(req.headers[h] || '')}`);
      voice.write(`GET /call HTTP/1.1\r\nHost: 127.0.0.1\r\nX-Bridge-Secret: ${config.secret}\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) voice.write(head);
      pipeline(socket, voice, () => {});
      pipeline(voice, socket, () => {});
    });
    calls.add(socket);
    socket.on('close', () => {
      calls.delete(socket);
      voice.destroy();
    });
    return undefined;
  }

  const servers = new Map();
  const timers = new Set();
  let stopped = false;
  // Each address gets its own listener. A missing one (VPN off) is retried, never replaced by a wider one.
  function listen(host) {
    if (stopped) return;
    const server = http.createServer(handler);
    server.on('upgrade', upgrade);
    server.on('error', (err) => {
      servers.delete(host);
      log.warn(`[toad-app] Can't listen on ${host} (${err.code}), trying again shortly`);
      if (stopped) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        listen(host);
      }, retryMs);
      timers.add(timer);
    });
    server.listen(config.port, host, () => {
      servers.set(host, server);
      log.log(`[toad-app] Listening on http://${host}:${server.address().port}`);
    });
  }

  return {
    handler,
    servers,
    checkNews: notifier.check,
    start() {
      for (const host of config.hosts) {
        if (['0.0.0.0', '::', '*'].includes(host)) throw new Error('TOAD_HOSTS must name exact addresses');
      }
      config.hosts.forEach(listen);
      const news = setInterval(notifier.check, newsMs);
      news.unref();
      timers.add(news);
    },
    async stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      for (const s of calls) s.destroy();
      await Promise.all([...servers.values()].map((s) => new Promise((done) => {
        s.close(done);
        s.closeAllConnections();
      })));
    },
  };
}

module.exports = { createToad, readConfig, isPrivatePeer, hostName };

if (require.main === module) {
  const toad = createToad(readConfig());
  toad.start();
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => toad.stop().then(() => process.exit(0)));
}
