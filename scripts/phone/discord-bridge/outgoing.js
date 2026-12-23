'use strict';

// Looks at an email before it can leave the phone.
// blocked: never sent, even if the user approves. private: sent only after the card has pointed it out.

const digits = (s) => s.replace(/\D/g, '');

function isCard(raw) {
  const n = digits(raw);
  if (!/^(?:4\d{12}(?:\d{3}){0,2}|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|3[0689]\d{12}|6(?:011|5\d\d|2\d\d)\d{12,15})$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < n.length; i += 1) {
    let d = Number(n[n.length - 1 - i]);
    if (i % 2) d = d > 4 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

function isIban(raw) {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const n = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const c of n) rest = (rest * 10 + Number(c)) % 97;
  return rest === 1;
}

// An IBAN may run into the next word, so every sensible length is tried.
function hasIban(text) {
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}/gi)) {
    const s = m[0].replace(/[\s-]/g, '');
    for (let n = 15; n <= Math.min(34, s.length); n += 1) if (isIban(s.slice(0, n))) return true;
  }
  return false;
}

// "password: x" and "password is x", but not "password: please reset it" or "password is wrong".
function hasPassword(text) {
  for (const m of text.matchAll(/\b(?:password|passcode|passwd|pwd|pass phrase|passphrase|cvv|cvc|(?:atm |card )?pin(?: code)?)\b["'*_`]*\s*(:|=|\bis\b)\s*["'*_`]*([^\s"'`]{3,})/gi)) {
    const value = m[2].replace(/[.,;:!?)*_]+$/, '');
    if (/\d/.test(value) || /[^A-Za-z'-]/.test(value)) return true;
    if (m[1] !== 'is' && value.length >= 4 && !/^(?:please|reset|required|expired|changed|protected|incorrect|wrong|needed|none|same|your|this|that|have|will|must|should|with|from|after|before|when|been|forgot(?:ten)?)$/i.test(value)) return true;
  }
  return false;
}

const BLOCKED = [
  ['a private key', (t) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)],
  ['an access key or token', (t) => /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github[_]pat_\w{30,}|AKIA[A-Z0-9]{16}|xox[abprs]-[\w-]{15,}|AIza[\w-]{35}|ya29\.[\w-]{20,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})/.test(t)],
  ['a password or PIN', hasPassword],
  ['a one-time code', (t) => /\b(?:otp|one[- ]time (?:code|password|pin|passcode)|(?:verification|security|login|sign-in|2fa) code)\b[^\d\n]{0,30}\b\d{4,8}\b/i.test(t) || /\b\d{4,8}\b[^\d\n]{0,15}\bis (?:my|your|the) (?:otp|one[- ]time|verification|security|login)\b/i.test(t)],
  ['a card number', (t) => [...t.matchAll(/(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g)].some((m) => isCard(m[0]))],
  ['a bank account number', (t) => hasIban(t) || /\b(?:account|a\/c|acct)\b\.?\s*(?:no|num|number|#)?\.?\s*(?:is|:|#|=)?\s*\d(?:[ -]?\d){7,19}\b/i.test(t)],
  ['a CNIC number', (t) => /(?<!\d)\d{5}-\d{7}-\d(?!\d)/.test(t) || /\b(?:cnic|nicop|national id|id card)\b[^\d\n]{0,25}\d{13}\b/i.test(t)],
  ['a passport number', (t) => /\bpassport\b[^\d\n]{0,25}\b[A-Z]{1,2}\d{7}\b/i.test(t)],
];
const PRIVATE = [
  ['health', /\b(?:diagnos\w+|prescri\w+|medication|antidepress\w+|depression|anxiety disorder|therap(?:y|ist)|psychiatr\w+|pregnan\w+|miscarriage|surgery|hospitali[sz]ed|hiv|cancer|diabet\w+|blood (?:test|pressure)|medical (?:report|record|condition|history))\b/i],
  ['money', /\b(?:salary|my income|bank balance|account balance|bank statement|net worth|in debt|my debts?|loan (?:of|amount|application)|credit score|tax return)\b/i],
];

function checkOutgoing(...parts) {
  const text = parts.map((p) => String(p ?? '')).join('\n').normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ');
  return {
    blocked: BLOCKED.filter(([, test]) => test(text)).map(([name]) => name),
    private: PRIVATE.filter(([, re]) => re.test(text)).map(([name]) => name),
  };
}

const refusal = (blocked) => `This contains ${blocked.join(' and ')}, which Toad never sends. Take it out and try again.`;

module.exports = { checkOutgoing, refusal };
