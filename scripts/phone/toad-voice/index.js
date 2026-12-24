'use strict';

// Toad's voice service. Only toad-app talks to it, on this phone, after checking the caller's login.
// The connection can drop and come back: both sides number what they send and repeat what was missed.

const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { createCall } = require('./call.js');

const KEEP_MS = 90 * 1000; // how long a call waits for a lost connection
const MAX_NOTE = 16000 * 2 * 305;
const FREE_MS = 3 * 60 * 1000; // after the last call, exit so the speech models' memory is freed

const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(b);
  return y.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

// One caller's line: what was sent but not confirmed yet, and which audio has already arrived.
function createLine() {
  let socket = null;
  let seq = 0;
  let unconfirmed = []; // { seq, data }
  let heard = 0; // last audio frame received
  const put = (data) => {
    if (socket?.readyState === 1) socket.send(data);
  };
  return {
    get socket() { return socket; },
    get heard() { return heard; },
    event(body) {
      seq += 1;
      const data = JSON.stringify({ q: seq, ...body });
      unconfirmed.push({ seq, data });
      put(data);
    },
    // [seq u32][reply u32][16-bit audio], at most half a second each so pings aren't stuck behind it.
    audio(reply, pcm, rate) {
      const part = Math.floor(rate / 2);
      for (let i = 0; i < pcm.length; i += part) {
        const piece = pcm.subarray(i, i + part);
        seq += 1;
        const data = Buffer.alloc(8 + piece.length * 2);
        data.writeUInt32LE(seq, 0);
        data.writeUInt32LE(reply, 4);
        Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength).copy(data, 8);
        unconfirmed.push({ seq, data });
        put(data);
      }
    },
    confirm(n) {
      unconfirmed = unconfirmed.filter((x) => x.seq > n);
    },
    // Returns the audio if it is new. Repeated frames after a reconnect are skipped.
    receive(data) {
      if (data.length < 6 || data.length > 65536 || data.length % 2) return null;
      const n = data.readUInt32LE(0);
      if (n <= heard) return null;
      heard = n;
      const samples = new Float32Array((data.length - 4) / 2);
      for (let i = 0; i < samples.length; i += 1) samples[i] = data.readInt16LE(4 + i * 2) / 32768;
      return samples;
    },
    attach(ws, from) {
      const old = socket;
      socket = ws;
      if (old && old !== ws) old.close(4001, 'moved');
      this.confirm(from);
      unconfirmed.forEach((x) => put(x.data));
    },
    detach(ws) {
      if (socket !== ws) return false;
      socket = null;
      return true;
    },
  };
}

