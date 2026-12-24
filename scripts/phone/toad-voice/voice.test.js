'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createCall, FRAME, RATE } = require('./call.js');
const { createSplitter, judge, pronounce, resembles, sounds, toSpeech } = require('./text.js');
const { createLine, createVoice } = require('./index.js');
const { createBrain, createServices, buildPrompt } = require('./brain.js');
const { pieces, toPcm } = require('./engine.js');

const quiet = { log() {}, warn() {}, error() {} };
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const until = async (fn, what = 'something') => {
  for (let i = 0; i < 400; i += 1) {
    if (fn()) return;
    await sleep(5);
  }
  assert.fail(`timed out waiting for ${what}`);
};

/* ── A fake phone line ──
   Speech is a run of samples whose value names the phrase, so "transcribing" is looking it up. */
const PHRASE = [];
const code = (text) => {
  if (!PHRASE.includes(text)) PHRASE.push(text);
  return (PHRASE.indexOf(text) + 1) / 1000;
};
const audio = (length, value = 0) => new Float32Array(Math.round((length / 1000) * RATE)).fill(value);

function fakeEngine({ slow = 0, sayMs = 1000 } = {}) {
  const engine = {
    rate: 1000,
    loaded: true,
    spoken: [],
    load: async () => {},
    createVad: () => ({ push: (f) => f[FRAME >> 1] !== 0 }),
    async transcribe(samples) {
      await sleep(slow);
      const seen = [];
      for (const v of samples) if (v && seen.at(-1) !== v) seen.push(v);
      return seen.map((v) => PHRASE[Math.round(v * 1000) - 1]).join(' ');
    },
    async speak(text) {
      engine.spoken.push(text);
      return new Int16Array(typeof sayMs === 'function' ? sayMs(text) : sayMs).fill(1);
    },
  };
  return engine;
}

function dial({ answers = {}, engine = fakeEngine(), options = {}, brain: more = {} } = {}) {
  const events = [];
  const asked = [];
  const tasks = [];
  const sent = [];
  let record = null;
  const brain = {
    open: async () => {},
    async ask(text, { note, onDelta }) {
      asked.push({ text, note });
      const a = answers[text] ?? 'Okay then.';
      if (a instanceof Error) throw a;
      if (typeof a === 'function') return a(onDelta);
      for (const part of [].concat(a)) onDelta(part);
      return [].concat(a).join('');
    },
    startTask: async (goal) => { tasks.push(goal); },
    close() { brain.closed = true; },
    ...more,
  };
  const call = createCall({
    id: 'c1', engine, brain, log: quiet,
    options: { fillerMs: 60000, drainMs: 60000, ...options },
    emit: (e) => events.push(e),
    sendAudio: (r, pcm) => sent.push({ r, n: pcm.length }),
    onEnd: (r) => { record = r; },
  });
  const say = (text, length = 700, after = 1600) => { call.hear(audio(length, code(text))); call.hear(audio(after)); };
  const of = (t) => events.filter((e) => e.t === t);
  // The caller's device plays everything Toad has said.
  let played = 0;
  const listen = async () => {
    await until(() => (of('said').at(-1)?.r || 0) > played, 'the end of a reply');
    played = of('said').at(-1).r;
    call.played(played, 1e9, true);
  };
  return { call, brain, engine, events, asked, tasks, sent, say, of, listen, get record() { return record; } };
}
const ready = async (options) => {
  const p = dial(options);
  p.call.start();
  await p.listen();
  assert.equal(p.call.state, 'listen');
  return p;
};

test('a normal exchange: greeting, question, answer spoken sentence by sentence', async () => {
  const p = await ready({ answers: { 'What is on today?': ['You have two ', 'things today. The first is', ' at 09:30.'] } });
  p.say('What is on today?');
  await p.listen();
  assert.deepEqual(p.engine.spoken.slice(1), ['You have two things today.', 'The first is at nine thirty AM.']);
  assert.deepEqual(p.call.turns.map((t) => t.role), ['assistant', 'user', 'assistant']);
  assert.equal(p.call.state, 'listen');
});

