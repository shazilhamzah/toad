'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { createToad, readConfig, isPrivatePeer, hostName } = require('./index.js');
const { createPush, encrypt, findNews, inQuietHours, validSubscription } = require('./push.js');

const SECRET = 'bridge-secret-for-tests';
const PASS = 'test-passcode';
const quiet = { log() {}, warn() {} };
const until = async (fn) => {
  for (let i = 0; i < 200; i += 1) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail('timed out');
};

// One fake server plays the bridge, the agent and n8n.
async function upstream(routes) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const key = `${req.method} ${req.url}`;
    calls.push({ key, secret: req.headers['x-bridge-secret'], body: raw && JSON.parse(raw) });
    const route = routes[key];
    const [status, body] = (typeof route === 'function' ? route() : route) ?? [404, { ok: false, error: `internal detail ${key}` }];
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { calls, server, url: `http://127.0.0.1:${server.address().port}`, find: (key) => calls.filter((c) => c.key === key) };
}

const STATE = {
  ok: true, busy: true, discord: true,
  messages: [{ id: 1, role: 'user', kind: 'chat', title: '', text: 'hi', files: [], via: 'app', at: '2026-12-23T08:00:00Z' }],
  approvals: [{ id: 'apr-1', status: 'pending' }],
  memory: { profile: {}, rules: [], reminders: [], skills: [], settings: {}, model: { id: 'deep', label: 'Deep' }, models: [] },
};

async function setup(t, { signedIn = true, routes = {}, clock = { t: Date.now() }, options = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toad-'));
  const app = path.join(dir, 'app');
  const ws = path.join(dir, 'ws');
  fs.mkdirSync(app);
  for (const d of ['research', 'uploads', 'secret']) fs.mkdirSync(path.join(ws, d), { recursive: true });
  fs.writeFileSync(path.join(app, 'index.html'), '<!DOCTYPE html>\n<html lang="en"><body>Toad</body></html>');
  fs.writeFileSync(path.join(app, 'app.js'), '/* app */');
  fs.writeFileSync(path.join(app, 'sw.js'), '/* sw */');
  fs.writeFileSync(path.join(app, 'manifest.webmanifest'), '{}');
  fs.writeFileSync(path.join(app, 'private.txt'), 'no');
  fs.writeFileSync(path.join(ws, 'research', 'note.md'), '# Note');
  fs.writeFileSync(path.join(ws, 'secret', 'x.md'), 'no');
  fs.writeFileSync(path.join(dir, 'outside.md'), 'outside');
  fs.writeFileSync(path.join(dir, 'battery.json'), '{"percentage":45,"plugged":"UNPLUGGED"}');
  const up = await upstream({
    'GET /app/state': [200, STATE],
    'GET /tasks?full=1': [200, { tasks: [{ id: 4, goal: 'g', status: 'done' }] }],
    'GET /tasks?age=30': [200, { ok: true, tasks: [{ title: 'Print', due: '2026-12-24', notes: '' }] }],
    ...routes,
  });
  const config = {
    port: 0, hosts: ['127.0.0.1'], allowedHosts: ['127.0.0.1', 'localhost'], appDir: app, workspaceDir: ws,
    authFile: path.join(dir, 'auth.json'), setupFile: path.join(dir, 'setup'), batteryFile: path.join(dir, 'battery.json'),
    bridgeUrl: up.url, agentUrl: up.url, n8nUrl: up.url, secret: SECRET, pushFile: path.join(dir, 'push.json'), voicePort: 1,
  };
  const start = () => createToad(config, { log: quiet, now: () => clock.t, scryptOptions: { N: 1024 }, newsMs: 1e8, ...options });
  let toad = start();
  const boot = async () => {
    toad.start();
    await until(() => toad.servers.size === 1);
  };
  await boot();
  let cookie = '';
  // Raw http, because fetch won't send a custom Host header.
  const request = (method, url, { body, headers = {}, raw } = {}) => new Promise((resolve, reject) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port: toad.servers.get('127.0.0.1').address().port, path: url, method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers },
    }, async (res) => {
      const chunks = [];
      try { for await (const c of res) chunks.push(c); } catch { /* closed early */ }
      const text = Buffer.concat(chunks).toString();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      resolve({ status: res.statusCode, headers: res.headers, text, json });
    });
    req.on('error', reject);
    req.end(data);
  });
  const post = (url, body = {}, headers) => request('POST', url, { body, headers });
  const code = () => fs.readFileSync(config.setupFile, 'utf8').trim();
  const keepCookie = (res) => {
    cookie = res.headers['set-cookie'][0].split(';')[0];
    return res;
  };
  const self = {
    dir, ws, config, up, clock, request, post, code, keepCookie,
    get: (url, headers) => request('GET', url, { headers }),
    cookie: (v) => (v === undefined ? cookie : (cookie = v)),
    port: () => toad.servers.get('127.0.0.1').address().port,
    toad: () => toad,
    restart: async () => { await toad.stop(); toad = start(); await boot(); },
  };
  t.after(async () => {
    await toad.stop();
    up.server.closeAllConnections();
    up.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  if (signedIn) keepCookie(await post('/api/setup', { code: code(), passcode: PASS }));
  return self;
}

test('only loopback and Tailscale addresses count as private', () => {
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '100.64.0.1', '100.127.255.254', '::ffff:100.64.0.11']) assert.ok(isPrivatePeer(ip), ip);
  for (const ip of ['', undefined, '192.168.1.5', '10.0.0.2', '100.63.1.1', '100.128.0.1', '8.8.8.8', '::ffff:192.168.1.5', 'fe80::1', '1100.64.0.1', '100.64.0.1.evil']) assert.ok(!isPrivatePeer(ip), String(ip));
  assert.equal(hostName('LocalHost:3458'), 'localhost');
  assert.equal(hostName('a@b'), '');
});

test('a Wi-Fi address gets no answer at all', async (t) => {
  const s = await setup(t);
  let destroyed = 0;
  await s.toad().handler({ socket: { remoteAddress: '192.168.1.9', destroy: () => { destroyed += 1; } }, headers: {} }, { setHeader() {}, writeHead: () => assert.fail('answered') });
  assert.equal(destroyed, 1);
});

test('refuses to start without the secret or on every address', async (t) => {
  assert.throws(() => createToad({ ...readConfig({}), secret: '' }), /BRIDGE_SHARED_SECRET/);
  const run = spawnSync(process.execPath, [path.join(__dirname, 'index.js')], { env: { ...process.env, BRIDGE_SHARED_SECRET: '' }, encoding: 'utf8', timeout: 10000 });
  assert.notEqual(run.status, 0);
  const s = await setup(t);
  const toad = createToad({ ...s.config, hosts: ['0.0.0.0'] }, { log: quiet });
  assert.throws(() => toad.start(), /exact addresses/);
});

test('config defaults stay on this computer', () => {
  const c = readConfig({});
  assert.deepEqual([c.port, c.hosts, c.allowedHosts], [3458, ['127.0.0.1'], ['127.0.0.1', 'localhost']]);
  assert.deepEqual(readConfig({ TOAD_HOSTS: '127.0.0.1, 100.64.0.10' }).allowedHosts, ['127.0.0.1', '100.64.0.10', 'localhost']);
});

test('a missing address is retried while the others work', async (t) => {
  const s = await setup(t);
  const blocker = http.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const { port } = blocker.address();
  const lines = [];
  const toad = createToad({ ...s.config, port, hosts: ['127.0.0.1', '100.64.99.99'] }, { log: { log: (l) => lines.push(l), warn: (l) => lines.push(l) }, retryMs: 30 });
  t.after(() => toad.stop());
  toad.start();
  await until(() => lines.filter((l) => l.includes('127.0.0.1')).length >= 2);
  assert.equal(toad.servers.size, 0);
  await new Promise((r) => blocker.close(r));
  await until(() => toad.servers.has('127.0.0.1'));
  assert.equal(toad.servers.get('127.0.0.1').address().address, '127.0.0.1');
  assert.ok(!toad.servers.has('100.64.99.99'));
});

test('first run: setup code, passcode, then setup closes', async (t) => {
  const s = await setup(t, { signedIn: false });
  assert.deepEqual((await s.get('/api/session')).json, { ok: true, setup: true, signed_in: false, secure_url: '' });
  const code = s.code();
  assert.match(code, /^[A-Z2-9]{10}$/);
  assert.equal((await s.post('/api/login', { passcode: PASS })).status, 409);
  assert.equal((await s.post('/api/setup', { code: 'WRONG', passcode: PASS })).status, 401);
  assert.equal((await s.post('/api/setup', { code, passcode: '12345' })).status, 400);
  assert.equal((await s.post('/api/setup', { code, passcode: 1234567 })).status, 400);
  await s.restart();
  assert.equal(s.code(), code, 'the code survives a restart');
  const done = s.keepCookie(await s.post('/api/setup', { code: ` ${code.slice(0, 5).toLowerCase()}-${code.slice(5)} `, passcode: PASS }));
  assert.equal(done.status, 200);
  assert.ok(!fs.existsSync(s.config.setupFile));
  assert.deepEqual((await s.get('/api/session')).json, { ok: true, setup: false, signed_in: true, secure_url: '' });
  s.config.secureFile = path.join(os.tmpdir(), `toad-secure-${process.pid}`);
  t.after(() => fs.rmSync(s.config.secureFile, { force: true }));
  fs.writeFileSync(s.config.secureFile, 'https://toad.example.ts.net\n');
  assert.equal((await s.get('/api/session')).json.secure_url, 'https://toad.example.ts.net');
  fs.writeFileSync(s.config.secureFile, 'javascript:alert(1)');
  assert.equal((await s.get('/api/session')).json.secure_url, '');
  assert.equal((await s.post('/api/setup', { code, passcode: 'another-one' })).status, 409);
  await s.restart();
  assert.ok(!fs.existsSync(s.config.setupFile), 'no new code after setup');
});

