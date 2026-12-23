'use strict';

// Notifications from Toad to the owner's own devices (Web Push, RFC 8291 and 8292), using only Node's crypto.
// Apple, Google or Mozilla deliver them, but the text is encrypted for the device, so they can't read it.

const crypto = require('node:crypto');
const fs = require('node:fs');

const b64 = (b) => Buffer.from(b).toString('base64url');
const PUSH_HOSTS = /^(?:[\w-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
// Notifications show plain text only.
const plain = (s) => String(s ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>\s-]+/gm, '').replace(/\*\*|__|`|~~/g, '');

function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint);
    return (
      url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.test(url.hostname) && sub.endpoint.length < 1024 &&
      Buffer.from(sub.keys.p256dh, 'base64url').length === 65 && Buffer.from(sub.keys.auth, 'base64url').length === 16
    );
  } catch {
    return false;
  }
}

const hkdf = (key, salt, info, length) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, length));

function encrypt(text, keys, { salt = crypto.randomBytes(16), privateKey } = {}) {
  const device = Buffer.from(keys.p256dh, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  if (privateKey) ecdh.setPrivateKey(privateKey);
  else ecdh.generateKeys();
  const own = ecdh.getPublicKey();
  const ikm = hkdf(ecdh.computeSecret(device), Buffer.from(keys.auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), device, own]), 32);
  const cipher = crypto.createCipheriv(
    'aes-128-gcm',
    hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
  );
  const size = Buffer.alloc(5);
  size.writeUInt32BE(4096, 0);
  size[4] = own.length;
  return Buffer.concat([salt, size, own, cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
}

function createPush({ file, now = Date.now, log = console, send = fetch }) {
  const data = { keys: null, subs: [], seen: null, held: [], ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}) };
  const save = () => {
    const tmp = `${file}.tmp`;
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  if (!data.keys) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { x, y } = publicKey.export({ format: 'jwk' });
    data.keys = { private: privateKey.export({ format: 'jwk' }), public: b64(Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')])) };
    save();
  }
  const signer = crypto.createPrivateKey({ key: data.keys.private, format: 'jwk' });

  function authorization(endpoint) {
    const part = (o) => b64(JSON.stringify(o));
    // The contact is required by the push services. It is a placeholder on purpose: no personal details.
    const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now() / 1000) + 12 * 3600, sub: 'mailto:toad@example.com' })}`;
    return `vapid t=${body}.${b64(crypto.sign('sha256', Buffer.from(body), { key: signer, dsaEncoding: 'ieee-p1363' }))}, k=${data.keys.public}`;
  }

  async function deliver(sub, note) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let status = 0;
      try {
        const res = await send(sub.endpoint, {
          method: 'POST',
          headers: { Authorization: authorization(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: note.urgent ? 'high' : 'normal' },
          body: encrypt(JSON.stringify(note), sub.keys),
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
        status = res.status;
        await res.arrayBuffer?.().catch(() => {});
      } catch {
        // No connection: tried again below.
      }
      if (status >= 200 && status < 300) return true;
      if (status === 404 || status === 410) {
        data.subs = data.subs.filter((s) => s.endpoint !== sub.endpoint);
        save();
        return false;
      }
      if (status && status !== 429 && status < 500) {
        log.warn(`[toad-app] a notification was refused (${status})`);
        return false;
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)).unref?.());
    }
    log.warn('[toad-app] a notification could not be delivered');
    return false;
  }

  return {
    data,
    save,
    publicKey: data.keys.public,
    has: (session) => data.subs.some((s) => s.session === session),
    subscribe(session, sub) {
      if (!validSubscription(sub)) return false;
      data.subs = data.subs.filter((s) => s.endpoint !== sub.endpoint && s.session !== session);
      data.subs.push({ session, endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: now() });
      data.subs = data.subs.slice(-10);
      save();
      return true;
    },
    // Notifications held overnight can quote the chat.
    forget() {
      Object.assign(data, { seen: null, held: [] });
      save();
    },
    unsubscribe(session) {
      data.subs = data.subs.filter((s) => s.session !== session);
      save();
    },
    async notify(note, wanted = () => true) {
      const clean = { ...note, title: clip(plain(note.title), 80), body: clip(plain(note.body), 220) };
      const sent = await Promise.all(data.subs.filter(wanted).map((s) => deliver(s, clean)));
      return sent.filter(Boolean).length;
    },
  };
}