test('a pause in the middle of a thought does not cut the caller off', async () => {
  const p = await ready();
  p.call.hear(audio(700, code('Remind me to email Sam and')));
  for (let i = 0; i < 12; i += 1) { p.call.hear(audio(96)); await sleep(2); } // 1.15 s of quiet
  assert.equal(p.asked.length, 0);
  p.say('tell them I am late.');
  await until(() => p.asked.length, 'the question');
  assert.equal(p.asked[0].text, 'Remind me to email Sam and tell them I am late.');
  assert.equal(p.asked.length, 1);
});

test('a finished sentence is answered sooner than an unfinished one', async () => {
  const wait = async (text) => {
    const p = await ready();
    p.call.hear(audio(700, code(text)));
    let t = 0;
    while (!p.asked.length && t < 3000) { p.call.hear(audio(32)); t += 32; await sleep(2); }
    return t;
  };
  assert.ok(await wait('What time is it?') < 620);
  assert.ok(await wait('Can you find the') >= 1400);
});

test('coughs, clicks and silence never become a turn', async () => {
  const p = await ready();
  p.call.hear(audio(60, code('x')));
  p.call.hear(audio(2000));
  p.call.hear(audio(110, code('Yes please.')));
  p.call.hear(audio(2000));
  p.say('', 500);
  await sleep(40);
  assert.equal(p.asked.length, 0);
  assert.equal(p.call.state, 'listen');
});

test('talking over Toad stops it, and the next answer knows how much was heard', async () => {
  const p = await ready({ answers: { 'Tell me about today.': 'First you have a lecture at the library. Then you have lunch with Sam.' } });
  p.say('Tell me about today.');
  await until(() => p.of('say').length === 3, 'two sentences');
  const { r } = p.of('say').at(-1);
  p.call.played(r, 1000, false);
  p.say('Actually, skip that and call it a day.', 900);
  await until(() => p.asked.length === 2, 'the second question');
  assert.equal(p.of('duck')[0].on, true);
  assert.equal(p.of('stop')[0].r, r);
  assert.match(p.asked[1].note, /First you have a lecture at the library\./);
  assert.doesNotMatch(p.asked[1].note, /lunch/);
  assert.equal(p.call.turns[2].text, 'First you have a lecture at the library.…');
});

test('it stops while the caller is still talking, not after', async () => {
  const p = await ready({ answers: { 'Go.': 'This is a long answer about many things.' } });
  p.say('Go.');
  await until(() => p.of('say').length === 2, 'the answer');
  for (let i = 0; i < 30 && !p.of('stop').length; i += 1) { p.call.hear(audio(32, code('No, I meant the other one.'))); await sleep(2); }
  assert.equal(p.of('stop').length, 1);
  assert.equal(p.asked.length, 1);
});

test('"mm-hm", a cough or Toad\'s own echo does not stop it', async () => {
  const answer = 'Your lab report is due on Friday at noon.';
  const p = await ready({ answers: { 'When is it due?': answer } });
  p.say('When is it due?');
  await until(() => p.of('said').length === 2, 'the answer');
  p.say('Mhm.', 400);
  p.say('lab report is due on Friday', 900);
  p.say('', 400);
  await until(() => p.of('duck').filter((d) => !d.on).length === 3, 'full volume again');
  assert.equal(p.of('stop').length, 0);
  assert.equal(p.asked.length, 1);
});

test('"stop" makes Toad stop and wait, without answering it', async () => {
  const p = await ready({ answers: { 'Read it out.': 'Chapter one. It was a dark night. The rain fell.' } });
  p.say('Read it out.');
  await until(() => p.of('say').length > 2, 'the reading');
  p.say('Stop, stop.', 500);
  await until(() => p.of('stop').length, 'the stop');
  await sleep(30);
  assert.equal(p.asked.length, 1);
  assert.equal(p.call.state, 'listen');
});

test('a longer "stop" is not mistaken for a question', async () => {
  const p = await ready({ answers: { 'Read it out.': 'Chapter one. It was a dark night. The rain fell.' } });
  p.say('Read it out.');
  await until(() => p.of('say').length > 2, 'the reading');
  for (let i = 0; i < 30; i += 1) { p.call.hear(audio(32, code('Okay stop, stop please.'))); await sleep(2); }
  assert.equal(p.of('stop').length, 1);
  p.call.hear(audio(1600));
  await until(() => p.of('you').length === 2, 'the words');
  await sleep(20);
  assert.equal(p.asked.length, 1);
});

