'use strict';

// Keeps an agy process started and waiting, because starting it takes about 6 s and 290 MB on the phone.
// Every process serves one caller only and is then ended, so conversations never mix.
// With nobody using it, the waiting process is ended and the memory is freed.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

// agy has its own terminal, file and web tools. Without rules it reads any file on the phone.
// These rules block files and commands. They can't block web search, so every session also watches
// which built-in tools are used and ends if one isn't allowed: 'none' allows nothing, 'search' only web search.
const DENY_SETTINGS = JSON.stringify({
  permissions: { deny: ['read_file(*)', 'write_file(*)', 'read_url(*)', 'command(*)', 'mcp(*)'] },
});
const ALLOWED = { none: ['finish'], search: ['finish', 'search_web'] };
const QUOTA_RE = /quota|rate.?limit|usage limit|limit reached|RESOURCE_EXHAUSTED|\b429\b/i;
const coded = (message, code) => Object.assign(new Error(message), { code });

function startSession({ bin, model, effort, tools }) {
  const cwd = path.join(os.tmpdir(), 'duet-agent-empty');
  fs.mkdirSync(cwd, { recursive: true });
  const args = ['--print=', '--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--settings', DENY_SETTINGS];
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  const child = spawn(bin[0], [...bin.slice(1), ...args], {
    cwd,
    detached: process.platform !== 'win32', // own group, so helpers are ended with it
    stdio: ['pipe', 'pipe', 'pipe'],
    // Only what agy needs: no bot tokens or secrets.
    env: { HOME: process.env.HOME || '/root', PATH: process.env.PATH, TZ: 'Asia/Karachi', LANG: 'C.UTF-8' },
  });
  let turn = null; // the question being answered: { onDelta, done(err, text) }
  let dead = null; // why the process can't be used any more
  let buffer = '';
  let stderr = '';

  function end(err) {
    if (dead) return;
    dead = err;
    try {
      if (process.platform === 'win32') child.kill('SIGKILL');
      else process.kill(-child.pid, 'SIGKILL');
    } catch {
      // already gone
    }
    turn?.done(err);
  }
  function failure(result, fallback) {
    const detail = `${result?.error ? JSON.stringify(result.error) : ''} ${result?.status || ''} ${stderr}`.trim();
    return QUOTA_RE.test(detail) ? coded('AI usage limit reached', 'QUOTA') : new Error(detail.slice(0, 300) || fallback);
  }
  function onLine(line) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    const step = event.step_update;
    if (step?.step_type === 'tool' && !ALLOWED[tools].includes(step.tool_name)) {
      return end(coded(`you tried to use the built-in tool "${step.tool_name}"`, 'NATIVE_TOOL'));
    }
    if (step?.step_type === 'agent_response' && step.text_delta) turn?.onDelta?.(step.text_delta);
    if (!event.result) return;
    if (event.result.status === 'SUCCESS' && String(event.result.response || '').trim()) turn?.done(null, event.result.response);
    else end(failure(event.result, 'agy gave no answer'));
  }

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while (!dead && (nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      onLine(line);
    }
    if (buffer.length > 2_000_000) end(new Error('the reply was too large'));
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  child.stdin.on('error', () => {}); // "close" reports it
  child.on('error', end);
  child.on('close', (code) => end(failure(null, `agy exited with code ${code}`)));

  return {
    startedAt: Date.now(),
    get closed() { return Boolean(dead); },
    // One question at a time. Stopping or running out of time ends the process: open a new session after that.
    ask(text, { onDelta, signal, timeoutMs = 150000 } = {}) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) end(coded('Stopped', 'STOPPED'));
        if (dead) return reject(dead);
        if (turn) return reject(new Error('This session is still answering'));
        const onAbort = () => end(coded('Stopped', 'STOPPED'));
        const timer = setTimeout(() => end(coded(`no answer within ${Math.round(timeoutMs / 1000)}s`, 'TIMEOUT')), timeoutMs);
        turn = {
          onDelta,
          done(err, value) {
            turn = null;
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            if (err) reject(err);
            else resolve(value);
          },
        };
        signal?.addEventListener('abort', onAbort);
        child.stdin.write(`${JSON.stringify({ event: 'user', message: { role: 'user', content: text } })}\n`);
      });
    },
    close: () => end(new Error('The session was closed')),
  };
}

function createPool({
  bin = [process.env.AGY_BIN || '/root/.local/bin/agy'],
  idleMs = 2 * 60 * 1000, // unused this long: end it and free the memory
  maxAgeMs = 20 * 60 * 1000, // replace a waiting process this old, before its login goes stale
  minFreeBytes = 700 * 1024 * 1024,
  freeBytes = os.freemem,
  allowed = () => true, // false: never keep one waiting ("Save memory" in the app)
} = {}) {
  // One slot for chat and one for task steps, so an open app and a running task don't evict each other.
  const spares = new Map(); // tools -> { key, session, timer }
  const clean = ({ model, effort, tools } = {}) => ({
    model: /^[a-zA-Z0-9._-]{1,80}$/.test(model || '') ? model : '',
    effort: /^(none|low|medium|high|xhigh|max)$/.test(effort || '') ? effort : '',
    tools: tools === 'search' ? 'search' : 'none',
  });
  function drop(tools) {
    const spare = spares.get(tools);
    if (!spare) return;
    spares.delete(tools);
    clearTimeout(spare.timer);
    spare.session.close();
  }
  function usable(spec) {
    const spare = spares.get(spec.tools);
    const ok = spare && spare.key === JSON.stringify(spec) && !spare.session.closed && Date.now() - spare.session.startedAt < maxAgeMs;
    return ok ? spare : null;
  }

  // Get one process ready for the next caller. Calling it again keeps the waiting one for longer.
  function warm(options) {
    const spec = clean(options);
    if (!allowed()) {
      drop(spec.tools);
      return false;
    }
    let spare = usable(spec);
    if (!spare) {
      drop(spec.tools);
      if (freeBytes() < minFreeBytes) return false;
      spare = { key: JSON.stringify(spec), session: startSession({ bin, ...spec }), timer: null };
      spares.set(spec.tools, spare);
    }
    clearTimeout(spare.timer);
    spare.timer = setTimeout(drop, idleMs, spec.tools);
    spare.timer.unref();
    return true;
  }
  function open(options) {
    const spec = clean(options);
    const spare = usable(spec);
    if (!spare) return startSession({ bin, ...spec });
    clearTimeout(spare.timer);
    spares.delete(spec.tools);
    return spare.session;
  }
  // One question in a process of its own.
  async function askOnce(text, options = {}) {
    const wasWaiting = Boolean(usable(clean(options)));
    const session = open(options);
    try {
      return await session.ask(text, options);
    } catch (err) {
      // A process that broke while waiting shouldn't cost the user their answer.
      if (!wasWaiting || err.code) throw err;
      const fresh = startSession({ bin, ...clean(options) });
      try {
        return await fresh.ask(text, options);
      } finally {
        fresh.close();
      }
    } finally {
      session.close();
    }
  }
  return {
    warm,
    open,
    askOnce,
    close: () => [...spares.keys()].forEach(drop),
    get waiting() { return [...spares.values()].filter((s) => !s.session.closed).length; },
  };
}

module.exports = { createPool };
