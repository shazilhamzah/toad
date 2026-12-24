'use strict';

// One phone call with Toad. Audio time drives the listening, so a slow or patchy connection can't cut a sentence short.
//
//   ears:  audio -> is someone talking? -> words -> have they finished? -> a turn
//   mouth: a turn -> the model's words as they arrive -> sentences -> audio
//
// If the caller talks while Toad is talking, Toad first goes quieter, checks that it heard real words
// (not its own echo, a cough or "mm-hm"), and only then stops.

const { createSplitter, judge, sounds, words } = require('./text.js');

const RATE = 16000;
const FRAME = 512; // 32 ms, what the speech detector expects
const ms = (samples) => (samples / RATE) * 1000;

const DEFAULTS = {
  onsetMs: 96, // talking this long counts as speech...
  bargeMs: 224, // ...and this long while Toad is talking
  shortestMs: 160, // anything shorter is a click or a cough, not a word
  confirmMs: 550, // how much to hear before deciding whether to stop
  preRollMs: 400,
  peekMs: 256, // start turning speech into words this soon after it goes quiet
  finishedMs: 480, // quiet needed after a finished sentence,
  unsureMs: 800, // after something unclear,
  unfinishedMs: 1500, // and after "and..."
  longMs: 24000, // write down very long speech in parts
  fillerMs: 2200,
  replyMs: 25000,
  idleMs: 3 * 60 * 1000,
  mutedIdleMs: 15 * 60 * 1000,
  goodbyeMs: 45 * 1000,
  drainMs: 6000,
  afterMs: 70 * 1000, // how long the last answer may take once they have hung up
};

