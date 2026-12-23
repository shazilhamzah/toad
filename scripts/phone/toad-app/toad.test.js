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
    'POST /webhook/agent-tools': [200, { ok: true, data: [{ title: 'Print', due: '2026-12-24', notes: '' }] }],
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
    for (const url of ['/api/erase', '/api/files/pin', '/api/files/undo', '/api/todos/G-1/done', '/api/chat', '/api/upload', '/api/tasks', '/api/tasks/1/stop', '/api/approvals/a', '/api/memory', '/api/reminders/1/cancel', '/api/run', '/api/logout']) assert.equal((await s.post(url, { text: 'x' })).status, 401, url);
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
  assert.equal(s.up.find('POST /webhook/agent-tools').length, 1, 'Google Tasks are cached');
  s.clock.t += 121000;
  await s.get('/api/state');
  await until(() => s.up.find('POST /webhook/agent-tools').length === 2);
  assert.ok(s.up.calls.every((c) => c.secret === SECRET));
  assert.ok(!JSON.stringify(res).includes(SECRET));
});

test('one part being down leaves the rest, with its last answer', async (t) => {
  const routes = { 'GET /tasks?full=1': [500, {}], 'POST /webhook/agent-tools': [200, { ok: false, error: 'token xyz' }] };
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
  const s = await setup(t, { routes: {
    'GET /app/state': () => [200, { ...STATE, busy }], 'GET /tasks?full=1': [200, { ok: true, tasks: [] }],
    'POST /erase': [200, { ok: true, deleted: { tasks: 2, files: 3 } }], 'POST /app/erase': [200, { ok: true, deleted: { app_messages: 9 } }],
  } });
  for (const confirm of [undefined, '', 'delete', true]) assert.equal((await s.post('/api/erase', { confirm })).status, 400);
  assert.equal((await s.post('/api/erase', { confirm: 'DELETE' })).status, 409);
  assert.equal(s.up.find('POST /erase').length, 0);
  busy = false;
  assert.deepEqual((await s.post('/api/erase', { confirm: 'DELETE', reminders: true, backups: 'yes' })).json.deleted, { tasks: 2, files: 3, app_messages: 9 });
  assert.deepEqual(s.up.find('POST /app/erase')[0].body, { confirm: 'DELETE', reminders: true, backups: false });
});

test('tasks, approvals, reminders, memory and runs reach the right place', async (t) => {
  const ok = [200, { ok: true }];
  const s = await setup(t, { routes: {
    'POST /tasks': [201, { id: 5, ahead: 1 }], 'POST /tasks/5/stop': ok, 'POST /tasks/5/resume': [409, { error: 'internal' }], 'POST /tasks/5/answer': ok, 'POST /tasks/5/steer': ok,
    'POST /webhook/agent-tools': [200, { ok: true, data: [{ id: 'G-1', title: 'Print' }] }], 'GET /app/search?q=os%20%26%20lab': [200, { ok: true, results: [{ type: 'message', id: 1 }] }],
    'POST /app/approvals/apr-1': [200, { ok: true, status: 'executing' }], 'POST /app/approvals/apr-2': [409, { ok: false, error: 'internal' }],
    'POST /checkin': ok, 'POST /suggestions/7/start': [200, { ok: true, status: 'started', task_id: 12 }], 'POST /suggestions/8/later': [409, { ok: false }],
    'GET /suggestions': [200, { ok: true, suggestions: [{ id: 7, title: 'Reply to Ali' }] }],
    'POST /app/reminders/3/cancel': ok, 'POST /assistant/memory': ok, 'POST /webhook/run-briefing': ok,
  } });
  assert.deepEqual((await s.post('/api/tasks', { goal: ' plan ' })).json, { ok: true, id: 5, ahead: 1 });
  assert.deepEqual(s.up.find('POST /tasks')[0].body, { goal: 'plan' });
  assert.equal((await s.post('/api/tasks/5/stop')).status, 200);
  assert.equal((await s.post('/api/tasks/5/resume')).status, 409);
  assert.equal((await s.post('/api/tasks/6/stop')).status, 404);
  assert.equal((await s.post('/api/tasks/5/answer', { text: 'B' })).status, 200);
  assert.deepEqual(s.up.find('POST /tasks/5/answer')[0].body, { text: 'B' });
  assert.equal((await s.post('/api/tasks/5/steer', { text: ' Only Monday ' })).status, 200);
  assert.deepEqual(s.up.find('POST /tasks/5/steer')[0].body, { text: 'Only Monday' });
  assert.equal((await s.post('/api/tasks/5/steer', { text: ' ' })).status, 400);
  assert.equal((await s.post('/api/todos/G-1/done')).status, 200);
  assert.equal((await s.post('/api/todos/G-1/undo')).status, 200);
  assert.deepEqual(s.up.find('POST /webhook/agent-tools').map((r) => r.body).filter((b) => b.tool !== 'list_tasks'), [{ tool: 'complete_task', args: { id: 'G-1' } }, { tool: 'reopen_task', args: { id: 'G-1' } }]);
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
  // Opening the app gives the voice service a head start, at most once a minute.
  assert.equal((await s.post('/api/screen', { log: [] }, { Cookie: '' })).status, 401);
  assert.equal((await s.post('/api/screen', { log: [null, 'x', { at: 'bad\nline', ih: 873, note: 'private', 'x y': 1 }] })).status, 200);
  assert.equal((await s.post('/api/ready', {}, { Cookie: '' })).status, 401);
  assert.equal((await s.post('/api/ready', {})).status, 200);
  assert.equal((await s.post('/api/ready', {})).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(warmed, [['POST', '/warm', SECRET]]);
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
  await s.post('/api/away');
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