test('"yes" over the end of a question is an answer, but earlier it is only listening', async () => {
  const p = await ready({ answers: { 'Hi there.': 'I found the email. Should I reply to it?' } });
  p.say('Hi there.');
  await until(() => p.of('said').length === 2, 'the question');
  const { r } = p.of('said')[1];
  p.call.played(r, 200, false);
  p.say('Yeah.', 300);
  await until(() => p.of('duck').some((d) => !d.on), 'full volume again');
  assert.equal(p.asked.length, 1);
  p.call.played(r, 1700, false);
  p.say('Yes.', 300);
  await until(() => p.asked.length === 2, 'the answer');
  assert.equal(p.asked[1].text, 'Yes.');
});

test('adding something before the answer starts gives one combined answer', async () => {
  let release;
  const p = await ready({ answers: { 'Find me a cafe.': (d) => new Promise((r) => { release = () => { d('There is one nearby.'); r(''); }; }) } });
  p.say('Find me a cafe.');
  await until(() => release, 'the first question');
  p.say('One with wifi.');
  p.say('And near the station.');
  await until(() => p.of('you').length === 3, 'all three');
  release();
  await p.listen();
  assert.deepEqual(p.asked.map((a) => a.text), ['Find me a cafe.', 'One with wifi. And near the station.']);
  assert.ok(!p.engine.spoken.includes('There is one nearby.'));
});

test('work is handed over as a task and the note is never read out', async () => {
  const p = await ready({ answers: { 'Check my email.': ['On it. [', '[task: Check email for anything ', 'urgent]', ']'] } });
  p.say('Check my email.');
  await p.listen();
  assert.deepEqual(p.tasks, ['Check email for anything urgent']);
  assert.ok(p.engine.spoken.every((s) => !/task|\[|\]/.test(s)));
  assert.equal(p.of('task').length, 1);
});

test('saying goodbye ends the call once the goodbye has been heard', async () => {
  const p = await ready({ answers: { 'Bye.': 'Bye! [[end]]' } });
  p.say('Bye.');
  await until(() => p.of('said').length === 2, 'the goodbye');
  assert.equal(p.call.ended, false);
  await p.listen();
  assert.equal(p.call.ended, true);
  assert.equal(p.record.reason, 'said goodbye');
  assert.equal(p.brain.closed, true);
});

test('a failed answer is admitted out loud and the call goes on', async () => {
  const p = await ready({ answers: { 'One.': new Error('down'), 'Two.': Object.assign(new Error('x'), { code: 'QUOTA' }) } });
  p.say('One.');
  await p.listen();
  assert.match(p.engine.spoken.at(-1), /say that again/);
  p.say('Two.');
  await p.listen();
  assert.match(p.engine.spoken.at(-1), /usage limit/);
  p.say('Three.');
  await p.listen();
  assert.equal(p.engine.spoken.at(-1), 'Okay then.');
});

test('a sentence that cannot be spoken is skipped, not the whole answer', async () => {
  const engine = fakeEngine();
  const { speak } = engine;
  engine.speak = async (t) => { if (/bad/.test(t)) throw new Error('voice'); return speak(t); };
  const p = await ready({ engine, answers: { 'Go.': 'A bad sentence here. A good one here.' } });
  p.say('Go.');
  await p.listen();
  assert.equal(p.engine.spoken.at(-1), 'A good one here.');
});

test('muting finishes what was said, and nothing is heard until unmuted', async () => {
  const p = await ready();
  p.call.hear(audio(700, code('Book a table.')));
  p.call.mute(true);
  p.say('Private words.');
  await until(() => p.asked.length === 1, 'the first request');
  await p.listen();
  assert.equal(p.asked[0].text, 'Book a table.');
  p.call.mute(false);
  p.say('For two.');
  await until(() => p.asked.length === 2, 'the second request');
  assert.equal(p.asked[1].text, 'For two.');
});

test('very long speech is written down in parts and arrives whole', async () => {
  const p = await ready({ options: { longMs: 2000 } });
  p.call.hear(audio(2500, code('part one')));
  p.call.hear(audio(2500, code('part two')));
  p.call.hear(audio(1000, code('part three.')));
  p.call.hear(audio(1600));
  await until(() => p.asked.length, 'the question');
  assert.match(p.asked[0].text, /^part one.*part two.*part three\.$/);
});

