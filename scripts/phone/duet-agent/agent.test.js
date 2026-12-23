'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createAgent, parseDecision } = require('./agent.js');
process.env.BRIDGE_SHARED_SECRET = 'test-secret';
const { createFiles, createServer } = require('./index.js');
const { createPool } = require('./warm-agy.js');

const say = (tool, args = {}, note = '') => JSON.stringify({ note, tool, args });

// replies: strings, Errors, or functions(prompt, options)
function setup(replies, { n8n, bridge, limits, db = new DatabaseSync(':memory:'), files } = {}) {
  const calls = { prompts: [], n8n: [], bridge: [] };
  let messageId = 0;
  const agent = createAgent({
    db,
    limits,
    log: { warn() {}, error() {} },
    askModel: async (prompt, options) => {
      calls.prompts.push(prompt);
      const next = replies.length > 1 ? replies.shift() : replies[0];
      const value = typeof next === 'function' ? await next(prompt, options) : next;
      if (value instanceof Error) throw value;
      return value;
    },
    n8n: async (tool, args, signal) => {
      calls.n8n.push([tool, args]);
      return n8n ? n8n(tool, args, signal) : [];
    },
    bridge: async (route, body) => {
      calls.bridge.push([route, body]);
      const custom = await bridge?.(route, body);
      if (custom) return custom;
      if (route === '/assistant/context') return { profile: { goals: 'Pass OS' }, rules: [], active_model_profile: { model: 'm', effort: 'high' } };
      if (route === '/agent/progress') return { discord_message_id: body.message_id || `d${(messageId += 1)}` };
      if (route === '/workspace/write') return { path: `/ws/research/${body.filename}`, name: body.filename };
      if (route === '/assistant/memory') return body.requires_confirmation ? { pending_approval: true, saved: [] } : { saved: ['fact'] };
      return { ok: true };
    },
    files: files || { list: async () => ({ files: [] }), read: async () => ({ text: 'file text' }) },
  });
  const sent = (route) => calls.bridge.filter(([r]) => r === route).map(([, b]) => b);
  return { agent, calls, db, sent, task: (id = 1) => agent.list(50).find((t) => t.id === id) };
}

test('finds the first complete JSON decision', () => {
  assert.equal(parseDecision('```json\n{"tool":"finish","args":{"answer":"a } b"}}\n```').args.answer, 'a } b');
  assert.equal(parseDecision('{"tool":"a","args":{}}\n{"tool":"b","args":{}}').tool, 'a');
  assert.equal(parseDecision('{oops} {"tool":"c"}').tool, 'c');
  assert.equal(parseDecision('no json'), null);
  assert.deepEqual(parseDecision('{"tool":"x","args":[1]}').args, {});
});

test('runs steps, passes results on, and delivers the answer once', async () => {
  const t = setup([say('search_uni_email', { query: 'subject:OS' }, 'Searching email'), say('finish', { answer: 'Due Friday' })], {
    n8n: () => [{ id: 'x1', subject: 'OS assignment' }],
  });
  t.agent.start({ goal: 'When is the OS assignment due?', channel_id: 'c' });
  await t.agent.idle();
  assert.equal(t.task().status, 'done');
  assert.match(t.calls.prompts[1], /<data-\w+>\n.*OS assignment/);
  const replies = t.sent('/discord/assistant-reply');
  assert.equal(replies.length, 1);
  assert.match(replies[0].reply, /Due Friday/);
  assert.equal(replies[0].from_files, true);
  await t.agent.retryDeliveries();
  assert.equal(t.sent('/discord/assistant-reply').length, 1);
});

test('step limit forces a finish', async () => {
  let n = 0;
  const t = setup([(p) => (/finish tool NOW/.test(p) ? say('finish', { answer: 'partial' }) : say('search_uni_email', { query: `q${(n += 1)}` }))]);
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.task().steps.length, 12);
  assert.equal(t.calls.n8n.length, 12);
  assert.equal(t.task().status, 'done');
});

test('at the limit, tools do not run even if the model insists', async () => {
  let n = 0;
  const t = setup([() => say('search_uni_email', { query: `q${(n += 1)}` })], { limits: { maxSteps: 2 } });
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.calls.n8n.length, 2);
  assert.equal(t.task().status, 'failed');
});

