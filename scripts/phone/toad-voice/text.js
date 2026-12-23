'use strict';

// Text helpers for calls: what the model writes -> what a voice can say, and what the caller said -> what it means.

const DIRECTIVE = /\[\[\s*(task|end)\s*(?::\s*([\s\S]*?))?\]\]/gi;

// Pulls out the private notes the model may add ([[task: ...]], [[end]]), leaving only what is said aloud.
function takeDirectives(text) {
  const found = [];
  const rest = text.replace(DIRECTIVE, (_, kind, value) => {
    found.push({ kind: kind.toLowerCase(), value: String(value || '').trim() });
    return ' ';
  });
  return { found, rest };
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
const small = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : ''));

function sayTime(_, h, m, half) {
  const hour = Number(h);
  const minute = Number(m);
  if (hour > 23 || minute > 59) return _;
  const part = half ? half[0].toLowerCase() : hour >= 12 ? 'p' : 'a';
  const clock = small(hour % 12 || 12);
  const minutes = minute === 0 ? '' : minute < 10 ? ` oh ${small(minute)}` : ` ${small(minute)}`;
  return `${clock}${minutes} ${part.toUpperCase()}M`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
const nth = (n) => NTH[n] || (n === 30 ? 'thirtieth' : `${TENS[Math.floor(n / 10)]} ${NTH[n % 10]}`);
function sayDate(all, day, month) {
  const d = Number(day);
  const m = Number(month);
  return d >= 1 && d <= 31 && m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${nth(d)}` : all;
}
// Letters the voice would otherwise try to read as a word. Words simply written in capitals are left alone.
const SPELLED = /^(?:AI|ML|OS|CC|CS|SE|IT|HR|ID|PDF|SQL|API|URL|USB|TV|PC|UK|US|UAE|GPA|CGPA|VPN|OTP|ATM|HTML|CSS|DSA|OOP|DB|EE|FYP|PM|AM)$/;
const LETTERS = { A: 'ay', B: 'bee', C: 'see', D: 'dee', E: 'ee', F: 'eff', G: 'gee', H: 'aitch', I: 'eye', J: 'jay', K: 'kay', L: 'el', M: 'em', N: 'en', O: 'oh', P: 'pee', Q: 'cue', R: 'ar', S: 'ess', T: 'tee', U: 'you', V: 'vee', W: 'double you', X: 'ex', Y: 'why', Z: 'zee' };
const spell = (letters) => letters.split('').map((x) => LETTERS[x]).join(' ');
const DIGITS = 'oh|one|two|three|four|five|six|seven|eight|nine';

// Only for the voice: "SQL" is shown, "ess cue el" is spoken.
function pronounce(text) {
  return text
    .replace(new RegExp(`\\b[A-Z]{2,4}(?= (?:${DIGITS}) (?:${DIGITS})\\b)`, 'g'), spell)
    .replace(/\b[A-Z]{2,4}\b/g, (w) => (SPELLED.test(w) ? spell(w) : w));
}

// Markdown, links and symbols sound awful when read out.
function toSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`~|<>{}]/g, '')
    .replace(/\b(?:Rs\.?|PKR)\s*(\d[\d,]*(?:\.\d+)?)/gi, '$1 rupees')
    .replace(/\$\s*(\d[\d,]*(?:\.\d+)?)/g, '$1 dollars')
    .replace(/\b\d{4}-(\d{2})-(\d{2})\b/g, (all, m, d) => sayDate(all, d, m))
    // Only where it must be a date: "1/2 done", "24/7" and "9/10" are not.
    .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/\d{2,4}(?![\d/])/g, sayDate)
    .replace(/(?<=\b(?:on|by|due|until|till|before|after|from|since) )(\d{1,2})\/(\d{1,2})(?![\d/])/gi, sayDate)
    .replace(/\b([A-Z]{2,4})[- ]?(\d{3,4})\b/g, (_, a, n) => `${a} ${n.split('').map((x) => (x === '0' ? 'oh' : ONES[x])).join(' ')}`)
    .replace(/\b(\d{1,2}):(\d{2})(?:\s*([ap]\.m\.|[ap]m\b))?/gi, sayTime)
    .replace(/\be\.g\.,?/gi, 'for example')
    .replace(/\bi\.e\.,?/gi, 'that is')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/\s&\s/g, ' and ')
    .replace(/[\u2013\u2014]/g, ', ')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .trim();
}

const ABBREVIATION = /\b(?:dr|mr|mrs|ms|prof|st|vs|etc|e\.g|i\.e|a\.m|p\.m|no)\.$/i;