test('silence is checked on, then the call ends by itself', async () => {
  const p = await ready({ options: { idleMs: 60, goodbyeMs: 120 } });
  await until(() => p.engine.spoken.includes('Are you still there?'), 'the check');
  await p.listen();
  await until(() => p.engine.spoken.includes('Talk to you soon.'), 'the goodbye');
  await p.listen();
  assert.equal(p.record.reason, 'nobody was talking');
});

test('a device that never reports playback cannot leave Toad stuck', async () => {
  const p = dial({ options: { drainMs: 20 }, engine: fakeEngine({ sayMs: 20 }) });
  p.call.start();
  await until(() => p.call.state === 'speak', 'the greeting');
  await until(() => p.call.state === 'listen', 'listening again');
});

test('hanging up during an answer stops everything', async () => {
  const p = await ready({ answers: { 'Go.': 'One thing. Two things. Three things.' } });
  p.say('Go.');
  await until(() => p.of('say').length > 1, 'the answer');
  p.call.end('hung up');
  const n = p.events.length;
  p.say('Hello?');
  await sleep(40);
  assert.equal(p.events.length, n);
  assert.equal(p.asked.length, 1);
  p.call.end('again');
  assert.equal(p.record.reason, 'hung up');
});

test('hanging up keeps the question: it is still answered, and its task still starts', async () => {
  let more;
  const p = await ready({ answers: { 'When is my exam?': (onDelta) => new Promise((done) => { more = () => { onDelta('Let me check that for you. [[task: Find the exam date]]'); done(''); }; }) } });
  p.say('When is my exam?');
  await until(() => p.asked.length === 1, 'the question');
  p.call.end('hung up');
  assert.deepEqual(p.record.turns.map((t) => t.role), ['assistant', 'user']);
  assert.notEqual(p.brain.closed, true, 'still answering');
  more();
  assert.deepEqual(await p.record.after, [{ role: 'assistant', text: 'Let me check that for you.' }]);
  assert.deepEqual(p.tasks, ['Find the exam date']);
  assert.equal(p.brain.closed, true);
});

test('words said just before hanging up still count, a goodbye does not', async () => {
  const p = await ready({ answers: { 'Add milk to my list.': 'Sure. [[task: Add milk]]' } });
  p.call.hear(audio(900, code('Add milk to my list.')));
  p.call.end('hung up');
  assert.deepEqual((await p.record.after).map((t) => t.text), ['Add milk to my list.', 'Sure.']);
  assert.deepEqual(p.tasks, ['Add milk']);
  assert.match(p.asked[0].note, /hung up/);

  const q = await ready({});
  q.call.hear(audio(900, code('Okay, thank you, bye.')));
  q.call.end('hung up');
  assert.deepEqual(await q.record.after, []);
  assert.equal(q.asked.length, 0);
  // Hanging up in silence leaves nothing open.
  const r = await ready({});
  r.call.end('hung up');
  assert.equal(r.record.after, null);
  assert.equal(r.brain.closed, true);
});

test('an answer that was cut off by hanging up is kept whole, and a failed one is admitted', async () => {
  const p = await ready({ answers: { 'Go.': 'One thing. Two things. Three things.' } });
  p.say('Go.');
  await until(() => p.of('said').length > 1, 'the answer');
  p.call.end('hung up');
  assert.equal(p.record.turns.at(-1).text, 'One thing. Two things. Three things.');

  let fail;
  const q = await ready({ answers: { 'Go.': () => new Promise((_, no) => { fail = no; }) } });
  q.say('Go.');
  await until(() => q.asked.length === 1, 'the question');
  q.call.end('the connection was lost');
  fail(new Error('gone'));
  assert.match((await q.record.after)[0].text, /Ask me again here/);

  // A restart can't wait for an answer.
  const r = await ready({ answers: { 'Go.': () => new Promise(() => {}) } });
  r.say('Go.');
  await until(() => r.asked.length === 1, 'the question');
  r.call.end('Toad is restarting');
  assert.equal(r.record.after, null);
  assert.equal(r.brain.closed, true);
});