test('cookie flags, and nothing readable on disk', async (t) => {
  const s = await setup(t, { signedIn: false });
  const res = s.keepCookie(await s.post('/api/setup', { code: s.code(), passcode: PASS }));
  assert.match(res.headers['set-cookie'][0], /^toad=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=5184000$/);
  const disk = fs.readFileSync(s.config.authFile, 'utf8');
  assert.ok(!disk.includes(PASS) && !disk.includes(s.cookie().slice(5)));
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.config.authFile).mode & 0o777, 0o600);
});

test('a damaged login file stops the server instead of reopening setup', async (t) => {
  const s = await setup(t);
  await s.toad().stop();
  fs.writeFileSync(s.config.authFile, '{broken');
  assert.throws(() => createToad(s.config, { log: quiet }));
});

test('sign in, sign out, and old sessions expire', async (t) => {
  const s = await setup(t);
  const old = s.cookie();
  assert.equal((await s.post('/api/logout')).status, 200);
  assert.equal((await s.get('/api/state')).status, 401);
  s.cookie('');
  assert.equal((await s.post('/api/login', { passcode: 'nope-nope' })).status, 401);
  s.keepCookie(await s.post('/api/login', { passcode: PASS }));
  assert.notEqual(s.cookie(), old);
  assert.equal((await s.get('/api/state')).status, 200);
  await s.restart();
  s.clock.t += 40 * 864e5;
  const renewed = await s.get('/api/state');
  assert.equal(renewed.status, 200);
  assert.match(renewed.headers['set-cookie'][0], /Max-Age=5184000/);
  s.clock.t += 40 * 864e5;
  assert.equal((await s.get('/api/state')).status, 200, 'use extends it');
  s.clock.t += 61 * 864e5;
  assert.equal((await s.get('/api/state')).status, 401);
});

test('locks after 5 wrong tries, even across restarts and parallel guesses', async (t) => {
  const s = await setup(t);
  const guesses = await Promise.all(Array.from({ length: 12 }, () => s.post('/api/login', { passcode: 'wrong-one' })));
  assert.equal(guesses.filter((g) => g.status === 401).length, 5);
  assert.equal(guesses.filter((g) => g.status === 429).length, 7);
  await s.restart();
  const locked = await s.post('/api/login', { passcode: PASS });
  assert.equal(locked.status, 429);
  assert.ok(locked.json.retry_after > 0 && locked.json.retry_after <= 900);
  assert.equal((await s.get('/api/state')).status, 200, 'a signed-in device keeps working');
  s.clock.t += 15 * 60 * 1000 + 1;
  assert.equal((await s.post('/api/login', { passcode: PASS })).status, 200);
});

test('the setup code is limited too', async (t) => {
  const s = await setup(t, { signedIn: false });
  for (let i = 0; i < 5; i += 1) assert.equal((await s.post('/api/setup', { code: 'BAD', passcode: PASS })).status, 401);
  assert.equal((await s.post('/api/setup', { code: s.code(), passcode: PASS })).status, 429);
});

test('every route except session, setup and login needs a login', async (t) => {
  const s = await setup(t);
  const good = s.cookie();
  for (const c of ['', 'toad=', 'toad=abc', `toad=${'A'.repeat(43)}`, 'toad=__proto__']) {
    s.cookie(c);
    for (const url of ['/api/state', '/api/file?dir=research&name=note.md', '/api/nope']) assert.equal((await s.get(url)).status, 401, url);
    for (const url of ['/api/erase', '/api/files/pin', '/api/files/undo', '/api/todos/G-1/done', '/api/chat', '/api/upload', '/api/tasks', '/api/tasks/1/stop', '/api/approvals/a', '/api/memory', '/api/reminders', '/api/reminders/1/cancel', '/api/channels', '/api/channels/1', '/api/channels/dismiss', '/api/permissions', '/api/suggestions/1/reopen', '/api/run', '/api/logout']) assert.equal((await s.post(url, { text: 'x' })).status, 401, url);
  }
  assert.equal(s.up.calls.length, 0);
  s.cookie(good);
});