function inQuietHours(range, at) {
  const m = String(range || '').match(/^(\d\d):(\d\d)-(\d\d):(\d\d)$/);
  if (!m) return false;
  const pkt = new Date(at + 5 * 3600 * 1000); // Pakistan has no daylight saving
  const t = pkt.getUTCHours() * 60 + pkt.getUTCMinutes();
  const from = m[1] * 60 + +m[2];
  const to = m[3] * 60 + +m[4];
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

// Compares what Toad has now with what was already seen, and returns what is worth telling the owner.
function findNews(seen, { bridge, agent }) {
  const next = seen ? { ...seen } : { message: 0, approvals: [], tasks: {} };
  const news = [];
  if (bridge) {
    let from = '';
    for (const m of bridge.messages || []) {
      if (m.role === 'user') from = m.via;
      if (seen && m.id > seen.message && m.role !== 'user') {
        // Replies to something typed in Discord show up there. A finished call needs no announcement.
        if (m.kind === 'notice' ? m.via !== 'app' : from === 'app') news.push({ kind: 'message', title: m.title || 'Toad', body: m.text, tag: `m${m.id}`, open: 'chat' });
      }
      next.message = Math.max(next.message, m.id);
    }
    const waiting = (bridge.approvals || []).filter((a) => a.status === 'pending');
    if (seen) for (const a of waiting) if (!seen.approvals.includes(a.id)) news.push({ kind: 'ask', title: 'Toad needs your OK', body: a.title, tag: `a${a.id}`, open: `a${a.id}`, urgent: true });
    next.approvals = waiting.map((a) => a.id);
  }
  if (agent) {
    next.tasks = {};
    for (const t of agent.tasks || []) {
      const mark = `${t.status}${t.status === 'waiting' ? `:${clip(t.question, 60)}` : ''}`;
      next.tasks[t.id] = mark;
      if (!seen || seen.tasks[t.id] === mark) continue;
      const about = { tag: `g${t.id}`, open: `g${t.id}` };
      if (t.status === 'waiting') news.push({ kind: 'ask', title: 'Toad has a question', body: t.question || t.goal, urgent: true, ...about });
      if (t.status === 'done') news.push({ kind: 'done', title: `Done: ${clip(t.goal, 60)}`, body: t.result || '', ...about });
      if (t.status === 'failed') news.push({ kind: 'done', title: `Didn’t finish: ${clip(t.goal, 50)}`, body: t.question || t.result || '', ...about });
    }
  }
  return { next, news };
}

// `active(session)` says whether that device is showing the app right now, so it needs no notification.
function createNotifier({ push, load, active, awake = () => false, now = Date.now, log = console }) {
  let running = false;
  async function check() {
    if (running || !push.data.subs.length) {
      if (!push.data.subs.length) push.data.seen = null; // start fresh when notifications are turned on again
      return;
    }
    running = true;
    try {
      const state = await load();
      const before = JSON.stringify([push.data.seen, push.data.held]);
      const { next, news } = findNews(push.data.seen, state);
      push.data.seen = next;
      const quiet = inQuietHours(state.bridge?.memory?.settings?.quiet_hours, now()) && !awake();
      const go = [];
      // Chat messages always go out: they answer the owner, or the bridge already decided they can't wait.
      for (const n of news) (quiet && n.kind !== 'message' ? push.data.held : go).push(n);
      if (!quiet && state.bridge && push.data.held.length) {
        const { held } = push.data;
        push.data.held = [];
        if (held.length <= 2) go.push(...held);
        else go.push({ title: `${held.length} updates from the night`, body: held.map((n) => n.title).join(' · '), tag: 'night', open: 'tasks' });
      }
      push.data.held = push.data.held.slice(-30);
      if (JSON.stringify([push.data.seen, push.data.held]) !== before) push.save(); // before sending, so a restart can't repeat it
      const badge = next.approvals.length + Object.values(next.tasks).filter((s) => s.startsWith('waiting')).length;
      for (const n of go) await push.notify({ title: n.title, body: n.body, tag: n.tag, open: n.open, urgent: Boolean(n.urgent), badge }, (s) => !active(s.session));
    } catch (err) {
      log.warn(`[toad-app] checking for news failed: ${err.message}`);
    } finally {
      running = false;
    }
  }
  return { check };
}

module.exports = { createPush, createNotifier, encrypt, findNews, inQuietHours, validSubscription };