/* ── Words ── */
test('what is written becomes something a voice can say', () => {
  assert.equal(toSpeech('**Lab report** is due at 17:05 & it\'s 40% done 🎉'), 'Lab report is due at five oh five PM and it\'s 40 percent done');
  assert.equal(toSpeech('- see [the page](https://x.y/z)\n- or https://a.b/c'), 'see the page or a link');
  assert.equal(toSpeech('Meet at 9:00 AM, room 25:99'), 'Meet at nine AM, room 25:99');
});

test('money, dates, course codes and initials are written the way they are said', () => {
  assert.equal(toSpeech('It costs Rs. 5,000 in total.'), 'It costs 5,000 rupees in total.');
  assert.equal(toSpeech('Your CS201 quiz is on 24/12.'), 'Your CS two oh one quiz is on December twenty fourth.');
  assert.equal(toSpeech('Due 2026-12-30 or 5/1/2027, 1/2 done, open 24/7'), 'Due December thirtieth or January fifth, 1/2 done, open 24/7');
  assert.equal(toSpeech('AI, ML and SQL for the OS lab.'), 'AI, ML and SQL for the OS lab.');
  assert.equal(toSpeech('STOP it, NASA is fine at 11:45 PM.'), 'STOP it, NASA is fine at eleven forty five PM.');
  assert.equal(pronounce('AI and SQL, NASA, CS two oh one, at five PM.'), 'ay eye and ess cue el, NASA, see ess two oh one, at five pee em.');
});

test('garbled speech is told apart from a name spelled differently', () => {
  assert.ok(resembles('Hey Marlon.', 'Hey Marlen.') > 0.8);
  assert.ok(resembles('My name is Toad.', 'My name is Tod') > 0.8);
  assert.ok(resembles('At 6, see you.', 'At six see you') > 0.9);
  assert.ok(resembles('Hey Marlon.', 'Ho for ill') < 0.6);
  assert.ok(resembles('Nothing due today.', 'Nothing touchable.') < 0.6);
  assert.ok(resembles('Hey Marlon.', '') === 0);
});

test('sentences are cut at sentence ends, not at titles or decimals', () => {
  const run = (parts) => { const s = createSplitter(); return [...parts.flatMap((x) => s.push(x)), ...s.end()]; };
  assert.deepEqual(run(['Dr. Khan said 3.5 is', ' fine. Next ', 'one!']), ['Dr. Khan said 3.5 is fine.', 'Next one!']);
  assert.deepEqual(run(['Well, since you asked about the report, it is due soon.']), ['Well, since you asked about the report,', 'it is due soon.']);
  assert.deepEqual(run(['You have to print the report tomorrow, Thursday, by six. ', 'Yes, all of it, really.']), ['You have to print the report tomorrow,', 'Thursday, by six.', 'Yes, all of it, really.']);
  assert.deepEqual(run(['Sure [[task: do. it! now]] thing.']), [{ kind: 'task', value: 'do. it! now' }, 'Sure thing.']);
  assert.deepEqual(run(['Fine. [[task: never closed']), ['Fine.']);
});

test('interruptions are told apart', () => {
  const own = 'The lecture moved to room twelve at five thirty.';
  assert.equal(judge('moved to room twelve', own), 'echo');
  assert.equal(judge('Hm, let me', 'Hmm, let me see.'), 'echo');
  assert.equal(judge('lecture move to room twelve at five', own), 'echo');
  assert.equal(judge('Is room twelve the big one?', own), 'talk');
  assert.equal(judge('Move it to Friday.', own), 'talk');
  assert.equal(judge('Okay, yeah.', own), 'nod');
  assert.equal(judge('Wait, hold on.', own), 'halt');
  assert.equal(judge('Which room was that?', own), 'talk');
  assert.equal(judge('No.', own), 'talk');
  assert.equal(sounds('I was thinking,'), 'unfinished');
  assert.equal(sounds('It is due Friday.'), 'finished');
});

/* ── The connection ── */
test('missed messages are repeated and repeated audio is ignored', () => {
  const line = createLine();
  const box = () => ({ readyState: 1, got: [], send(d) { this.got.push(typeof d === 'string' ? JSON.parse(d).q : d.readUInt32LE(0)); }, close() { this.readyState = 3; } });
  const a = box();
  line.attach(a, 0);
  line.event({ t: 'x' });
  line.audio(1, new Int16Array(1100), 1000); // three parts
  assert.deepEqual(a.got, [1, 2, 3, 4]);
  line.detach(a);
  line.event({ t: 'y' });
  const b = box();
  line.attach(b, 2);
  assert.deepEqual(b.got, [3, 4, 5]);
  const frame = (n) => { const f = Buffer.alloc(4 + 640); f.writeUInt32LE(n, 0); return f; };
  assert.equal(line.receive(frame(1)).length, 320);
  assert.equal(line.receive(frame(1)), null);
  assert.ok(line.receive(frame(5)));
  assert.equal(line.receive(frame(4)), null);
  assert.equal(line.receive(Buffer.alloc(3)), null);
});