function createVoice({ secret, engine, createBrainFor, saveCall, WebSocketServer, onIdle = () => {}, onWarm = () => {}, keepMs = KEEP_MS, freeMs = FREE_MS, callOptions, log = console }) {
  if (!secret) throw new Error('BRIDGE_SHARED_SECRET is required');
  let current = null; // one call at a time: { call, line, lost }
  let idleTimer = null;
  let prepared = null; // { brain, at }: a conversation that has already read what Toad knows
  const aheadMs = 12 * 60 * 1000;
  function prepare() {
    if (current || (prepared?.brain.usable && Date.now() - prepared.at < aheadMs)) return;
    prepared?.brain.close();
    prepared = { brain: createBrainFor(() => []), at: Date.now() };
    prepared.brain.open().catch(() => {});
  }
  const wait = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (current || writing) return;
      prepared?.brain.close();
      prepared = null;
      onIdle();
    }, freeMs);
    idleTimer.unref?.();
  };

  // A voice message: a 16-bit, 16 kHz recording of up to five minutes -> its words. Nothing is stored.
  let writing = 0;
  async function write(req, res) {
    const answer = (status, body) => {
      if (res.headersSent) return;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    clearTimeout(idleTimer);
    writing += 1;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_NOTE) return answer(413, { ok: false });
        chunks.push(chunk);
      }
      if (size < 2 || size % 2) return answer(400, { ok: false });
      const all = Buffer.concat(chunks);
      const pcm = new Int16Array(all.buffer.slice(all.byteOffset, all.byteOffset + size));
      return answer(200, { ok: true, text: await engine.write(pcm) });
    } catch (err) {
      log.warn(`[toad-voice] a voice message could not be written down: ${err.message}`);
      return answer(500, { ok: false });
    } finally {
      writing -= 1;
      if (!current) wait();
    }
  }

  const server = http.createServer((req, res) => {
    // A call or a voice message is about to start. Speech takes about 700 MB and six seconds to load, so it isn't loaded
    // just because the app is open. A voice message needs no assistant, which would be another 290 MB.
    if (req.method === 'POST' && ['/warm', '/warm?for=note'].includes(req.url) && same(req.headers['x-bridge-secret'], secret)) {
      onWarm();
      if (!current) wait();
      if (req.url === '/warm') prepare();
      res.writeHead(202, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }
    if (req.method === 'POST' && req.url === '/transcribe' && same(req.headers['x-bridge-secret'], secret)) return write(req, res);
    const ok = req.method === 'GET' && req.url === '/healthz';
    res.writeHead(ok ? 200 : 404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(ok ? { ok: true, call: Boolean(current), loaded: engine.loaded } : { ok: false }));
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    if (req.url !== '/call' || !same(req.headers['x-bridge-secret'], secret)) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    return wss.handleUpgrade(req, socket, head, connected);
  });

  function open(voice) {
    const line = createLine();
    let call = null;
    const turns = () => call?.turns || [];
    const ready = prepared?.brain.usable ? prepared.brain : null;
    if (!ready) prepared?.brain.close();
    prepared = null;
    const brain = ready || createBrainFor(turns);
    ready?.begin(turns);
    call = createCall({
      id: crypto.randomUUID(),
      engine,
      brain,
      voice,
      options: callOptions,
      log,
      emit: (event) => line.event(event),
      sendAudio: (reply, pcm) => line.audio(reply, pcm, engine.rate),
      onEnd(record) {
        clearTimeout(entry.lost);
        if (current === entry) current = null;
        wait();
        // Give the last events a moment to go out.
        setTimeout(() => line.socket?.close(4000, 'ended'), 400);
        log.log(`[toad-voice] call ended after ${record.seconds}s (${record.reason})`);
        const started = new Date(record.startedAt).toISOString();
        const save = (body) => saveCall(body).catch(() => new Promise((r) => setTimeout(r, 5000)).then(() => saveCall(body))).catch((err) => log.warn(`[toad-voice] the call could not be saved: ${err.message}`));
        const spoke = record.turns.some((t) => t.role === 'user');
        const saved = spoke ? save({ started_at: started, seconds: record.seconds, turns: record.turns, more: Boolean(record.after) }) : Promise.resolve();
        // They hung up before the last answer was finished. It follows as soon as it's there.
        record.after?.then(async (turns) => {
          await saved;
          if (turns.length) await save({ started_at: started, seconds: record.seconds, turns, after: true });
          else if (spoke) await save({ turns: [], after: true });
          if (!current) wait();
        });
      },
    });
    const entry = { call, line, lost: null };
    clearTimeout(idleTimer);
    engine.load().catch((err) => {
      log.error(`[toad-voice] speech models failed to load: ${err.message}`);
      call.end('speech is not working');
      onIdle();
    });
    brain.open().catch((err) => log.warn(`[toad-voice] slow start: ${err.message}`));
    return entry;
  }

  function connected(ws) {
    let entry = null;
    ws.isAlive = true;
    const late = setTimeout(() => ws.close(4002, 'no hello'), 10000);
    ws.on('error', () => {});
    ws.on('close', () => {
      clearTimeout(late);
      if (!entry || !entry.line.detach(ws) || entry.call.ended) return;
      const { call } = entry;
      clearTimeout(entry.lost);
      entry.lost = setTimeout(() => call.end('the connection was lost'), keepMs);
    });
    ws.on('message', (data, binary) => {
      if (binary) {
        const samples = entry && !entry.call.ended && entry.line.receive(data);
        if (samples) entry.call.hear(samples);
        return;
      }
      let m;
      try {
        m = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello' && !entry) {
        clearTimeout(late);
        const resumed = m.call && current?.call.id === m.call;
        // A call that is over isn't quietly replaced by a new one that listens.
        if (m.call && !resumed) {
          ws.send(JSON.stringify({ t: 'end', reason: 'the call is over' }));
          return ws.close(4000, 'ended');
        }
        if (!resumed) {
          current?.call.end('answered somewhere else');
          current = open(Number.isInteger(m.voice) && m.voice >= 0 && m.voice < 10 ? m.voice : 0);
        }
        entry = current;
        clearTimeout(entry.lost);
        ws.send(JSON.stringify({ t: 'ready', call: entry.call.id, heard: entry.line.heard, rate: engine.rate, resumed: Boolean(resumed) }));
        entry.line.attach(ws, resumed && Number.isInteger(m.q) ? m.q : 0);
        if (!resumed) entry.call.start();
        return undefined;
      }
      if (!entry || entry.line.socket !== ws) return undefined;
      const { call, line } = entry;
      if (m.t === 'ping') {
        line.confirm(Number(m.q) || 0);
        if (m.r) call.played(m.r, m.at, false);
        return ws.send(JSON.stringify({ t: 'pong', n: m.n, heard: line.heard }));
      }
      if (m.t === 'played') return call.played(m.r, m.at, Boolean(m.done));
      if (m.t === 'mute') return call.mute(m.on);
      if (m.t === 'view') return call.view(m.file);
      if (m.t === 'hush') return call.hush();
      if (m.t === 'bye') return call.end('hung up');
      return undefined;
    });
  }

  return {
    server,
    get call() { return current?.call || null; },
    stop() {
      clearTimeout(idleTimer);
      prepared?.brain.close();
      prepared = null;
      current?.call.end('Toad is restarting');
      wss.clients.forEach((ws) => ws.terminate());
      return new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      });
    },
  };
}