const FAREWELL = /^\W*(?:(?:ok(?:ay)?|alright|all right|right|well|great|good|cool|nice|perfect|thanks?|thank you|cheers|so much|bye|goodbye|see you|later|talk (?:to you )?(?:soon|later)|that['’]?s (?:all|it)|no|nothing|toad)\W*)+$/i;

const PHRASES = {
  hello: ['Hey, I’m here. What’s up?', 'Hi. What can I do for you?', 'Hey. Go ahead.'],
  filler: ['Let me think.', 'One second.', 'Hmm, let me see.'],
  sorry: ['Sorry, I lost my train of thought. Could you say that again?'],
  limit: ['I’ve hit my usage limit, so I can’t answer right now. Try me again later.'],
  idle: ['Are you still there?'],
  bye: ['Talk to you soon.'],
};

function createCall({ id, engine, brain, emit, sendAudio, onEnd, voice = 0, options = {}, log = console, now = Date.now }) {
  const o = { ...DEFAULTS, ...options };
  const startedAt = now();
  const turns = []; // { role, text }
  let state = 'listen'; // listen | think | speak
  let muted = false;
  let ended = false;
  let after = false; // hung up, but the last thing they said is still being answered, in writing

  function setState(next) {
    if (state === next || ended) return;
    state = next;
    emit({ t: 'state', state });
  }

  /* ── Ears ── */
  const vad = engine.createVad();
  let left = new Float32Array(0);
  let recent = []; // the last moments before speech starts
  let speech = null; // { frames, voiced, quiet, peek, text, checked, ducked }
  let onset = 0;
  let waiting = Promise.resolve();
  let lastHeard = now();
  let hearing = 0; // stretches of speech being written down
  let listened = Promise.resolve(); // everything heard so far has become a turn

  const join = (frames) => {
    const out = new Float32Array(frames.length * FRAME);
    frames.forEach((f, i) => out.set(f, i * FRAME));
    return out;
  };
  // One at a time and in order, so words can't arrive shuffled.
  const transcribe = (frames) => {
    const audio = join(frames);
    const job = waiting.then(() => (ended && !after ? '' : engine.transcribe(audio)));
    waiting = job.catch(() => {});
    return job.catch((err) => {
      log.warn(`[toad-voice] could not write down speech: ${err.message}`);
      return '';
    });
  };

  function hear(samples) {
    if (ended || muted) return;
    let all = samples;
    if (left.length) {
      all = new Float32Array(left.length + samples.length);
      all.set(left);
      all.set(samples, left.length);
    }
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) frame(all.slice(at, at + FRAME));
    left = all.slice(at);
  }

  function frame(f) {
    const talking = vad.push(f);
    if (!speech) {
      recent.push(f);
      onset = talking ? onset + 1 : 0;
      if (ms(onset * FRAME) < (reply ? o.bargeMs : o.onsetMs)) {
        while (ms(recent.length * FRAME) > o.preRollMs) recent.shift();
        return;
      }
      speech = { frames: recent, voiced: onset, quiet: 0, peek: null, before: [], checked: false, ducked: false, during: reply };
      recent = [];
      onset = 0;
      lastHeard = now();
      if (reply && reply.audible) {
        speech.ducked = true;
        emit({ t: 'duck', on: true });
      }
      emit({ t: 'hearing', on: true });
      return;
    }
    const s = speech;
    s.frames.push(f);
    if (talking) {
      s.voiced += 1;
      s.quiet = 0;
      s.peek = null; // they carried on, so what we wrote down is incomplete
      lastHeard = now();
      if (reply && !s.checked && ms(s.voiced * FRAME) >= o.confirmMs) checkInterruption(s);
      if (ms(s.frames.length * FRAME) >= o.longMs) {
        s.before.push(transcribe(s.frames));
        s.frames = [];
      }
      return;
    }
    s.quiet += 1;
    const quiet = ms(s.quiet * FRAME);
    if (quiet >= o.peekMs && !s.peek) {
      const peek = { text: null };
      s.peek = peek;
      peek.done = Promise.all([...s.before, s.frames.length ? transcribe(s.frames) : '']).then((parts) => {
        peek.text = parts.join(' ').trim();
      });
    }
    if (!s.peek) return;
    // Until the words are in, wait the longest: audio can arrive faster than it is written down.
    const need = s.peek.text === null ? o.unfinishedMs : { finished: o.finishedMs, unfinished: o.unfinishedMs, unsure: o.unsureMs, empty: o.finishedMs }[sounds(s.peek.text)];
    if (quiet >= need) finishSpeech();
  }

  // Closes what was just heard and works out what it was, even if more speech starts meanwhile.
  function finishSpeech() {
    const s = speech;
    if (!s) return;
    speech = null;
    recent = [];
    const during = s.during || reply; // the reply it started during, if any
    const peek = s.peek || { text: null, done: Promise.all([...s.before, s.frames.length ? transcribe(s.frames) : '']).then((parts) => { peek.text = parts.join(' ').trim(); }) };
    emit({ t: 'hearing', on: false });
    const heard = peek.done.then(() => {
      if (ended && !after) return;
      const nothing = !words(peek.text).length || ms(s.voiced * FRAME) < o.shortestMs;
      const kind = nothing ? 'nod' : during ? judge(peek.text, during.recent()) : 'talk';
      const quietAgain = () => { if (s.ducked && reply === during) emit({ t: 'duck', on: false }); };
      if (kind === 'echo') return quietAgain();
      if (ended) {
        if (kind === 'talk' && !FAREWELL.test(peek.text)) turn(peek.text);
        return;
      }
      if (during && !during.over) {
        // "Yes" on top of the end of a question is an answer. Anywhere else it's just listening.
        const asking = during.closed && /\?$/.test(during.said.at(-1)?.text || '') && during.total() - during.played < 1500;
        if (kind === 'nod' && (nothing || !asking)) return quietAgain();
        interrupt(during);
      }
      if (kind === 'halt') return emit({ t: 'you', text: peek.text });
      if (nothing) return;
      turn(peek.text);
    });
    hearing += 1;
    listened = Promise.all([listened, heard.catch(() => {}).then(() => { hearing -= 1; })]);
  }

  // Enough speech during a reply to judge it before the caller even finishes.
  function checkInterruption(s) {
    s.checked = true;
    const during = reply;
    transcribe(s.frames).then((text) => {
      if (ended || reply !== during || during.over) return;
      const kind = judge(text, during.recent());
      if (kind === 'talk' || kind === 'halt') interrupt(during);
      else if (speech === s) s.checked = ms(s.voiced * FRAME) > 4000; // not sure yet: look again with more to go on
    });
  }

  /* ── Mouth ── */
  let reply = null;
  let replies = 0;
  let heardNote = '';
  let openedFile = '';
  let fillers = 0;
  let speaking = Promise.resolve();

  function createReply() {
    const said = []; // { text, ms }
    const r = {
      id: ++replies,
      over: false, // nothing more will be played
      closed: false, // nothing more will be added
      audible: false,
      quiet: false, // the call is over: written down, not spoken
      words: [], // everything it says, spoken or not
      jobs: [], // tasks it is starting
      played: 0,
      said,
      timer: null,
      total: () => said.reduce((sum, x) => sum + x.ms, 0),
      recent: () => said.slice(-4).map((x) => x.text).join(' '),
      heard() {
        const out = [];
        let t = r.played;
        for (const x of said) {
          if (x.note) {
            t -= x.ms; // "one second" isn't part of the answer
            continue;
          }
          if (t >= x.ms * 0.98) out.push(x.text);
          else {
            const w = x.text.split(' ');
            const n = Math.floor((w.length * Math.max(0, t)) / x.ms);
            if (n) out.push(w.slice(0, n).join(' '));
            break;
          }
          t -= x.ms;
        }
        return out.join(' ');
      },
    };
    return r;
  }

  // Speech is made and sent in order. Anything belonging to a reply that is over is dropped.
  function say(r, text, { note = false, keep = false } = {}) {
    if (!text) return speaking;
    if (!note) r.words.push(text);
    speaking = speaking.then(async () => {
      if (r.over || ended) return;
      const pcm = await engine.speak(text, { voice, keep }).catch((err) => {
        log.warn(`[toad-voice] could not say a sentence: ${err.message}`);
        return null;
      });
      if (!pcm || !pcm.length || r.over || ended) return;
      r.said.push({ text, ms: (pcm.length / engine.rate) * 1000, note });
      r.audible = true;
      clearTimeout(r.filler);
      setState('speak');
      emit({ t: 'say', r: r.id, text, ms: Math.round(r.said.at(-1).ms) });
      sendAudio(r.id, pcm);
    });
    return speaking;
  }

  function closeReply(r) {
    speaking = speaking.then(() => {
      if (r.over || ended) return;
      r.closed = true;
      emit({ t: 'said', r: r.id });
      if (!r.audible) return finishReply(r);
      // The caller's device reports when it has played everything. This is only for when it never does.
      r.timer = setTimeout(() => finishReply(r), Math.max(0, r.total() - r.played) + o.drainMs);
      r.timer.unref?.();
    });
    return speaking;
  }

  function finishReply(r) {
    if (r.over) return;
    r.over = true;
    clearTimeout(r.timer);
    clearTimeout(r.filler);
    const text = r.said.filter((x) => !x.note).map((x) => x.text).join(' ');
    if (text) turns.push({ role: 'assistant', text });
    if (reply === r) reply = null;
    lastHeard = now();
    if (r.last) return end(r.last);
    if (!reply) setState('listen');
  }

  function interrupt(r) {
    if (r.over) return;
    r.over = true;
    clearTimeout(r.timer);
    clearTimeout(r.filler);
    emit({ t: 'stop', r: r.id });
    const heard = r.heard();
    if (heard) turns.push({ role: 'assistant', text: `${heard}…` });
    heardNote = r.said.length ? (heard ? `They cut in. The last thing they heard you say was: "${heard.slice(-240)}"` : 'They cut in before hearing any of your last reply.') : 'They added this before you answered.';
    if (reply === r) reply = null;
    setState('listen');
  }

  const pick = (kind) => PHRASES[kind][Math.floor(Math.random() * PHRASES[kind].length)];
  function announce(kind, last = '') {
    const r = createReply();
    reply = r;
    r.last = last;
    say(r, pick(kind), { note: kind !== 'hello', keep: true });
    closeReply(r);
    return r;
  }

  /* ── A turn: what they said, and Toad's answer ── */
  let thinking = Promise.resolve();
  let pending = [];

  function turn(text) {
    turns.push({ role: 'user', text });
    emit({ t: 'you', text });
    pending.push(text);
    // After hanging up nothing is cut off: an answer still being written is finished first.
    if (reply && !reply.over && !ended) interrupt(reply);
    const r = createReply();
    r.quiet = ended;
    reply = r;
    if (ended) {
      heardNote = 'They have hung up. They will read your answer in the chat.';
      thinking = thinking.then(() => answer(r));
      return;
    }
    setState('think');
    r.filler = setTimeout(() => {
      // Not every time: it gets annoying quickly.
      if (!r.over && !r.audible && fillers++ % 2 === 0) say(r, pick('filler'), { note: true, keep: true });
    }, o.fillerMs);
    r.filler.unref?.();
    // The model answers one question at a time. A newer turn replaces this one before it is even asked.
    thinking = thinking.then(() => answer(r));
  }

  async function answer(r) {
    if (r.over || (ended && !r.quiet)) return;
    const text = pending.join(' ');
    pending = [];
    if (!text) { // the answer before this one covered it
      r.over = true;
      return;
    }
    const note = [heardNote, openedFile && `They just opened the file ${openedFile} in the app.`].filter(Boolean).join(' ');
    heardNote = openedFile = '';
    const splitter = createSplitter();
    const act = (part) => {
      if (r.over || (ended && !r.quiet)) return;
      if (typeof part === 'string') return say(r, part);
      if (part.kind === 'end') r.last = 'said goodbye';
      if (part.kind === 'task' && part.value) r.jobs.push(brain.startTask(part.value).then(() => emit({ t: 'task', goal: part.value }), () => say(r, 'Hm, I couldn’t start that task.')));
    };
    try {
      let got = false;
      await brain.ask(text, {
        note,
        timeoutMs: o.replyMs,
        onDelta(delta) {
          got = true;
          splitter.push(delta).forEach(act);
        },
      });
      splitter.end().forEach(act);
      if (!got) throw new Error('no words came back');
    } catch (err) {
      if (r.over || (ended && !r.quiet)) return;
      log.warn(`[toad-voice] no answer: ${err.message}`);
      if (r.quiet && !r.words.length) r.words.push(err.code === 'QUOTA' ? pick('limit') : 'I couldn’t answer that before the call ended. Ask me again here.');
      if (!r.said.some((x) => !x.note)) say(r, pick(err.code === 'QUOTA' ? 'limit' : 'sorry'), { note: true, keep: true });
    }
    if (r.quiet) {
      await Promise.all(r.jobs);
      r.over = true;
      if (r.words.length) turns.push({ role: 'assistant', text: r.words.join(' ') });
      return;
    }
    r.written = true;
    closeReply(r);
  }

  /* ── The rest of the call ── */
  let asked = 0;
  const watch = setInterval(() => {
    if (reply || speech) return;
    const quiet = now() - lastHeard;
    if (asked && lastHeard > asked + 1000 && quiet < o.goodbyeMs / 2) asked = 0;
    if (muted ? quiet > o.mutedIdleMs : asked && now() - asked > o.goodbyeMs) announce('bye', 'nobody was talking');
    else if (!muted && !asked && quiet > o.idleMs) {
      asked = now();
      announce('idle');
    }
  }, Math.min(1000, o.idleMs / 4));
  watch.unref?.();

  function end(reason) {
    if (ended) return;
    emit({ t: 'end', reason });
    // Hanging up ends the talking, not the work. What they just said is still written down and answered in the chat,
    // and a task it asks for still starts. Not when the service itself is stopping.
    after = !/restarting|speech is not working/.test(reason);
    ended = true;
    clearInterval(watch);
    const r = reply && !reply.over ? reply : null;
    if (r) {
      clearTimeout(r.timer);
      clearTimeout(r.filler);
      if (after && turns.at(-1)?.role === 'user' && !r.written && !r.last) r.quiet = true;
      else {
        // The whole answer, also the part that wasn't said yet: they can read it now.
        r.over = true;
        const text = after ? r.words.join(' ') : r.heard();
        if (text) turns.push({ role: 'assistant', text });
      }
    }
    const open = after && (Boolean(r?.quiet) || Boolean(speech) || hearing > 0);
    if (after && speech) finishSpeech();
    const until = turns.length; // what is known now is saved now
    let timer = null;
    const done = open
      ? Promise.race([listened.then(() => thinking).catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, o.afterMs); })]).then(() => {
        clearTimeout(timer);
        after = false;
        brain.close();
        return turns.slice(until);
      })
      : null;
    if (!open) brain.close();
    onEnd?.({ id, reason, startedAt, seconds: Math.round((now() - startedAt) / 1000), turns: turns.slice(), after: done });
  }

  return {
    id,
    hear,
    end,
    get ended() { return ended; },
    get state() { return state; },
    get turns() { return turns; },
    get muted() { return muted; },
    start() {
      emit({ t: 'state', state });
      announce('hello');
    },
    mute(on) {
      if (muted === Boolean(on)) return;
      if (on) finishSpeech(); // what was said before muting still counts
      muted = Boolean(on);
      left = new Float32Array(0);
      recent = [];
      onset = 0;
      lastHeard = now();
      emit({ t: 'muted', on: muted });
    },
    // The caller's device says how much of a reply it has played.
    played(r, at, done) {
      if (!reply || reply.id !== r || reply.over) return;
      reply.played = Math.max(reply.played, Math.min(Number(at) || 0, reply.total()));
      if (done && reply.closed) finishReply(reply);
    },
    // Only a path inside the workspace: this goes into what the model reads.
    view(file) {
      if (/^(research|uni|uploads|inbox)\/[^/\\()[\]\n\r]{1,150}$/.test(String(file))) openedFile = String(file);
    },
    // The stop button, or tapping Toad while it talks.
    hush() {
      if (reply && reply.audible) interrupt(reply);
    },
  };
}

module.exports = { createCall, PHRASES, FRAME, RATE };