test('over a real socket: login needed, calls survive a drop, end cleanly and are saved', async (t) => {
  let ws;
  try {
    ws = require('ws');
  } catch {
    return t.skip('the ws package is not installed');
  }
  const saved = [];
  let warmed = 0;
  const brains = [];
  const voice = createVoice({
    onWarm: () => { warmed += 1; },
    secret: 's3cret', engine: { ...fakeEngine(), write: async (p) => `${p.length} samples, last ${p.at(-1)}` }, WebSocketServer: ws.WebSocketServer, log: quiet, keepMs: 300,
    createBrainFor: () => { brains.push({ usable: true, began: 0, begin() { this.began += 1; }, open: async () => {}, ask: async (q, { onDelta }) => { onDelta(`You said ${q}`); }, startTask: async () => {}, close() { this.usable = false; } }); return brains.at(-1); },
    saveCall: async (r) => { saved.push(r); },
  });
  await new Promise((r) => voice.server.listen(0, '127.0.0.1', r));
  t.after(() => voice.stop());
  const url = `ws://127.0.0.1:${voice.server.address().port}/call`;
  const connect = async (hello, secret = 's3cret') => {
    const s = new ws.WebSocket(url, { headers: { 'x-bridge-secret': secret } });
    s.got = [];
    s.last = 0;
    s.on('error', () => {});
    s.on('close', (c) => { s.code = c; });
    s.on('message', (d, bin) => { const m = bin ? { t: 'audio', q: d.readUInt32LE(0) } : JSON.parse(d); if (m.q) s.last = m.q; s.got.push(m); });
    await new Promise((r) => { s.on('open', r); s.on('close', r); });
    if (s.readyState === 1) s.send(JSON.stringify({ t: 'hello', ...hello }));
    return s;
  };
  const warm = (secret) => fetch(`http://127.0.0.1:${voice.server.address().port}/warm`, { method: 'POST', headers: { 'X-Bridge-Secret': secret } });
  assert.equal((await warm('wrong')).status, 404);
  assert.equal(warmed, 0);
  const forNote = await fetch(`http://127.0.0.1:${voice.server.address().port}/warm?for=note`, { method: 'POST', headers: { 'X-Bridge-Secret': 's3cret' } });
  assert.deepEqual([forNote.status, warmed, brains.length], [202, 1, 0], 'a voice message loads speech, not the assistant');
  assert.equal((await warm('s3cret')).status, 202);
  assert.equal(warmed, 2);
  const note = (body, secret = 's3cret') => fetch(`http://127.0.0.1:${voice.server.address().port}/transcribe`, { method: 'POST', headers: { 'X-Bridge-Secret': secret }, body });
  assert.equal((await note(Buffer.alloc(4), 'wrong')).status, 404);
  assert.equal((await note(Buffer.alloc(3))).status, 400);
  assert.deepEqual(await (await note(Buffer.from(new Int16Array([1, -2, 3]).buffer))).json(), { ok: true, text: '3 samples, last 3' });
  const bad = await connect({}, 'wrong');
  assert.notEqual(bad.readyState, 1);

  const one = await connect({});
  await until(() => one.got.some((m) => m.t === 'said'), 'the greeting');
  assert.equal(brains.length, 1, 'the call uses the conversation prepared by the app');
  assert.equal(brains[0].began, 1);
  const id = one.got[0].call;
  one.send(JSON.stringify({ t: 'played', r: 1, at: 1e9, done: true }));
  await until(() => voice.call.state === 'listen', 'listening');
  let n = 0;
  const talk = (s, a) => { const step = 640; for (let i = 0; i < a.length; i += step) { const p = a.subarray(i, i + step); const b = Buffer.alloc(4 + p.length * 2); n += 1; b.writeUInt32LE(n, 0); p.forEach((v, k) => b.writeInt16LE(Math.round(v * 32768), 4 + k * 2)); s.send(b); } };
  // Lose the connection in the middle of a sentence, then finish it on a new one.
  talk(one, audio(400, 0.001));
  await sleep(20);
  one.terminate();
  await sleep(50);
  assert.equal(voice.call.ended, false);
  const two = await connect({ call: id, q: one.last });
  await until(() => two.got.length, 'the reconnect');
  assert.equal(two.got[0].resumed, true);
  assert.equal(two.got[0].heard, n);
  assert.ok(!two.got.some((m) => m.t === 'say'), 'nothing already received is repeated');
  PHRASE[0] ||= 'hello';
  talk(two, audio(400, 0.001));
  talk(two, audio(1600));
  await until(() => two.got.some((m) => m.t === 'you'), 'the sentence');
  assert.equal(two.got.find((m) => m.t === 'you').text, PHRASE[0]);

  // Picking up on a second device moves the call; it doesn't run two.
  const three = await connect({ call: id, q: two.last });
  await until(() => two.code === 4001, 'the first device to be let go');
  three.send(JSON.stringify({ t: 'bye' }));
  await until(() => saved.length && three.code === 4000, 'the end');
  assert.equal(voice.call, null);
  assert.ok(saved[0].turns.some((x) => x.role === 'user'));

  const stale = await connect({ call: id });
  await until(() => stale.code === 4000, 'the refusal');
  assert.equal(stale.got[0].t, 'end');

  const lost = await connect({});
  await until(() => voice.call, 'a new call');
  lost.terminate();
  await until(() => !voice.call, 'the call to be given up');
});

