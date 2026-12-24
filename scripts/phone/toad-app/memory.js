'use strict';

// What uses this phone's memory, grouped into names the owner knows. Reads /proc only, so it costs next to nothing.

const fs = require('node:fs');

const NAMES = [
  [/^n8n|\/bin\/n8n|n8n-task-runner|task-runner/, 'Workflows (n8n)'],
  [/(^|\/)agy( |$)/, 'Assistant'],
  [/toad-voice/, 'Calls and voice'],
  [/discord-bridge/, 'Chat and memory'],
  [/duet-agent/, 'Tasks'],
  [/toad-app/, 'This app'],
  [/tailscale/, 'Private connection'],
  [/pm2|proot|sshd|crond/, 'Keeping things running'],
];
const nameOf = (command) => NAMES.find(([match]) => match.test(command))?.[1] || '';
const kb = (text, key) => Number(text.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1] || 0);

async function memoryUse(root = '/proc') {
  const read = (file) => fs.promises.readFile(`${root}/${file}`, 'utf8').catch(() => '');
  const info = await read('meminfo');
  const pids = (await fs.promises.readdir(root).catch(() => [])).filter((name) => /^\d+$/.test(name));
  const groups = new Map();
  await Promise.all(pids.map(async (pid) => {
    const name = nameOf((await read(`${pid}/cmdline`)).replace(/\0+/g, ' ').trim());
    if (!name) return;
    const status = await read(`${pid}/status`);
    const old = groups.get(name) || { mb: 0, swap: 0 };
    groups.set(name, { mb: old.mb + kb(status, 'VmRSS') / 1024, swap: old.swap + kb(status, 'VmSwap') / 1024 });
  }));
  return {
    total_mb: Math.round(kb(info, 'MemTotal') / 1024),
    free_mb: Math.round(kb(info, 'MemAvailable') / 1024),
    parts: [...groups].map(([name, g]) => ({ name, mb: Math.round(g.mb), swap_mb: Math.round(g.swap) })).filter((p) => p.mb + p.swap_mb > 0).sort((a, b) => b.mb - a.mb),
  };
}

module.exports = { memoryUse, nameOf };