test('other sites, other host names and non-JSON writes are refused', async (t) => {
  const s = await setup(t);
  const here = `127.0.0.1:${s.port()}`;
  for (const url of ['/', '/api/session', '/api/state']) assert.equal((await s.get(url, { Host: 'evil.example' })).status, 421, url);
  assert.equal((await s.get('/api/state', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  for (const Origin of ['http://evil.example', 'null', `https://${here}`, 'http://127.0.0.1:1']) assert.equal((await s.post('/api/tasks', { goal: 'x' }, { Origin })).status, 403, Origin);
  assert.equal((await s.post('/api/tasks', { goal: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await s.request('POST', '/api/tasks')).status, 415);
  assert.equal((await s.request('PUT', '/api/tasks', { body: {} })).status, 405);
  assert.equal(s.up.calls.length, 0);
  s.up.server.removeAllListeners('request');
  s.up.server.on('request', (_q, r) => r.end('{"ok":true,"id":7,"ahead":0}'));
  assert.deepEqual((await s.post('/api/tasks', { goal: 'x' }, { Origin: `http://${here}` })).json, { ok: true, id: 7, ahead: 0 });
});

test('body limits and broken bodies', async (t) => {
  const s = await setup(t);
  assert.equal((await s.post('/api/chat', { text: 'x'.repeat(70000) })).status, 413);
  assert.equal((await s.post('/api/chat', { text: 'x'.repeat(9000) })).status, 400);
  for (const raw of ['{', '[]', 'null', '"x"']) assert.equal((await s.request('POST', '/api/chat', { raw })).status, 400, raw);
});

test('static files: security headers, live marker, exact list only', async (t) => {
  const s = await setup(t);
  const index = await s.get('/');
  assert.match(index.text, /<html lang="en" data-live="1">/);
  const csp = index.headers['content-security-policy'];
  for (const part of ["script-src 'self';", "connect-src 'self'", "frame-ancestors 'none'", 'https://fonts.gstatic.com', "img-src 'self' data:"]) assert.ok(csp.includes(part), part);
  assert.equal(index.headers['x-content-type-options'], 'nosniff');
  assert.equal(index.headers['referrer-policy'], 'no-referrer');
  assert.equal((await s.get('/app.js')).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await s.get('/sw.js')).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await s.get('/manifest.webmanifest')).headers['content-type'], 'application/manifest+json');
  assert.equal((await s.get('/', { 'If-None-Match': index.headers.etag })).status, 304);
  for (const url of ['/private.txt', '/../auth.json', '/%2e%2e/auth.json', '/..%2fauth.json', '/..\\auth.json', '/constructor', '/__proto__', '/app.css']) assert.equal((await s.get(url)).status, 404, url);
});

test('state joins every part and answers 304 when nothing changed', async (t) => {
  const s = await setup(t);
  await s.get('/api/state');
  await until(async () => (await s.get('/api/state')).json.todos.length === 1);
  const res = await s.get('/api/state');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.json.busy, true);
  assert.equal(res.json.messages[0].text, 'hi');
  assert.equal(res.json.tasks[0].id, 4);
  assert.deepEqual(res.json.files.map((f) => [f.dir, f.name, f.size]), [['research', 'note.md', 6]]);
  assert.deepEqual(res.json.device, { battery: 45, charging: false });
  assert.deepEqual(res.json.health, { bridge: true, agent: true, discord: true });
  assert.equal((await s.get('/api/state', { 'If-None-Match': res.headers.etag })).status, 304);
  assert.equal(s.up.find('GET /tasks?age=30').length, 1, 'Google Tasks are cached');
  s.clock.t += 61000;
  await s.get('/api/state');
  await until(() => s.up.find('GET /tasks?age=30').length === 2);
  assert.ok(s.up.calls.every((c) => c.secret === SECRET));
  assert.ok(!JSON.stringify(res).includes(SECRET));
});

test('one part being down leaves the rest, with its last answer', async (t) => {
  const routes = { 'GET /tasks?full=1': [500, {}], 'GET /tasks?age=30': [502, { ok: false, error: 'token xyz' }] };
  const s = await setup(t, { routes });
  let res = await s.get('/api/state');
  assert.deepEqual([res.status, res.json.tasks, res.json.health.agent, res.json.health.bridge], [200, [], false, true]);
  await until(async () => (await s.get('/api/state')).json.todos_error);
  assert.ok(!(await s.get('/api/state')).text.includes('xyz'));
  s.up.server.closeAllConnections();
  await new Promise((r) => s.up.server.close(r));
  res = await s.get('/api/state');
  assert.deepEqual(res.json.health, { bridge: false, agent: false, discord: false });
  assert.equal(res.json.messages.length, 1);
  assert.equal(res.json.busy, false);
  assert.equal((await s.post('/api/chat', { text: 'hello' })).status, 502);
});

test('files: only plain names in the shared folders', async (t) => {
  const s = await setup(t);
  assert.deepEqual((await s.get('/api/file?dir=research&name=note.md')).json, { ok: true, name: 'note.md', text: '# Note', truncated: false });
  const bad = ['dir=secret&name=x.md', 'dir=..&name=outside.md', 'dir=research&name=../../outside.md', 'dir=research&name=..%2Fsecret%2Fx.md', 'dir=research&name=..%5Csecret%5Cx.md', 'dir=research&name=', 'dir=research&name=.', 'dir=research&name=..', 'dir=research&name=note.md%00', 'dir=research&name=missing', 'dir=&name=note.md', 'dir=uni&name=x.md', ''];
  for (const q of bad) assert.equal((await s.get(`/api/file?${q}`)).status, 404, q);
  // A linked folder must not lead outside the workspace (a junction needs no special rights on Windows).
  fs.mkdirSync(path.join(s.dir, 'out'));
  fs.writeFileSync(path.join(s.dir, 'out', 'x.md'), 'outside');
  fs.symlinkSync(path.join(s.dir, 'out'), path.join(s.ws, 'uni'), 'junction');
  assert.equal((await s.get('/api/file?dir=uni&name=x.md')).status, 404);
  try {
    fs.symlinkSync(path.join(s.dir, 'outside.md'), path.join(s.ws, 'research', 'link.md'));
    assert.equal((await s.get('/api/file?dir=research&name=link.md')).status, 404);
    assert.ok(!(await s.get('/api/state')).text.includes('link.md'));
  } catch (err) {
    if (err.code !== 'EPERM') throw err; // Windows without the right to make file links
  }
});

test('files: long text is cut, binary is download only, downloads are inert', async (t) => {
  const s = await setup(t);
  fs.writeFileSync(path.join(s.ws, 'research', 'long.txt'), 'é'.repeat(150000));
  const long = (await s.get('/api/file?dir=research&name=long.txt')).json;
  assert.equal(long.truncated, true);
  assert.match(long.text, /^é+$/);
  fs.writeFileSync(path.join(s.ws, 'uploads', "a 'b'.bin"), Buffer.from([1, 0, 2]));
  assert.equal((await s.get(`/api/file?dir=uploads&name=${encodeURIComponent("a 'b'.bin")}`)).status, 415);
  fs.writeFileSync(path.join(s.ws, 'research', 'p.html'), '<script>1</script>');
  const down = await s.get('/api/file?dir=research&name=p.html&download=1');
  assert.equal(down.headers['content-type'], 'application/octet-stream');
  assert.match(down.headers['content-disposition'], /^attachment; filename\*=UTF-8''p\.html$/);
  assert.equal(down.text, '<script>1</script>');
  assert.match((await s.get(`/api/file?dir=uploads&download=1&name=${encodeURIComponent("a 'b'.bin")}`)).headers['content-disposition'], /a%20%27b%27\.bin$/);
  fs.writeFileSync(path.join(s.ws, 'research', 'empty.md'), '');
  assert.equal((await s.get('/api/file?dir=research&name=empty.md&download=1')).status, 200);
  assert.equal((await s.get('/api/file?dir=research&name=empty.md')).json.text, '');
});

test('uploads belong to one session, are used once, and expire', async (t) => {
  const file = { ok: false, path: '/ws/uploads/1-a.png', filename: '1-a.png', text: '' };
  const s = await setup(t, { routes: { 'POST /workspace/extract': [200, file], 'POST /app/chat': [200, { ok: true, id: 9 }] } });
  const upload = () => s.post('/api/upload', { filename: 'a.png', content_base64: 'aGk=' });
  const up = await upload();
  assert.equal(up.json.name, 'a.png');
  assert.ok(!up.text.includes('/ws/'), 'paths stay on the server');
  assert.deepEqual(s.up.find('POST /workspace/extract')[0].body, { filename: 'a.png', content_base64: 'aGk=', subdir: 'uploads' });
  const mine = s.cookie();
  s.keepCookie(await s.post('/api/login', { passcode: PASS }));
  assert.equal((await s.post('/api/chat', { text: 'x', files: [up.json.id] })).status, 400);
  s.cookie(mine);
  assert.deepEqual((await s.post('/api/chat', { text: '', files: [up.json.id] })).json, { ok: true, id: 9 });
  assert.deepEqual(s.up.find('POST /app/chat')[0].body, { text: '', attachments: [file] });
  assert.equal((await s.post('/api/chat', { text: 'x', files: [up.json.id] })).status, 400);
  const second = await upload();
  s.clock.t += 61 * 60 * 1000;
  assert.equal((await s.post('/api/chat', { text: 'x', files: [second.json.id] })).status, 400);
  assert.equal((await s.post('/api/chat', { text: ' ' })).status, 400);
  for (const content_base64 of ['', '***', 5]) assert.equal((await s.post('/api/upload', { filename: 'a', content_base64 })).status, 400);
  assert.equal((await s.post('/api/upload', { filename: 'a', content_base64: 'AAAA'.repeat(5 * 1024 * 1024 + 1) })).status, 413);
});

test('files: details, previews, pins and undo; web pages are locked down', async (t) => {
  const ok = [200, { ok: true }];
  const s = await setup(t, { routes: {
    'GET /app/state': [200, STATE], 'GET /tasks?full=1': [200, { ok: true, tasks: [] }],
    'GET /files': [200, { ok: true, files: [{ path: 'research/p.docx', editable: true, pinned: true, versions: 2, sources: [{ kind: 'web', title: 'a', url: 'https://a.example' }], task_id: 3 }] }],
    'GET /files/preview?path=research%2Fp.docx': [200, { ok: true, kind: 'docx', markdown: '# P' }],
    'POST /files/pin': ok, 'POST /files/undo': [409, { ok: false }],
  } });
  fs.mkdirSync(path.join(s.ws, 'research'), { recursive: true });
  fs.writeFileSync(path.join(s.ws, 'research/p.docx'), 'x');
  fs.writeFileSync(path.join(s.ws, 'research/p.html'), '<script>top.x=1</script>hi');
  const { files } = (await s.get('/api/state')).json;
  const file = files.find((f) => f.name === 'p.docx');
  assert.deepEqual([file.editable, file.pinned, file.versions, file.sources.length, file.task_id], [true, true, 2, 1, undefined]);
  assert.deepEqual((await s.get('/api/preview?dir=research&name=p.docx')).json, { ok: true, kind: 'docx', text: '# P', md: true });
  assert.equal((await s.post('/api/files/pin', { dir: 'research', name: 'p.docx', on: true })).status, 200);
  assert.deepEqual(s.up.find('POST /files/pin')[0].body, { path: 'research/p.docx', on: true });
  assert.equal((await s.post('/api/files/undo', { dir: 'research', name: 'p.docx' })).status, 409);
  const page = await s.get('/api/page?dir=research&name=p.html');
  assert.match(page.headers['content-security-policy'], /^sandbox; default-src 'none'/);
  assert.equal(page.headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal((await s.get('/api/page?dir=research&name=p.docx')).status, 404);
  assert.equal((await s.get('/api/page?dir=..&name=p.html')).status, 404);
});

test('deleting everything needs the word, waits for an answer in progress, and does tasks before chat', async (t) => {
  let busy = true;
  let refuse = false;
  const s = await setup(t, { routes: {
    // The bridge's own rule decides, not what the app shows: these two can differ for an archived channel.
    'GET /app/state': () => [200, { ...STATE, busy: !busy }], 'GET /app/busy': () => (refuse ? [500, { ok: false }] : [200, { ok: true, busy }]), 'GET /tasks?full=1': [200, { ok: true, tasks: [] }],
    'POST /erase': [200, { ok: true, deleted: { tasks: 2, files: 3 } }], 'POST /app/erase': [200, { ok: true, deleted: { app_messages: 9 } }],
  } });
  for (const confirm of [undefined, '', 'delete', true]) assert.equal((await s.post('/api/erase', { confirm })).status, 400);
  assert.deepEqual((await s.post('/api/erase', { confirm: 'DELETE' })).json, { ok: false, error: 'Toad is still answering. Try again in a moment.' });
  refuse = true;
  assert.equal((await s.post('/api/erase', { confirm: 'DELETE' })).status, 502);
  assert.equal(s.up.find('POST /erase').length, 0);
  assert.equal(s.up.find('POST /app/erase').length, 0);
  busy = refuse = false;
  assert.deepEqual((await s.post('/api/erase', { confirm: 'DELETE', reminders: true, backups: 'yes' })).json.deleted, { tasks: 2, files: 3, app_messages: 9 });
  assert.deepEqual(s.up.find('POST /app/erase')[0].body, { confirm: 'DELETE', reminders: true, backups: false });
  const order = s.up.calls.map((c) => c.key).filter((k) => /erase|busy/.test(k)).slice(-3);
  assert.deepEqual(order, ['GET /app/busy', 'POST /erase', 'POST /app/erase']);
});

test('deleting everything with an older bridge goes by its state', async (t) => {
  let busy = true;
  const s = await setup(t, { routes: { 'GET /app/state': () => [200, { ...STATE, busy }], 'POST /erase': [200, { ok: true, deleted: { tasks: 1 } }], 'POST /app/erase': [200, { ok: true, deleted: {} }] } });
  assert.equal((await s.post('/api/erase', { confirm: 'DELETE' })).status, 409);
  assert.equal(s.up.find('POST /erase').length, 0);
  busy = false;
  assert.deepEqual((await s.post('/api/erase', { confirm: 'DELETE' })).json.deleted, { tasks: 1 });
});

test("the app's files say which version they belong to, all the same one", () => {
  const app = ['../app', '../../../app'].map((d) => path.join(__dirname, d)).find((d) => fs.existsSync(path.join(d, 'sw.js'))); // on the phone, in the repository
  const read = (f) => fs.readFileSync(path.join(app, f), 'utf8');
  const cache = read('sw.js').match(/toad-shell-(\d+)'/)[1];
  assert.equal(read('app.js').match(/\bSHELL=(\d+)/)[1], cache);
  assert.equal(read('live.js').match(/\bSHELL=(\d+)/)[1], cache);
});

test('tasks, approvals, reminders, memory and runs reach the right place', async (t) => {
  const ok = [200, { ok: true }];
  const s = await setup(t, { routes: {
    'POST /tasks': [201, { id: 5, ahead: 1 }], 'POST /tasks/5/stop': ok, 'POST /tasks/5/resume': [409, { error: 'internal' }], 'POST /tasks/5/answer': ok, 'POST /tasks/5/steer': ok,
    'GET /tasks?age=30': [200, { ok: true, tasks: [{ id: 'G-1', title: 'Print', list: 'L2' }] }], 'POST /tasks/tick': [200, { ok: true }], 'GET /app/search?q=os%20%26%20lab': [200, { ok: true, results: [{ type: 'message', id: 1 }] }],
    'POST /app/approvals/apr-1': [200, { ok: true, status: 'executing' }], 'POST /app/approvals/apr-2': [409, { ok: false, error: 'internal' }],
    'POST /checkin': ok, 'POST /suggestions/7/start': [200, { ok: true, status: 'started', task_id: 12 }], 'POST /suggestions/8/later': [409, { ok: false }],
    'GET /suggestions': [200, { ok: true, suggestions: [{ id: 7, title: 'Reply to Ali' }] }],
    'POST /app/reminders/3/cancel': ok, 'POST /assistant/memory': ok, 'POST /webhook/run-briefing': ok,
  } });
  assert.deepEqual((await s.post('/api/tasks', { goal: ' plan ' })).json, { ok: true, id: 5, ahead: 1 });
  // The typed words are what a later step is checked against. Text that came from elsewhere says so.
  assert.deepEqual(s.up.find('POST /tasks')[0].body, { goal: 'plan', request: 'plan', outside: false, channel_id: '' });
  for (const outside of [true, 'yes']) await s.post('/api/tasks', { goal: 'plan', outside, request: 'other words' });
  assert.deepEqual(s.up.find('POST /tasks').slice(1).map((c) => [c.body.request, c.body.outside]), [['plan', true], ['plan', false]]);
  assert.equal((await s.post('/api/tasks/5/stop')).status, 200);
  assert.equal((await s.post('/api/tasks/5/resume')).status, 409);
  assert.equal((await s.post('/api/tasks/6/stop')).status, 404);
  assert.equal((await s.post('/api/tasks/5/answer', { text: 'B' })).status, 200);
  assert.deepEqual(s.up.find('POST /tasks/5/answer')[0].body, { text: 'B' });
  assert.equal((await s.post('/api/tasks/5/steer', { text: ' Only Monday ' })).status, 200);
  assert.deepEqual(s.up.find('POST /tasks/5/steer')[0].body, { text: 'Only Monday' });
  assert.equal((await s.post('/api/tasks/5/steer', { text: ' ' })).status, 400);
  await s.get('/api/state');
  await until(async () => (await s.get('/api/state')).json.todos.length === 1);
  assert.equal((await s.post('/api/todos/G-1/done')).status, 200);
  assert.equal((await s.post('/api/todos/G-1/undo')).status, 200);
  assert.deepEqual(s.up.find('POST /tasks/tick').map((r) => r.body), [{ id: 'G-1', done: true, list: 'L2' }, { id: 'G-1', done: false, list: 'L2' }]);
  assert.equal((await s.post('/api/todos/..%2Fx/done')).status, 404);
  assert.equal((await s.get('/api/search?q=os%20%26%20lab')).json.results.length, 1);
  assert.equal((await s.post('/api/tasks/5/delete')).status, 404);
  assert.deepEqual((await s.post('/api/approvals/apr-1', { action: 'yes', payload: { to: 'x' } })).json, { ok: true, status: 'executing' });
  assert.deepEqual(s.up.find('POST /app/approvals/apr-1')[0].body, { action: 'yes' });
  assert.deepEqual((await s.post('/api/approvals/apr-2', { action: 'yes' })).json, { ok: false, error: 'This was already decided.' });
  assert.equal((await s.post('/api/approvals/apr-1', { action: 'maybe' })).status, 400);
  assert.equal((await s.post('/api/approvals/..%2Fx', { action: 'yes' })).status, 404);
  assert.equal((await s.post('/api/reminders/3/cancel')).status, 200);
  assert.equal((await s.post('/api/memory', { add_rules: [{ kind: 'safety', content: 'Ask first', x: 1 }], delete_rule_ids: [2, 'x', -1], set_settings: { model_profile: 'deep', quiet_hours: '23:00-07:00', onboarding_active: '1' }, profile_updates: { identity: 'x' }, requires_confirmation: true })).status, 200);
  assert.deepEqual(s.up.find('POST /assistant/memory')[0].body, { add_rules: [{ kind: 'rule', content: 'Ask first' }], delete_rule_ids: [2], set_settings: { model_profile: 'deep', quiet_hours: '23:00-07:00' } });
  assert.equal((await s.post('/api/memory', { set_settings: { paused: true } })).status, 200);
  assert.deepEqual(s.up.find('POST /assistant/memory')[1].body, { set_settings: { paused: true } });
  assert.equal((await s.post('/api/memory', { set_settings: { paused: 'yes' } })).status, 400);
  assert.equal((await s.post('/api/memory', { profile_updates: { identity: 'x' } })).status, 400);
  assert.equal((await s.post('/api/run', { what: 'briefing' })).status, 200);
  assert.equal((await s.post('/api/run', { what: 'checkin' })).status, 200);
  assert.equal(s.up.find('POST /checkin').length, 1);
  assert.equal((await s.get('/api/state')).json.suggestions[0].id, 7);
  assert.equal((await s.post('/api/suggestions/7/start', {})).json.id, 12);
  assert.equal((await s.post('/api/suggestions/8/later', {})).status, 409);
  assert.equal((await s.post('/api/suggestions/8/delete', {})).status, 404);
  for (const what of ['nope', 'constructor', undefined]) assert.equal((await s.post('/api/run', { what })).status, 400);
});

test("upstream details and message text don't leak into answers or logs", async (t) => {
  const lines = [];
  const log = { log: (...l) => lines.push(l.join(' ')), warn: (...l) => lines.push(l.join(' ')) };
  const s = await setup(t, { routes: { 'POST /app/chat': [500, { ok: false, error: 'SQLITE at /root/x' }] }, options: { log } });
  const res = await s.post('/api/chat', { text: 'my private words' });
  assert.equal(res.status, 502);
  assert.ok(!res.text.includes('SQLITE'));
  await s.post('/api/login', { passcode: 'wrong-secret-guess' });
  const all = lines.join('\n');
  for (const word of ['private words', 'SQLITE', 'wrong-secret-guess', PASS, SECRET, 'setup']) assert.ok(!all.includes(word), word);
  assert.match(all, /POST \/api\/chat 502/);
});

/* ── https, calls and notifications ── */
test('behind Tailscale https: secure cookie, and only the https page counts as the same site', async (t) => {
  const s = await setup(t);
  const host = { Host: '127.0.0.1', 'X-Forwarded-Proto': 'https' };
  const res = await s.post('/api/login', { passcode: PASS }, { ...host, Origin: 'https://127.0.0.1' });
  assert.match(res.headers['set-cookie'][0], /; Secure$/);
  assert.equal((await s.post('/api/away', {}, { ...host, Origin: 'http://127.0.0.1' })).status, 403);
  assert.equal((await s.post('/api/away', {}, { ...host, Origin: 'https://evil.example' })).status, 403);
  assert.doesNotMatch((await s.post('/api/login', { passcode: PASS })).headers['set-cookie'][0], /Secure/);
});

test('calls: same checks as the API, the secret is added on the server, and bytes flow both ways', async (t) => {
  let seen = '';
  const warmed = [];
  const notes = [];
  const voice = http.createServer(async (req, res) => {
    if (req.url !== '/transcribe') { warmed.push([req.method, req.url, req.headers['x-bridge-secret']]); return res.end('{}'); }
    const parts = [];
    for await (const c of req) parts.push(c);
    notes.push([req.headers['x-bridge-secret'], Buffer.concat(parts).toString('hex')]);
    return res.end('{"ok":true,"text":"Buy milk."}');
  });
  voice.on('upgrade', (req, socket) => {
    seen = req.headers;
    socket.on('error', () => {});
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo ${d}`));
  });
  await new Promise((r) => voice.listen(0, '127.0.0.1', r));
  t.after(() => { voice.closeAllConnections(); voice.close(); });
  const s = await setup(t);
  s.config.voicePort = voice.address().port;
  const dial = (headers = {}, url = '/api/call') => new Promise((resolve) => {
    const base = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'abc', 'Sec-WebSocket-Version': '13', Cookie: s.cookie(), Origin: `http://127.0.0.1:${s.port()}` };
    const req = http.request({ host: '127.0.0.1', port: s.port(), path: url, headers: { ...base, ...headers } });
    req.on('response', (r) => { r.resume(); resolve({ status: r.statusCode }); });
    req.on('upgrade', (r, socket) => { socket.on('error', () => {}); resolve({ status: 101, socket }); });
    req.on('error', () => resolve({ status: 0 }));
    req.end();
  });
  assert.equal((await dial({ Cookie: '' })).status, 401);
  assert.equal((await dial({ Origin: 'http://evil.example' })).status, 403);
  assert.equal((await dial({ Origin: '' })).status, 403);
  assert.equal((await dial({ Host: 'evil.example' })).status, 421);
  assert.equal((await dial({}, '/api/state')).status, 404);
  assert.equal(seen, '');
  // Starting a call gives the voice service a head start, at most once a minute.
  assert.equal((await s.post('/api/screen', { log: [] }, { Cookie: '' })).status, 401);
  assert.equal((await s.post('/api/screen', { log: [null, 'x', { at: 'bad\nline', ih: 873, note: 'private', 'x y': 1 }] })).status, 200);
  assert.equal((await s.post('/api/ready', {}, { Cookie: '' })).status, 401);
  assert.equal((await s.post('/api/ready', {})).status, 200);
  assert.equal((await s.post('/api/ready', {})).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(warmed, [['POST', '/warm', SECRET]]);
  s.clock.t += 61000;
  await s.post('/api/ready', { for: 'note' });
  await until(() => warmed.length === 2);
  assert.equal(warmed[1][1], '/warm?for=note');
  // Voice messages take the same way.
  assert.equal((await s.post('/api/transcribe', { audio: 'AQID' }, { Cookie: '' })).status, 401);
  assert.equal((await s.post('/api/transcribe', { audio: 'AQID' })).status, 400);
  assert.equal((await s.post('/api/transcribe', { audio: 'no!' })).status, 400);
  assert.deepEqual((await s.post('/api/transcribe', { audio: 'AQIDBA==' })).json, { ok: true, text: 'Buy milk.' });
  assert.deepEqual(notes, [[SECRET, '01020304']]);
  const { status, socket } = await dial({ 'X-Bridge-Secret': 'mine' });
  assert.equal(status, 101);
  assert.equal(seen['x-bridge-secret'], SECRET);
  assert.equal(seen.cookie, undefined);
  socket.write('hi');
  assert.equal(String(await new Promise((r) => socket.once('data', r))), 'echo hi');
  const closed = new Promise((r) => socket.once('close', r));
  await s.toad().stop();
  await closed;
  await s.restart();
  s.config.voicePort = 1;
  await s.restart();
  assert.equal((await dial()).status, 502);
});

test('notification text is encrypted exactly as the standard says (RFC 8291, appendix A)', () => {
  const out = encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

const device = (endpoint = 'https://web.push.apple.com/abc') => {
  const e = crypto.createECDH('prime256v1');
  return { endpoint, keys: { p256dh: e.generateKeys('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
};

test('notifications only go to real push services', () => {
  assert.ok(validSubscription(device()));
  assert.ok(validSubscription(device('https://fcm.googleapis.com/fcm/send/x')));
  for (const bad of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://push.apple.com.evil.example/x', 'https://web.push.apple.com:8443/x', 'https://a@web.push.apple.com/x', 'nonsense']) assert.ok(!validSubscription(device(bad)), bad);
  assert.ok(!validSubscription({ endpoint: 'https://web.push.apple.com/abc' }));
});

test('news: each thing once, nothing old, nothing the owner already sees in Discord', () => {
  const user = (id, via) => ({ id, role: 'user', kind: 'chat', text: 'q', via });
  const reply = (id, kind = 'chat', via = 'discord') => ({ id, role: 'assistant', kind, title: '', text: `t${id}`, via });
  const first = findNews(null, { bridge: { messages: [user(1, 'app'), reply(2)], approvals: [{ id: 'x', status: 'pending', title: 'old' }] }, agent: { tasks: [{ id: 1, status: 'done', goal: 'old' }] } });
  assert.deepEqual(first.news, []);
  const now = {
    bridge: { messages: [reply(2), user(3, 'discord'), reply(4), user(5, 'app'), reply(6), reply(7, 'notice'), reply(8, 'notice', 'app')], approvals: [{ id: 'x', status: 'pending' }, { id: 'y', status: 'pending', title: 'Email Sam' }] },
    agent: { tasks: [{ id: 1, status: 'done', goal: 'old' }, { id: 2, status: 'waiting', goal: 'g', question: 'Which day?' }] },
  };
  const second = findNews(first.next, now);
  assert.deepEqual(second.news.map((n) => n.tag), ['m6', 'm7', 'ay', 'g2']);
  assert.deepEqual(findNews(second.next, now).news, []);
  assert.deepEqual(findNews(second.next, { bridge: null, agent: null }).next, second.next);
  assert.ok(inQuietHours('23:00-07:00', Date.parse('2026-12-23T20:00:00Z')));
  assert.ok(!inQuietHours('23:00-07:00', Date.parse('2026-12-23T03:00:00Z')));
  assert.ok(!inQuietHours('off', Date.now()));
});

test('news: a new task is announced once, wherever it came from', () => {
  const uni = (id, google_id) => ({ id, google_id, title: `Lab ${id}`, course: 'OS', due: '2026-12-30' });
  const todo = (id) => ({ id, title: `Todo ${id}`, due: '' });
  const at = (u, t, a) => ({ bridge: { messages: [], approvals: [], uni: u }, agent: { tasks: a }, todos: t });
  const job = (id, status) => ({ id, status, goal: `Job ${id}` });
  const first = findNews(null, at([uni('1', 'x1')], [todo('x1'), todo('a')], [job(1, 'running')]));
  assert.deepEqual(first.news, [], 'nothing old');
  // The university task is also on the Google list: one notification, not two.
  const second = findNews(first.next, at([uni('1', 'x1'), uni('2', 'x2')], [todo('x1'), todo('a'), todo('x2'), todo('b')], [job(1, 'running'), job(2, 'queued'), job(3, 'done')]));
  assert.deepEqual(second.news.map((n) => [n.tag, n.title]), [['u2', 'New university task'], ['db', 'New task on your list'], ['g2', 'New task'], ['g3', 'Done: Job 3']]);
  assert.match(second.news[0].body, /Lab 2 · OS · due 2026-12-30/);
  // Listed by Google first, tracked a moment later.
  assert.deepEqual(findNews(second.next, at([uni('3', 'b')], [todo('b')], [job(2, 'running')])).news, []);
  // Ticked off and put back, or the list could not be read for a while.
  const gone = findNews(second.next, at([], [], []));
  assert.deepEqual(findNews(gone.next, at([uni('2', 'x2')], [todo('b')], null)).news, []);
  assert.deepEqual(findNews(gone.next, at([], null, null)).next.todos, gone.next.todos);
  // A file from before this existed: the lists there now are not news.
  assert.deepEqual(findNews({ message: 0, approvals: [], tasks: {} }, at([uni('9', 'z')], [todo('z'), todo('y')], [])).news, []);
});

test('notifications: the message is the title, because iOS adds the app name itself', () => {
  const { headline } = require('./push.js');
  assert.deepEqual(headline('Notifications are working.'), { title: 'Notifications are working', body: '' });
  assert.deepEqual(headline('Is it at 5.30? Yes, in room 4.\nBring a pen.'), { title: 'Is it at 5.30?', body: 'Yes, in room 4. Bring a pen.' });
  const long = headline('word '.repeat(40));
  assert.ok(long.title.length <= 80 && long.title.endsWith('…') && long.body.startsWith('…word'));
  assert.deepEqual(headline(''), { title: '', body: '' });
});

test('notifications: a slow connection is waited for, and one that failed goes out later', async (t) => {
  assert.ok(require('node:net').getDefaultAutoSelectFamilyAttemptTimeout() >= 3000, 'this phone needs about 700 ms to reach Apple');
  const state = structuredClone(STATE);
  const clock = { t: Date.parse('2026-12-23T09:00:00Z') };
  let online = false;
  const pushed = [];
  const s = await setup(t, {
    clock, routes: { 'GET /app/state': [200, state], 'GET /tasks?full=1': [200, { tasks: [] }] },
    options: { sendPush: async (url, init) => { if (!online) throw new Error('no connection'); pushed.push(init); return { status: 201 }; } },
  });
  await s.post('/api/push', { subscription: device() });
  await s.toad().checkNews();
  // The answer to a call that was hung up.
  state.messages.push({ id: 2, role: 'assistant', kind: 'notice', title: 'Call, afterwards', text: 'Toad: At six.', files: [], via: 'app', at: '' });
  await s.toad().checkNews();
  assert.equal(pushed.length, 0);
  online = true;
  await s.toad().checkNews();
  assert.equal(pushed.length, 0, 'not again at once');
  clock.t += 61000;
  await s.toad().checkNews();
  assert.equal(pushed.length, 1);
  clock.t += 61000;
  await s.toad().checkNews();
  assert.equal(pushed.length, 1);
});

test('notifications: the bridge hears when they stop working, and a stopped bridge is announced here', async (t) => {
  const clock = { t: Date.parse('2026-12-23T09:00:00Z') };
  const state = structuredClone(STATE);
  let up = true;
  const routes = { 'GET /app/state': () => (up ? [200, state] : [500, {}]), 'GET /tasks?full=1': [200, { tasks: [] }], 'POST /watch/report': [200, { ok: true }] };
  let answer = 201;
  const pushed = [];
  const s = await setup(t, { clock, routes, options: { sendPush: async (url, init) => { pushed.push(init); return { status: answer }; } } });
  const reports = () => s.up.find('POST /watch/report').map((c) => c.body.push);
  await s.post('/api/push', { subscription: device() });
  await s.toad().checkNews();
  await s.toad().checkNews();
  assert.deepEqual(reports(), ['ok']);
  const news = async (id) => { state.messages.push({ id, role: 'assistant', kind: 'notice', title: 'Note', text: 'x', files: [], via: 'discord', at: '' }); await s.toad().checkNews(); };
  answer = 403;
  await news(50);
  clock.t += 16 * 60000;
  await s.toad().checkNews();
  assert.deepEqual(reports(), ['ok', 'failing']);
  answer = 201;
  await news(51);
  await s.toad().checkNews();
  assert.deepEqual(reports(), ['ok', 'failing', 'ok']);

  const count = pushed.length;
  up = false;
  await s.toad().checkNews();
  clock.t += 5 * 60000;
  await s.toad().checkNews();
  assert.equal(pushed.length, count, 'a restart is not announced');
  clock.t += 6 * 60000;
  await s.toad().checkNews();
  await s.toad().checkNews();
  assert.equal(pushed.length, count + 1);
  up = true;
  await s.toad().checkNews();
  assert.equal(pushed.length, count + 2);

  answer = 410;
  await news(52);
  await s.toad().checkNews();
  assert.equal(reports().at(-1), 'gone');
});

test('notifications: new tasks reach a closed app, and many at once become one', async (t) => {
  const pushed = [];
  const state = structuredClone(STATE);
  state.uni = [];
  const tasks = [];
  const todos = [{ id: 'old', title: 'Old', due: '' }];
  const clock = { t: Date.parse('2026-12-23T09:00:00Z') };
  const s = await setup(t, {
    clock,
    routes: { 'GET /app/state': [200, state], 'GET /tasks?full=1': [200, { tasks }], 'GET /tasks?age=30': () => [200, { ok: true, tasks: todos }] },
    options: { sendPush: async (url, init) => { pushed.push(init); return { status: 201 }; } },
  });
  await s.post('/api/push', { subscription: device() });
  const check = () => s.toad().checkNews();
  await check();
  await until(() => s.up.find('GET /tasks?age=30').length === 1);
  await new Promise((r) => setTimeout(r, 50));
  await check(); // the Google list is known now, silently
  assert.equal(pushed.length, 0);
  tasks.push({ id: 7, status: 'running', goal: 'Find a book' });
  await check();
  assert.equal(pushed.length, 1);
  await check();
  assert.equal(pushed.length, 1);
  assert.equal(s.up.find('GET /tasks?age=30').length, 1, 'read every ten minutes while the app is closed');
  todos.push({ id: 'new', title: 'New', due: '' });
  clock.t += 11 * 60 * 1000;
  await check();
  await new Promise((r) => setTimeout(r, 50));
  await check();
  assert.equal(pushed.length, 2);
  for (let i = 1; i < 6; i += 1) state.uni.push({ id: `u${i}`, google_id: '', title: `T${i}` });
  await check();
  assert.equal(pushed.length, 3, 'five at once are one notification');
});

test('a change elsewhere is shown within seconds, and exams and a refused save reach the app', async (t) => {
  let rev = 1;
  const s = await setup(t, { routes: {
    'GET /app/state': () => [200, { ...STATE, tasks_rev: rev, budget_rev: 7, exams: { id: 'ds-1', exams: [] } }],
    'POST /app/exams/ds-1/add': [409, { ok: false }], 'POST /app/exams/ds-1/plan': [200, { ok: true }],
    'POST /app/budget/entry': [200, { ok: true, saved: false, error: 'Google said no' }],
  } });
  const reads = () => s.up.find('GET /tasks?age=30').length;
  await s.get('/api/state');
  await until(async () => (await s.get('/api/state')).json.todos.length === 1);
  for (let i = 0; i < 3; i += 1) { s.clock.t += 5000; await s.get('/api/state'); await new Promise((r) => setTimeout(r, 30)); }
  const before = reads();
  s.clock.t += 5000;
  await s.get('/api/state');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(reads(), before, 'nothing changed, nothing read');
  rev = 2;
  const { json } = await s.get('/api/state');
  assert.deepEqual([json.budget_rev, json.exams.id], [7, 'ds-1']);
  await until(() => reads() === before + 1);
  assert.equal((await s.post('/api/exams/ds-1/add')).status, 409);
  assert.equal((await s.post('/api/exams/ds-1/plan')).status, 200);
  assert.equal((await s.post('/api/exams/ds-1/other')).status, 404);
  const refused = await s.post('/api/budget/entry', { key: 'key-12345678', entry: { amount: 5 } });
  assert.equal(refused.status, 502);
  assert.match(refused.json.error, /Check your sheet/);
});

test('budget notices wait until morning, other messages do not', () => {
  const at = (messages) => ({ bridge: { messages, approvals: [], uni: [] }, agent: null, todos: null });
  const { next } = findNews(null, at([]));
  const m = (id, via) => ({ id, role: 'assistant', kind: 'notice', title: 'T', text: 'x', via });
  assert.deepEqual(findNews(next, at([m(1, 'quiet'), m(2, 'discord')])).news.map((n) => n.kind), ['done', 'message']);
});

/* ── Channels, permissions, reminders ── */
test('state passes on channels, ideas and permissions, and an older bridge leaves them empty', async (t) => {
  const channels = [{ id: '3', name: 'OS', about: 'Labs', busy: true, last_at: '' }];
  const permissions = [{ action_type: 'run_backup', label: 'Run a backup', on: true, uses: 2, last_used_at: '' }];
  const approvals = [{ id: 'a', status: 'pending', auto: true, can_allow: true, ch: '3', check: { verdict: 'checking' } }];
  let answer = [200, STATE];
  const task = { id: 4, goal: 'g', status: 'done', ch: '3', not_checked: ['Outlook could not be read'] };
  const idea = { id: 7, status: 'settled', settled_why: 'You answered.', steps: ['Read it'], sources: [] };
  const s = await setup(t, { routes: { 'GET /app/state': () => answer, 'GET /tasks?full=1': [200, { tasks: [task] }], 'GET /suggestions': [200, { suggestions: [idea] }] } });
  const old = (await s.get('/api/state')).json;
  assert.deepEqual([old.channels, old.channel_ideas, old.permissions, old.busy, old.busy_main], [[], [], [], true, false]);
  answer = [200, { ...STATE, busy_main: true, channels, channel_ideas: [{ name: 'AI', why: '2 tasks' }], permissions, approvals, messages: [{ ...STATE.messages[0], ch: '3' }] }];
  const res = (await s.get('/api/state')).json;
  assert.deepEqual([res.channels, res.channel_ideas, res.permissions, res.approvals, res.busy_main, res.messages[0].ch], [channels, [{ name: 'AI', why: '2 tasks' }], permissions, approvals, true, '3']);
  assert.deepEqual([res.tasks[0], res.suggestions[0]], [task, idea]);
  // Without the bridge the channels stay, but nothing claims to be answering.
  answer = [500, {}];
  const down = (await s.get('/api/state')).json;
  assert.deepEqual([down.channels[0].name, down.channels[0].busy, down.busy_main], ['OS', false, false]);
});

test('channels: messages and tasks go to theirs, and names are checked', async (t) => {
  const ok = [200, { ok: true }];
  let chat = [200, { ok: true, id: 9 }];
  let full = false;
  const s = await setup(t, { routes: {
    'GET /app/state': () => [200, { ...STATE, channels: Array.from({ length: full ? 20 : 1 }, (_, i) => ({ id: String(i + 1), name: `C${i}` })) }],
    'POST /app/chat': () => chat, 'POST /tasks': [200, { ok: true, id: 5, ahead: 0 }], 'POST /workspace/extract': [200, { ok: true, path: '/ws/uploads/a.txt', text: 'x' }],
    'POST /app/channels': [200, { ok: true, id: '3' }], 'POST /app/channels/3': ok, 'POST /app/channels/4': [409, { error: 'internal' }], 'POST /app/channels/dismiss': ok,
  } });
  const sent = (key) => s.up.find(key).at(-1).body;
  assert.equal((await s.post('/api/chat', { text: 'hi', ch: '3' })).json.id, 9);
  assert.deepEqual(sent('POST /app/chat'), { text: 'hi', attachments: [], ch: '3' });
  await s.post('/api/chat', { text: 'hi', ch: '' });
  assert.deepEqual(sent('POST /app/chat'), { text: 'hi', attachments: [] });
  for (const ch of ['toad:3', '../3', '0', '-1', {}, true, '3\n']) {
    assert.deepEqual((await s.post('/api/chat', { text: 'hi', ch })).json, { ok: false, error: 'Choose a channel.' }, String(ch));
    assert.equal((await s.post('/api/tasks', { goal: 'x', ch })).status, 400);
  }
  assert.equal(s.up.find('POST /app/chat').length, 2);
  // An archived channel: the message is refused, and its file can still be sent elsewhere.
  const file = (await s.post('/api/upload', { filename: 'a.txt', content_base64: 'aGk=' })).json.id;
  chat = [404, { ok: false, error: 'internal' }];
  assert.deepEqual((await s.post('/api/chat', { text: 'hi', ch: '3', files: [file] })).json, { ok: false, error: "That channel isn't there any more." });
  chat = [200, { ok: true, id: 10 }];
  assert.equal((await s.post('/api/chat', { text: 'hi', files: [file] })).status, 200);

  assert.equal((await s.post('/api/tasks', { goal: 'x', ch: '3' })).json.id, 5);
  assert.deepEqual(sent('POST /tasks'), { goal: 'x', request: 'x', outside: false, channel_id: 'toad:3' });

  assert.deepEqual((await s.post('/api/channels', { name: ' Operating\n systems ', about: ' Labs ', id: 9 })).json, { ok: true, id: '3' });
  assert.deepEqual(sent('POST /app/channels'), { name: 'Operating systems', about: 'Labs' });
  await s.post('/api/channels', { name: 'x'.repeat(40) });
  assert.deepEqual(sent('POST /app/channels'), { name: 'x'.repeat(40), about: '' });
  for (const name of [undefined, ' ', 5, 'x'.repeat(41)]) assert.equal((await s.post('/api/channels', { name })).status, 400);
  assert.equal((await s.post('/api/channels', { name: 'x', about: 'x'.repeat(301) })).status, 400);
  await s.post('/api/channels/3', { archived: true, busy: 1 });
  assert.deepEqual(sent('POST /app/channels/3'), { archived: true });
  await s.post('/api/channels/3', { name: 'New', about: '' });
  assert.deepEqual(sent('POST /app/channels/3'), { name: 'New', about: '' });
  for (const body of [{}, { archived: 'yes' }, { name: '' }]) assert.equal((await s.post('/api/channels/3', body)).status, 400);
  assert.match((await s.post('/api/channels/4', { name: 'OS' })).json.error, /already a channel with that name/);
  full = true;
  await s.get('/api/state');
  assert.match((await s.post('/api/channels/4', { name: 'OS' })).json.error, /already a channel with that name/);
  assert.equal((await s.post('/api/channels/4', { archived: false })).json.error, 'You have 20 channels. Archive one first.');
  assert.equal((await s.post('/api/channels/5', { name: 'OS' })).status, 404);
  assert.equal((await s.post('/api/channels/x', { name: 'OS' })).status, 404);
  assert.equal((await s.post('/api/channels/dismiss', { name: 'AI' })).status, 200);
  assert.deepEqual(sent('POST /app/channels/dismiss'), { name: 'AI' });
  assert.equal((await s.post('/api/channels/dismiss', {})).status, 400);
});

test('permissions and putting a suggestion back', async (t) => {
  let answer = [200, { ok: true }];
  const s = await setup(t, { routes: { 'POST /app/permissions': () => answer, 'POST /suggestions/7/reopen': [200, { ok: true }], 'POST /suggestions/8/reopen': [409, {}] } });
  assert.deepEqual((await s.post('/api/permissions', { action_type: 'create_event', on: true, uses: 0 })).json, { ok: true });
  assert.deepEqual(s.up.find('POST /app/permissions')[0].body, { action_type: 'create_event', on: true });
  for (const body of [{}, { action_type: 'create_event' }, { action_type: 'create_event', on: 'yes' }, { action_type: ['create_event'], on: true }, { action_type: '../x', on: true }]) assert.equal((await s.post('/api/permissions', body)).status, 400);
  assert.equal(s.up.find('POST /app/permissions').length, 1);
  answer = [400, { ok: false, error: 'internal' }];
  assert.deepEqual((await s.post('/api/permissions', { action_type: 'send_email', on: true })).json, { ok: false, error: 'Toad always asks before doing that.' });
  // Settings and memory are no way around it.
  assert.equal((await s.post('/api/memory', { permissions: ['send_email'], set_settings: { create_event: true } })).status, 400);
  assert.equal((await s.post('/api/suggestions/7/reopen')).status, 200);
  assert.match((await s.post('/api/suggestions/8/reopen')).json.error, /already back/);
  assert.equal((await s.post('/api/suggestions/9/reopen')).status, 404);
});

test('reminders: a real date still to come, in Pakistan time', async (t) => {
  const clock = { t: Date.parse('2026-12-24T09:00:00Z') }; // 14:00 in Pakistan
  const s = await setup(t, { clock, routes: { 'POST /assistant/reminders': [200, { ok: true, id: 12, due_at: 'x' }] } });
  const good = { title: 'Call home', when: '2026-12-24 14:01', recurrence: 'weekly', skill_name: 'study-plan' };
  assert.deepEqual((await s.post('/api/reminders', { ...good, title: ' Call\n home ', urgent: true, channel_id: 'x' })).json, { ok: true, id: 12 });
  assert.deepEqual(s.up.find('POST /assistant/reminders')[0].body, good);
  assert.equal((await s.post('/api/reminders', { title: 'x', when: '2028-02-29 00:00' })).status, 200);
  assert.deepEqual(s.up.find('POST /assistant/reminders')[1].body, { title: 'x', when: '2028-02-29 00:00', recurrence: 'once', skill_name: '' });
  const bad = [
    { title: '' }, { title: 'x'.repeat(141) }, { when: undefined }, { when: 'tomorrow' }, { when: 'in 2h' }, { when: '2026-12-24T15:00' }, { when: '2027-02-30 10:00' }, { when: '2027-13-01 10:00' }, { when: '2027-01-01 24:00' }, { when: '2027-01-01 10:60' },
    { when: '2026-12-24 14:00' }, { when: '2026-12-24 09:30' }, { recurrence: 'hourly' }, { recurrence: ['once'] }, { skill_name: 'Not A Skill' }, { skill_name: '../x' }, { skill_name: 5 },
  ];
  for (const x of bad) assert.equal((await s.post('/api/reminders', { ...good, ...x })).status, 400, JSON.stringify(x));
  assert.equal((await s.post('/api/reminders', { ...good, when: '2026-12-24 09:30' })).json.error, 'That time has already passed. Choose a later one.');
  assert.equal(s.up.find('POST /assistant/reminders').length, 2);
});

test('news: a channel opens itself, is named, and is judged by who wrote in it', () => {
  const msg = (id, role, ch, more = {}) => ({ id, role, kind: 'chat', title: '', text: `t${id}`, via: 'discord', ch, ...more });
  const at = (messages, approvals = []) => ({ bridge: { messages, approvals, channels: [{ id: '3', name: 'OS' }, { id: '4', name: 'AI' }] } });
  const start = findNews(null, at([msg(1, 'user', '')])).next;
  const { news } = findNews(start, at([
    msg(2, 'user', '3', { via: 'app' }), msg(3, 'user', ''), // the app in a channel, then Discord in the main chat
    msg(4, 'assistant', '3'), msg(5, 'assistant', ''), msg(6, 'assistant', '4', { kind: 'notice', title: 'Done' }),
    msg(7, 'assistant', '', { kind: 'notice', title: 'Since I last looked' }),
  ]));
  assert.deepEqual(news.map((n) => [n.kind, n.title, n.body, n.open, n.tag]), [
    ['message', 'OS', 't4', 'ch3', 'm4'], ['message', 'Done', 't6', 'ch4', 'm6'], ['message', 'Since I last looked', 't7', 'chat', 'm7'],
  ]);
  // The other way round: typed in the app in the main chat, while a channel is quiet.
  assert.deepEqual(findNews(start, at([msg(2, 'user', '', { via: 'app' }), msg(3, 'user', '4'), msg(4, 'assistant', '')])).news.map((n) => [n.title, n.open]), [['Toad', 'chat']]);
});

test('news: a card that is allowed without asking is only announced if it stays', () => {
  const at = (...approvals) => ({ bridge: { messages: [], approvals } });
  const card = (verdict, more = {}) => ({ id: 'a', status: 'pending', title: 'Add 2 tasks', auto: true, check: { verdict }, ...more });
  const start = findNews(null, at()).next;
  const held = findNews(start, at(card('checking')));
  assert.deepEqual([held.news, held.next.approvals], [[], []], 'not announced, and not counted on the badge');
  assert.deepEqual(findNews(held.next, at(card('match', { status: 'approved' }))).news, []);
  for (const verdict of ['mismatch', 'unknown', 'match']) {
    const stayed = findNews(held.next, at(card(verdict)));
    assert.deepEqual(stayed.news.map((n) => [n.title, n.open]), [['Needs your OK', 'aa']], verdict);
    assert.deepEqual(findNews(stayed.next, at(card(verdict))).news, []);
  }
  assert.equal(findNews(start, at(card('checking', { auto: false }))).news.length, 1, 'an ordinary card is announced at once');
  assert.equal(findNews(findNews(null, at(card('checking'))).next, at(card('unknown'))).news.length, 1, 'also when notifications were only just turned on');
});

test('budget, university and status: checked here, and failures say what happened', async (t) => {
  const entry = { entry_type: 'expense', amount: 5 };
  let answer = [200, { ok: true, saved: true }];
  const s = await setup(t, { routes: {
    'GET /app/budget?month=Dec%202026': [200, { ok: true, options: {}, today: '2026-12-23', pending: [], budget: { month: 'Dec 2026' }, internal: 'x' }],
    'POST /app/budget/entry': () => answer, 'POST /app/budget/m1/skip': [409, {}],
    'POST /app/uni/m1/done': [200, { ok: true, done: true }], 'POST /app/uni/m1/draft': [200, { ok: true, done: true }],
    'GET /webhook/homelab-status': [200, { ok: false, issues: [{ code: 'x', severity: 'warning', message: 'Storage is nearly full' }], metrics: { disk_use_pct: 91 }, checked_at: 'now' }],
  } });
  const month = await s.get('/api/budget?month=Dec%202026');
  assert.deepEqual([month.status, month.json.budget.month, month.json.internal], [200, 'Dec 2026', undefined]);
  assert.equal((await s.post('/api/budget/entry', { key: 'k1234567', entry })).json.saved, true);
  assert.deepEqual(s.up.find('POST /app/budget/entry')[0].body, { key: 'k1234567', entry });
  assert.equal((await s.post('/api/budget/entry', { pending_id: '../x', entry })).status, 400);
  assert.equal((await s.post('/api/budget/entry', { key: 'k1234567' })).status, 400);
  answer = [502, { ok: false, error: 'internal' }];
  const failed = await s.post('/api/budget/entry', { key: 'k1234567', entry });
  assert.deepEqual([failed.status, /nothing was saved/.test(failed.json.error)], [502, true]);
  assert.equal((await s.post('/api/budget/m1/skip')).status, 409);
  assert.equal((await s.post('/api/uni/m1/done')).json.done, true);
  assert.equal((await s.post('/api/uni/m1/draft', { subject: 'Hi' })).status, 400);
  assert.equal((await s.post('/api/uni/m1/draft', { subject: 'Hi', text: 'Hello', to: 'someone@else' })).status, 200);
  assert.deepEqual(s.up.find('POST /app/uni/m1/draft')[0].body, { subject: 'Hi', text: 'Hello' });
  assert.equal((await s.post('/api/uni/m1/explode')).status, 404);
  // A problem on the phone is an answer, not an error.
  const status = await s.get('/api/status');
  assert.deepEqual([status.status, status.json.issues[0].message, status.json.metrics.disk_use_pct], [200, 'Storage is nearly full', 91]);
  assert.ok(Array.isArray(status.json.memory.parts));
  await s.post('/api/memory', { set_settings: { save_memory: true } }).catch(() => {});
  assert.deepEqual(s.up.find('POST /assistant/memory').at(-1).body, { set_settings: { save_memory: true } });
});

test('memory use is grouped by names the owner knows', async (t) => {
  const { memoryUse } = require('./memory.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proc-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'meminfo'), 'MemTotal:        8192000 kB\nMemAvailable:    2048000 kB\n');
  const add = (pid, cmd, rss, swap) => {
    fs.mkdirSync(path.join(root, String(pid)));
    fs.writeFileSync(path.join(root, String(pid), 'cmdline'), cmd.replaceAll(' ', '\0'));
    fs.writeFileSync(path.join(root, String(pid), 'status'), `Name: x\nVmRSS:\t${rss * 1024} kB\nVmSwap:\t${swap * 1024} kB\n`);
  };
  add(1, 'n8n start', 400, 10);
  add(2, 'n8n task-runner', 80, 0);
  add(3, '/root/.local/bin/agy --print=', 290, 0);
  add(4, 'node /root/n8n-server/toad-app/index.js', 40, 0);
  add(5, 'something private', 999, 0);
  const use = await memoryUse(root);
  assert.deepEqual([use.total_mb, use.free_mb], [8000, 2000]);
  assert.deepEqual(use.parts, [{ name: 'Workflows (n8n)', mb: 480, swap_mb: 10 }, { name: 'Assistant', mb: 290, swap_mb: 0 }, { name: 'This app', mb: 40, swap_mb: 0 }]);
  assert.deepEqual((await memoryUse(path.join(root, 'none'))).parts, []);
});

test('notifications: sent only when the app is not open, held at night, and stopped after signing out', async (t) => {
  const pushed = [];
  let answer = 201;
  const state = structuredClone(STATE);
  state.memory.settings.quiet_hours = '23:00-07:00';
  const tasks = [];
  const clock = { t: Date.parse('2026-12-23T09:00:00Z') };
  const s = await setup(t, {
    clock,
    routes: { 'GET /app/state': [200, state], 'GET /tasks?full=1': [200, { tasks }] },
    options: { sendPush: async (url, init) => { pushed.push({ url, init }); return { status: answer }; } },
  });
  assert.equal((await s.post('/api/push', { subscription: device('https://192.168.1.1/x') })).status, 400);
  assert.equal((await s.post('/api/push', { subscription: device() })).status, 200);
  assert.equal((await s.get('/api/push')).json.on, true);
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.config.pushFile).mode & 0o777, 0o600);
  const check = () => s.toad().checkNews();
  const add = (id) => state.messages.push({ id, role: 'assistant', kind: 'notice', title: 'Brief', text: 'secret words', via: 'discord' });
  await check();
  assert.equal(pushed.length, 0);

  await s.get('/api/state');
  add(2);
  await check();
  assert.equal(pushed.length, 0, 'the app is open');
  // An iPhone closing the app cuts the request off before its body arrives. It still counts.
  await new Promise((done) => {
    const cut = http.request({ host: '127.0.0.1', port: s.port(), path: '/api/away', method: 'POST', headers: { Cookie: s.cookie(), 'Content-Type': 'application/json', 'Content-Length': 2 } }, (r) => { r.resume(); done(); cut.destroy(); });
    cut.on('error', done);
    cut.flushHeaders();
  });
  add(3);
  await check();
  assert.equal(pushed.length, 1);
  assert.match(pushed[0].init.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
  assert.ok(!pushed[0].init.body.includes('secret words'));
  await s.restart();
  await check();
  assert.equal(pushed.length, 1, 'not repeated after a restart');

  clock.t = Date.parse('2026-12-23T20:00:00Z'); // 1 am in Pakistan
  tasks.push({ id: 9, status: 'done', goal: 'Plan' });
  await check();
  assert.equal(pushed.length, 1, 'held for the morning');
  clock.t = Date.parse('2026-12-24T03:00:00Z');
  await check();
  assert.equal(pushed.length, 2);

  answer = 410; // the device is gone
  assert.equal((await s.post('/api/push/test')).status, 502);
  assert.equal((await s.get('/api/push')).json.on, false);
  answer = 201;
  await s.post('/api/push', { subscription: device() });
  await s.post('/api/logout');
  add(10);
  await check();
  assert.equal(JSON.parse(fs.readFileSync(s.config.pushFile)).subs.length, 0);
  assert.equal(createPush({ file: s.config.pushFile }).publicKey.length, 87);
});