/* ── What it knows ── */
test('a quick first question goes along with what Toad knows, a later one goes on its own', async () => {
  const run = async (primeAfterMs, waitMs, startedAt) => {
    const prompts = [];
    const pool = { open: () => ({ startedAt, closed: false, close() {}, async ask(text, { onDelta } = {}) { prompts.push(text); onDelta?.('Hi.'); return 'Hi.'; } }) };
    const brain = createBrain({ pool, services: { context: async () => ({}) }, primeAfterMs, log: quiet });
    brain.open();
    await sleep(waitMs);
    await brain.ask('First?');
    await brain.ask('Second?');
    brain.close();
    return prompts;
  };
  const quick = await run(1000, 0);
  assert.equal(quick.length, 2);
  assert.match(quick[0], /You are Toad[\s\S]*First\?$/);
  assert.equal(quick[1], 'Second?');
  // One that has been waiting since the app was opened can read straight away.
  const ready = await run(1000, 30, Date.now() - 60000);
  assert.match(ready[0], /only the word: ready$/);
  const later = await run(0, 30);
  assert.match(later[0], /only the word: ready$/);
  assert.deepEqual(later.slice(1), ['First?', 'Second?']);
});

test('a conversation prepared before the call is told only what changed', async () => {
  const run = async (contexts) => {
    const prompts = [];
    const pool = { open: () => ({ closed: false, close() {}, async ask(text, { onDelta } = {}) { prompts.push(text); onDelta?.('Hi.'); return 'Hi.'; } }) };
    let n = 0;
    const brain = createBrain({ pool, services: { context: async () => contexts[Math.min(n++, contexts.length - 1)] }, primeAfterMs: 0, log: quiet });
    brain.open();
    await sleep(20);
    assert.equal(brain.usable, true);
    brain.begin(() => []);
    await brain.ask('First?');
    await brain.ask('Second?');
    brain.close();
    assert.equal(brain.usable, false);
    return prompts;
  };
  assert.deepEqual((await run([{ todos: [] }])).slice(1), ['First?', 'Second?']);
  const changed = await run([{ todos: [] }, { todos: [{ title: 'Buy milk' }] }]);
  assert.match(changed[1], /has changed[\s\S]*Buy milk[\s\S]*First\?$/);
  assert.doesNotMatch(changed[1], /HOW TO TALK/);
  assert.equal(changed[2], 'Second?');
});