test('three failures in a row stop the task; a success resets the count', async () => {
  let n = 0;
  const bad = setup([() => say('search_uni_email', { query: `q${(n += 1)}` })], { n8n: () => { throw new Error('down'); } });
  bad.agent.start({ goal: 'g' });
  await bad.agent.idle();
  assert.equal(bad.calls.n8n.length, 3);
  assert.equal(bad.task().status, 'failed');

  const junk = setup(['junk', 'junk', say('list_tasks'), 'junk', 'junk', say('finish', { answer: 'ok' })]);
  junk.agent.start({ goal: 'g' });
  await junk.agent.idle();
  assert.equal(junk.task().status, 'done');
});

test('unknown tools, bad arguments and prototype names never run', async () => {
  const t = setup([say('constructor'), say('get_calendar', { from: '2026-02-30', to: '2026-03-01' }), say('finish', { answer: 'ok' })]);
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.calls.n8n.length, 0);
  assert.equal(t.task().status, 'done');
});

test('stop during a model call wins, and nothing runs or is delivered afterwards', async () => {
  let release;
  const t = setup([() => new Promise((r) => { release = r; })]);
  t.agent.start({ goal: 'g' });
  while (!release) await new Promise((r) => setImmediate(r));
  await t.agent.stop(1);
  release(say('create_tasks', { tasks: [{ title: 'late' }] }));
  await t.agent.idle();
  assert.equal(t.task().status, 'stopped');
  assert.equal(t.calls.n8n.length, 0);
  assert.equal(t.sent('/discord/assistant-reply').length, 0);
  await assert.rejects(t.agent.stop(1), /already stopped/);
});

test('stop in the middle of creating tasks stops the remaining ones', async () => {
  const t = setup([say('create_tasks', { tasks: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] })], {
    n8n: async () => { await t.agent.stop(1); return {}; },
  });
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.calls.n8n.length, 1);
  assert.equal(t.task().status, 'stopped');
});

test('more than 10 tasks in total needs approval, and repeats are refused', async () => {
  const batch = (p, n) => ({ tasks: Array.from({ length: n }, (_, i) => ({ title: `${p}${i}` })) });
  const t = setup([say('create_tasks', batch('a', 8)), say('create_tasks', batch('a', 8)), say('create_tasks', batch('b', 3)), say('finish', { answer: 'ok' })]);
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.calls.n8n.length, 8);
  const cards = t.sent('/discord/assistant-approve');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].action_type, 'create_batch_tasks');
  assert.equal(cards[0].payload.tasks.length, 3);
  assert.match(t.calls.prompts[2], /already did exactly this/);
});

test('sending email only ever posts an approval card, to one address', async () => {
  const mail = { subject: 's', body: 'b' };
  const t = setup([say('request_email_send', { ...mail, to: 'a@b.co, x@y.co' }), say('request_email_send', { ...mail, to: 'a@b.co' }), say('finish', { answer: 'ok' })]);
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.calls.n8n.length, 0);
  assert.deepEqual(t.sent('/discord/assistant-approve').map((c) => c.payload.to), ['a@b.co']);
  assert.match(t.calls.prompts[2], /NOT done yet/);
});

test('memory is saved directly only when nothing untrusted was read', async () => {
  const remember = say('remember', { fact: 'likes tea' });
  const clean = setup([remember, say('finish', { answer: 'ok' })]);
  clean.agent.start({ goal: 'g' });
  await clean.agent.idle();
  assert.equal(clean.sent('/assistant/memory')[0].requires_confirmation, false);

  const read = setup([say('read_uni_email', { id: 'x1' }), remember, say('finish', { answer: 'ok' })]);
  read.agent.start({ goal: 'g' });
  await read.agent.idle();
  assert.equal(read.sent('/assistant/memory')[0].requires_confirmation, true);

  const fromChat = setup([remember, say('finish', { answer: 'ok' })]);
  fromChat.agent.start({ goal: 'g', from_files: true });
  await fromChat.agent.idle();
  assert.equal(fromChat.sent('/assistant/memory')[0].requires_confirmation, true);
});