// Cuts streamed text into pieces to speak. The first piece may end at a comma, so Toad starts talking sooner.
function createSplitter({ firstMin = 20, max = 220 } = {}) {
  let buffer = '';
  let first = true;
  // The very first piece may stop at a comma: the shorter it is, the sooner Toad is heard.
  function soonest(end) {
    if (!first || (end && end < firstMin * 2)) return end;
    const comma = /[,;:](?=\s)/g;
    let m;
    while ((m = comma.exec(buffer)) && (!end || m.index < end - 10)) if (m.index >= firstMin) return m.index + 1;
    return end;
  }
  function cut() {
    const ends = /[.!?]["')\]]*(?=\s)|\n+/g;
    let m;
    while ((m = ends.exec(buffer))) {
      const at = m.index + m[0].length;
      if (!ABBREVIATION.test(buffer.slice(0, at).trimEnd())) return soonest(at);
    }
    const early = soonest(0);
    if (early) return early;
    if (buffer.length > max) return buffer.lastIndexOf(' ', max) + 1 || max;
    return 0;
  }
  const take = (n) => {
    const piece = toSpeech(buffer.slice(0, n));
    buffer = buffer.slice(n);
    if (/[a-z0-9]/i.test(piece)) {
      first = false;
      return [piece];
    }
    return [];
  };
  return {
    push(text) {
      buffer += text;
      const out = [];
      // Hold back anything that could be the start of a private note.
      for (;;) {
        const { found, rest } = takeDirectives(buffer);
        if (found.length) {
          buffer = rest;
          out.push(...found);
        }
        const open = buffer.indexOf('[[');
        const held = open >= 0 ? buffer.slice(open) : buffer.endsWith('[') ? '[' : '';
        if (held) buffer = buffer.slice(0, buffer.length - held.length);
        const n = cut();
        if (n) out.push(...take(n));
        buffer += held;
        if (!n) return out;
      }
    },
    end() {
      const { found, rest } = takeDirectives(buffer);
      buffer = rest.replace(/\[\[[\s\S]*$/, '');
      return [...found, ...take(buffer.length)];
    },
  };
}

const words = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean);

const LISTENING = new Set(['mm', 'mhm', 'hmm', 'hm', 'uh', 'um', 'ah', 'oh', 'huh', 'uh-huh', 'yeah', 'yep', 'yes', 'ok', 'okay', 'right', 'sure', 'cool', 'nice', 'great', 'wow', 'i', 'see', 'got', 'it']);
const HALT = new Set(['stop', 'wait', 'hold', 'on', 'pause', 'quiet', 'shush', 'toad', 'please', 'ok', 'okay', 'hey', 'no', 'a', 'second', 'moment', 'hang', 'enough', 'be', 'just']);
const HALT_CORE = /\b(stop|wait|hold on|pause|quiet|shush|hang on|enough)\b/;

// Close enough to be the same word heard badly: "hm" and "hmm", "report" and "reports".
function alike(a, b) {
  if (a === b) return true;
  const longest = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > 2 || longest < 3) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] / longest <= 0.34;
}

// How many of these words appear in the other text in the same order.
function inOrder(a, b) {
  let row = new Array(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    for (let j = 1; j <= b.length; j += 1) next[j] = alike(x, b[j - 1]) ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
    row = next;
  }
  return row[b.length];
}

// What a sound during Toad's own speech means: 'echo' (Toad's voice coming back), 'nod' ("mm-hm"),
// 'halt' ("stop") or 'talk' (a real interruption).
function judge(heard, speaking) {
  const w = words(heard);
  if (!w.length) return 'nod';
  if (w.length <= 6 && w.every((x) => HALT.has(x)) && HALT_CORE.test(w.join(' '))) return 'halt';
  if (w.length <= 3 && w.every((x) => LISTENING.has(x))) return 'nod';
  // Echo keeps Toad's word order but is often misheard a little. A few words have to match completely.
  const same = inOrder(w, words(speaking)) / w.length;
  return same >= (w.length <= 3 ? 1 : 0.7) ? 'echo' : 'talk';
}

// Did they stop because they finished, or are they still thinking?
function sounds(text) {
  const w = words(text);
  if (!w.length) return 'empty';
  if (/(?:,|\u2026|\.\.\.|-)\s*$/.test(text)) return 'unfinished';
  if (/^(?:and|but|or|so|because|the|a|an|to|of|for|with|my|your|in|on|at|from|about|if|when|that|is|are|um|uh|like|then|also|can|could|would|i|it's|i'm)$/.test(w.at(-1)) && !/\?\s*$/.test(text)) return 'unfinished';
  if (/[.!?]\s*$/.test(text)) return 'finished';
  return 'unsure';
}

// How much of a sentence can be recognised in what was heard, from 0 to 1. Compares sounds roughly, by letters.
function resembles(said, heard) {
  const flat = (t) => t.toLowerCase().replace(/\d+/g, (n) => (Number(n) < 60 ? small(Number(n)) : n)).replace(/[^a-z0-9]/g, '');
  const a = flat(said);
  const b = flat(heard);
  if (!a.length) return 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.max(0, 1 - row[b.length] / Math.max(a.length, b.length));
}

module.exports = { pronounce, resembles, createSplitter, judge, sounds, takeDirectives, toSpeech, words };