test('the conversation is started once, and again with the call so far if it breaks', async () => {
  const prompts = [];
  let fail = true;
  const pool = { open: () => ({ closed: false, close() { this.closed = true; }, async ask(text, { onDelta } = {}) { prompts.push(text); if (/They cut in/.test(text) && fail) { fail = false; this.closed = true; throw new Error('died'); } onDelta?.('Hi.'); return 'Hi.'; } }) };
  const services = { context: async () => ({ state: { memory: { rules: [{ kind: 'rule', content: 'Never call before nine' }] } }, tasks: [], todos: [{ title: 'Lab report', due: '2026-12-25' }] }), startTask: async () => {} };
  const brain = createBrain({ pool, services, model: 'm', effort: 'low', log: quiet, getTurns: () => [{ role: 'user', text: 'earlier words' }] });
  brain.open();
  const heard = [];
  await brain.ask('And now?', { note: 'They cut in.', onDelta: (d) => heard.push(d) });
  assert.equal(prompts.length, 2); // failed, then once more in a new conversation
  assert.match(prompts[0], /Never call before nine/);
  assert.match(prompts[0], /Lab report, due 2026-12-25/);
  assert.match(prompts[1], /Them: earlier words[\s\S]*And now\?$/);
  assert.deepEqual(heard, ['Hi.']);
  assert.match(buildPrompt({}), /could not be loaded/);
  assert.match(buildPrompt({ budget: 'Cash: Rs 1,200' }), /Their budget, from the Budget sheet, in rupees:\nCash: Rs 1,200/);
  assert.match(buildPrompt({}), /remove something in the budget[^\n]*hand it to your worker[^\n]*A yes on this call doesn't count/);
});

test('a call knows the main chat only, and a task goes with what the caller said', async () => {
  const messages = [{ role: 'user', text: 'MAIN question', ch: '' }, { role: 'user', text: 'older bridge' }, ...Array.from({ length: 12 }, (_, i) => ({ role: 'user', text: `Physics ${i}`, ch: '1' }))];
  const prompt = buildPrompt({ state: { messages } });
  assert.match(prompt, /MAIN question\n- Them: older bridge/);
  assert.doesNotMatch(prompt, /Physics/);

  const bodies = [];
  const server = http.createServer(async (req, res) => { let raw = ''; for await (const c of req) raw += c; bodies.push([req.url, JSON.parse(raw)]); res.end('{"ok":true}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const services = createServices({ agentUrl: `http://127.0.0.1:${server.address().port}`, secret: 's' });
  const turns = [{ role: 'user', text: 'x'.repeat(5000) }, { role: 'assistant', text: 'Shall I add the lab fee too?' }, { role: 'user', text: 'Just the dentist.' }];
  const brain = createBrain({ pool: {}, services, getTurns: () => turns, log: quiet });
  await brain.startTask('Add the dentist and the lab fee');
  server.close();
  const [[url, body]] = bodies;
  assert.deepEqual([url, body.goal, body.request.length], ['/tasks', 'Add the dentist and the lab fee', 4000]);
  assert.match(body.request, /x\nJust the dentist\.$/);
  assert.doesNotMatch(body.request, /lab fee/);
});

test('a voice message is cut at quiet moments, with nothing lost', () => {
  const pcm = new Int16Array(16000 * 60).fill(5000);
  pcm.fill(0, 16000 * 19, 16000 * 19.5);
  const parts = pieces(pcm);
  assert.equal(parts.reduce((n, p) => n + p.length, 0), pcm.length);
  assert.ok(parts.every((p) => p.length <= 16000 * 24));
  assert.ok(Math.abs(parts[0].length / 16000 - 19.25) < 0.3);
  assert.equal(pieces(new Int16Array(10)).length, 1);
});

test('speech is trimmed, levelled and halved in rate without wrapping round', () => {
  const s = new Float32Array(44100);
  for (let i = 11025; i < 33075; i += 1) s[i] = 1.4 * Math.sin((2 * Math.PI * 440 * i) / 44100);
  const pcm = toPcm(s, 44100);
  assert.ok(Math.abs(pcm.length / 22050 - 0.73) < 0.03);
  assert.ok(Math.max(...pcm) < 28000 && Math.max(...pcm) > 24000);
  let jump = 0;
  for (let i = 1; i < pcm.length; i += 1) jump = Math.max(jump, Math.abs(pcm[i] - pcm[i - 1]));
  assert.ok(jump < 5000, 'no clicks');
  assert.equal(toPcm(new Float32Array(100), 44100).length, 0);
});