test('a question pauses the task, frees the queue, and the answer resumes it', async () => {
  const t = setup([say('ask_user', { question: 'Which course?' }), say('finish', { answer: 'second' }), say('finish', { answer: 'first' })]);
  t.agent.start({ goal: 'one' });
  await t.agent.idle();
  assert.equal(t.task().status, 'waiting');
  t.agent.start({ goal: 'two' });
  await t.agent.idle();
  assert.equal(t.task(2).status, 'done');
  await assert.rejects(t.agent.answer({ message_id: 'nope', text: 'x' }), { statusCode: 404 });
  const question = t.db.prepare('SELECT message_id AS q FROM agent_tasks WHERE id = 1').get().q;
  await t.agent.answer({ message_id: question, text: 'Operating Systems' });
  await t.agent.idle();
  assert.equal(t.task().status, 'done');
  assert.match(t.calls.prompts.at(-1), /The user answered: Operating Systems/);
  const shown = t.sent('/agent/progress').filter((b) => b.task.id === 1);
  assert.equal(shown.filter((b) => b.moved).length, 1);
  assert.equal(shown.at(-1).message_id, question); // progress continues on the question
  assert.equal(shown.at(-1).task.status, 'done');
});

test('the app can answer by task id, once, over HTTP, and see whole results', async () => {
  const long = 'x'.repeat(900);
  const t = setup([say('save_note', { filename: 'plan.md', content: 'text' }), say('ask_user', { question: 'Which course?' }), say('finish', { answer: long })]);
  t.agent.start({ goal: 'first' });
  await t.agent.idle();
  assert.equal(t.task().status, 'waiting');
  process.env.BRIDGE_SHARED_SECRET = 'test-secret';
  delete require.cache[require.resolve('./index.js')];
  const server = require('./index.js').createServer(t.agent);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (route, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Bridge-Secret': 'test-secret' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, ...(await res.json()) };
  };
  assert.equal((await call('/tasks/9/answer', { text: 'x' })).status, 404);
  assert.equal((await call('/tasks/1/answer', { text: ' ' })).status, 400);
  const both = await Promise.all([call('/tasks/1/answer', { text: 'OS' }), call('/tasks/1/answer', { text: 'DB' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  await t.agent.idle();
  assert.equal((await call('/tasks')).tasks[0].result.length < 400, true);
  const [task] = (await call('/tasks?full=1')).tasks;
  assert.equal(task.result, long);
  assert.equal(task.files[0].dir, 'research');
  assert.ok(task.created_at && task.updated_at);
  server.close();
  process.env.BRIDGE_SHARED_SECRET = 'test-secret';
});

test('running out of AI quota pauses, and Resume continues', async () => {
  const t = setup([Object.assign(new Error('limit'), { code: 'QUOTA' }), say('finish', { answer: 'ok' })]);
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.task().status, 'paused');
  await t.agent.resume(1);
  await t.agent.idle();
  assert.equal(t.task().status, 'done');
});

test('continues after a restart and warns about the interrupted step', async () => {
  const db = new DatabaseSync(':memory:');
  setup(['x'], { db });
  db.exec(`INSERT INTO agent_tasks (goal, status, created_at, updated_at) VALUES ('g','running','',''),('loops','running','','');
    UPDATE agent_tasks SET restarts = 2 WHERE id = 2;
    INSERT INTO agent_steps (task_id, tool, args_json, status, created_at) VALUES (1,'create_tasks','{}','running','')`);
  const t = setup([say('finish', { answer: 'ok' })], { db });
  await t.agent.recover();
  await t.agent.idle();
  assert.equal(t.task(1).status, 'done');
  assert.equal(t.task(2).status, 'failed');
  assert.match(t.calls.prompts[0], /may or may not have happened/);
});

test('an answer that could not be delivered is sent later', async () => {
  let down = true;
  const t = setup([say('finish', { answer: 'ok' })], { bridge: (r) => { if (down && r.startsWith('/discord')) throw new Error('offline'); } });
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.db.prepare('SELECT delivered FROM agent_tasks').get().delivered, 0);
  down = false;
  await Promise.all([t.agent.retryDeliveries(), t.agent.retryDeliveries()]);
  assert.equal(t.sent('/discord/assistant-reply').length, 2); // one failed, one sent
});

test('read-only mode refuses tools that change something', async () => {
  const t = setup([say('create_tasks', { tasks: [{ title: 'a' }] }), say('list_tasks'), say('finish', { answer: 'ok' })], { limits: { readOnly: true } });
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.deepEqual(t.calls.n8n.map(([name]) => name), ['list_tasks']);
  assert.doesNotMatch(t.calls.prompts[0], /create_tasks/);
});

test('huge results still fit in one prompt', async () => {
  let n = 0;
  const t = setup([(p) => (/finish tool NOW/.test(p) ? say('finish', { answer: 'ok' }) : say('read_file', { path: `f${(n += 1)}` }))], {
    files: { read: async () => 'ж'.repeat(20000) },
  });
  t.agent.start({ goal: 'g' });
  await t.agent.idle();
  assert.equal(t.task().status, 'done');
  assert.ok(Math.max(...t.calls.prompts.map((p) => Buffer.byteLength(p))) <= 90 * 1024);
});

test('files stay inside the workspace', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-files-'));
  const root = path.join(dir, 'ws');
  fs.mkdirSync(path.join(root, 'uploads'), { recursive: true });
  fs.writeFileSync(path.join(root, 'uploads', 'os.txt'), 'deadlock chapter');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  const files = createFiles(root, async (f) => fs.readFileSync(f, 'utf8'));
  assert.equal((await files.list('deadlock')).files[0].path, 'uploads/os.txt');
  assert.equal((await files.read('uploads/os.txt', 9)).text, 'chapter');
  for (const bad of ['../secret.txt', path.join(dir, 'secret.txt'), 'uploads', 'missing.txt']) await assert.rejects(files.read(bad, 0), /not found/);
  try {
    fs.symlinkSync(path.join(dir, 'secret.txt'), path.join(root, 'link.txt'));
    await assert.rejects(files.read('link.txt', 0), /not found/);
  } catch (err) {
    if (err.code !== 'EPERM') throw err; // Windows without symlink rights
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

// A stand-in for agy: logs each start, then answers one line at a time.
function fakeAgy(options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duet-agy-'));
  const fake = path.join(dir, 'agy.js');
  const log = path.join(dir, 'starts');
  fs.writeFileSync(log, '');
  fs.writeFileSync(fake, `require('fs').appendFileSync(${JSON.stringify(log)},process.pid+'\\n');
    const o=e=>console.log(JSON.stringify(e));let seen=0;setInterval(()=>{},1000);
    require('readline').createInterface({input:process.stdin}).on('line',l=>{const p=JSON.parse(l).message.content;seen++;
    const done=response=>o({event:'result',result:{status:'SUCCESS',response}});
    if(p==='ok')done(JSON.stringify({env:process.env.BRIDGE_SHARED_SECRET||'',args:process.argv.slice(2),seen,pid:process.pid}));
    if(p==='stream'){for(const t of ['a','b'])o({event:'step_update',step_update:{step_type:'agent_response',text_delta:t}});done('ab')}
    if(p==='tool'){o({event:'step_update',step_update:{step_type:'tool',tool_name:'run_command',state:'ACTIVE'}});setTimeout(done,300,'searched')}
    if(p==='quota'){console.error('RESOURCE_EXHAUSTED');process.exit(1)}});`);
  const pool = createPool({ bin: [process.execPath, fake], freeBytes: () => 8e9, ...options });
  return {
    pool,
    starts: () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number),
    async cleanup() {
      pool.close();
      await new Promise((r) => setTimeout(r, 300));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
const until = async (fn) => {
  for (let i = 0; i < 100 && !fn(); i += 1) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fn());
};
const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test('the agy call returns the reply, and ends on built-in tools, quota, stop and timeout', async () => {
  const { pool, cleanup } = fakeAgy();
  process.env.BRIDGE_SHARED_SECRET = 'do-not-leak';
  const ask = (p, extra = {}) => pool.askOnce(p, { model: 'm', effort: 'high', timeoutMs: 10000, ...extra });
  const ok = JSON.parse(await ask('ok'));
  assert.equal(ok.env, '');
  assert.ok(ok.args.includes('--settings') && ok.args.includes('--disable-slash-commands'));
  await assert.rejects(ask('tool'), { code: 'NATIVE_TOOL' });
  assert.equal(await ask('tool', { guarded: false }), 'searched');
  await assert.rejects(ask('quota'), { code: 'QUOTA' });
  await assert.rejects(ask('hang', { timeoutMs: 500 }), /no answer/);
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 200);
  await assert.rejects(ask('hang', { signal: abort.signal }), { code: 'STOPPED' });
  process.env.BRIDGE_SHARED_SECRET = 'test-secret';
  await cleanup();
});

test('a waiting process is used once, only for the same settings, and never mixes conversations', async () => {
  const { pool, starts, cleanup } = fakeAgy();
  const spec = { model: 'm', effort: 'low' };
  assert.equal(pool.warm(spec), true);
  pool.warm(spec);
  await until(() => starts().length === 1);
  const [first] = starts();
  const other = JSON.parse(await pool.askOnce('ok', { ...spec, guarded: false }));
  assert.notEqual(other.pid, first); // guarded and unguarded never share
  const a = JSON.parse(await pool.askOnce('ok', spec));
  const b = JSON.parse(await pool.askOnce('ok', spec));
  assert.equal(a.pid, first);
  assert.notEqual(b.pid, first);
  assert.deepEqual([a.seen, b.seen], [1, 1]);
  await until(() => !starts().some(alive));
  await cleanup();
});

test('a waiting process is ended when unused, skipped when memory is low, and replaced if it broke', async () => {
  const idle = fakeAgy({ idleMs: 600 });
  idle.pool.warm({ model: 'm' });
  await until(() => idle.starts().length === 1);
  await until(() => !idle.pool.waiting && !alive(idle.starts()[0]));
  await idle.cleanup();

  const low = fakeAgy({ freeBytes: () => 1e6 });
  assert.equal(low.pool.warm({ model: 'm' }), false);
  assert.equal(JSON.parse(await low.pool.askOnce('ok', { model: 'm' })).seen, 1);
  await low.cleanup();

  const broken = fakeAgy();
  broken.pool.warm({ model: 'm' });
  await until(() => broken.starts().length === 1);
  process.kill(broken.starts()[0], 'SIGKILL');
  assert.equal(JSON.parse(await broken.pool.askOnce('ok', { model: 'm' })).seen, 1);
  await broken.cleanup();
});

test('chat and task steps each keep their own waiting process', async () => {
  const { pool, starts, cleanup } = fakeAgy();
  const chat = { model: 'm', guarded: false };
  const step = { model: 'm' };
  for (let i = 0; i < 3; i += 1) [chat, step].forEach(pool.warm);
  await until(() => starts().length === 2);
  assert.equal(pool.waiting, 2);
  const used = [JSON.parse(await pool.askOnce('ok', chat)), JSON.parse(await pool.askOnce('ok', step))];
  assert.deepEqual(used.map((u) => u.args.includes('--settings')), [false, true]);
  assert.deepEqual(used.map((u) => u.pid).sort(), starts().sort());
  assert.equal(pool.waiting, 0);
  await cleanup();
});

test('a session keeps its conversation, streams text, and is over once stopped', async () => {
  const { pool, cleanup } = fakeAgy();
  const session = pool.open({ model: 'm' });
  const parts = [];
  assert.equal(await session.ask('stream', { onDelta: (t) => parts.push(t) }), 'ab');
  assert.deepEqual(parts, ['a', 'b']);
  assert.equal(JSON.parse(await session.ask('ok')).seen, 2);
  const abort = new AbortController();
  const asked = session.ask('hang', { signal: abort.signal });
  await assert.rejects(session.ask('ok'), /still answering/);
  abort.abort();
  await assert.rejects(asked, { code: 'STOPPED' });
  await assert.rejects(session.ask('ok'), { code: 'STOPPED' });
  assert.equal(session.closed, true);
  await cleanup();
});

test('/ask answers and gets the next process ready; /warm only gets one ready', async (t) => {
  const seen = [];
  const models = {
    askOnce: async (p, o) => { seen.push(['ask', p, o.model, o.guarded, o.timeoutMs]); if (p === 'bad') throw new Error('nope'); return 'hi'; },
    warm: (o) => { seen.push(['warm', o.model, o.guarded]); return true; },
  };
  const server = createServer({}, models);
  t.after(() => server.close());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const post = async (route, body, secret = process.env.BRIDGE_SHARED_SECRET) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST', headers: { 'X-Bridge-Secret': secret }, body: JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  assert.equal((await post('/ask', { prompt: 'x' }, 'wrong'))[0], 401);
  assert.deepEqual(await post('/ask', { prompt: 'x', model: 'm', timeout_sec: 240 }), [200, { ok: true, response: 'hi' }]);
  assert.deepEqual(await post('/ask', { prompt: 'bad' }), [502, { ok: false, error: 'nope' }]);
  assert.equal((await post('/ask', {}))[0], 400);
  assert.deepEqual(await post('/warm', { model: 'm' }), [200, { ok: true, warm: true }]);
  assert.deepEqual(seen.slice(0, 2), [['ask', 'x', 'm', false, 240000], ['warm', 'm', false]]);
});

test('the local API refuses calls without the secret', async () => {
  const server = createServer({ list: () => [] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
  assert.equal((await fetch(`${url}/tasks`)).status, 401);
  assert.equal((await fetch(`${url}/tasks`, { headers: { 'X-Bridge-Secret': '' } })).status, 401);
  server.close();
});