module.exports = { createVoice, createLine };

if (require.main === module) {
  const { WebSocketServer } = require('ws');
  const { createEngine } = require('./engine.js');
  const { createBrain, createServices } = require('./brain.js');
  const { createPool } = require(process.env.WARM_AGY || path.join(__dirname, '../duet-agent/warm-agy.js'));
  const env = process.env;
  const secret = env.BRIDGE_SHARED_SECRET || '';
  const services = createServices({
    bridgeUrl: env.BRIDGE_URL || 'http://127.0.0.1:3456',
    agentUrl: env.AGENT_URL || 'http://127.0.0.1:3457',
    n8nUrl: env.N8N_URL || 'http://127.0.0.1:5678',
    secret,
  });
  // This service is kept on the two fast cores for speech. The assistant gets the others.
  const agy = env.AGY_BIN || '/root/.local/bin/agy';
  const pool = createPool({ bin: process.platform === 'linux' ? ['taskset', '-c', env.AGY_CORES || '0-5', agy] : [agy] });
  const engine = createEngine({ modelDir: env.VOICE_MODELS || path.join(__dirname, 'models'), cacheDir: path.join(__dirname, 'phrases') });
  const talker = { model: env.VOICE_MODEL || 'gemini-4-hydrogen-low', effort: env.VOICE_EFFORT || 'low' };
  const voice = createVoice({
    secret,
    WebSocketServer,
    engine,
    createBrainFor: (getTurns) => createBrain({ pool, services, getTurns, ...talker }),
    onWarm() {
      if (os.freemem() > 1200 * 1024 * 1024) engine.load().catch((err) => console.warn(`[toad-voice] models: ${err.message}`));
    },
    saveCall: services.saveCall,
    // pm2 starts it again straight away, small and with no models loaded.
    onIdle: () => { pool.close(); process.exit(0); },
  });
  voice.server.listen(Number(env.VOICE_PORT || 3459), '127.0.0.1', () => console.log('[toad-voice] ready'));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => voice.stop().then(() => { pool.close(); process.exit(0); }));
}
