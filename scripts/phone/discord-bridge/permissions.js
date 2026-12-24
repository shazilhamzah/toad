'use strict';

// What Toad may do without asking. The list is fixed here: a row in the table for anything else counts for nothing.
// Email, the budget and memory always ask.
const CAN_ALLOW = new Map([
  ['create_batch_tasks', 'Add tasks to your list'],
  ['create_event', 'Add events to your calendar'],
  ['run_backup', 'Run a backup'],
]);
const DAY_LIMIT = 10; // automatic ones in 24 hours, of all types together
const CHECK_SEES = 12000; // duet-agent's second check cuts a longer action off, and unread parts can't be approved

function createPermissions(db, { paused = () => false } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS assistant_permissions (
    action_type TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL DEFAULT '',
    uses INTEGER NOT NULL DEFAULT 0
  )`);
  const get = db.prepare('SELECT * FROM assistant_permissions WHERE action_type = ?');
  const recent = db.prepare("SELECT COUNT(*) AS n FROM pending_approvals WHERE json_extract(check_json, '$.auto_at') > ?");

  const canAllow = (type) => CAN_ALLOW.has(type);
  const on = (type) => canAllow(type) && Boolean(get.get(type));
  return {
    canAllow,
    on,
    // Asked twice: when a card is made, and again right before it runs.
    now: (type, payload) => on(type) && !paused() && JSON.stringify(payload ?? {}, null, 1).length <= CHECK_SEES
      && recent.get(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).n < DAY_LIMIT,
    set(type, value) {
      if (!canAllow(type)) throw Object.assign(new Error('That can’t be allowed without asking'), { statusCode: 400 });
      if (typeof value !== 'boolean') throw Object.assign(new Error('Choose on or off'), { statusCode: 400 });
      if (value) db.prepare('INSERT INTO assistant_permissions (action_type, created_at) VALUES (?, ?) ON CONFLICT(action_type) DO NOTHING').run(type, new Date().toISOString());
      else db.prepare('DELETE FROM assistant_permissions WHERE action_type = ?').run(type);
    },
    used: (type) => db.prepare('UPDATE assistant_permissions SET uses = uses + 1, last_used_at = ? WHERE action_type = ?').run(new Date().toISOString(), type),
    list: () => [...CAN_ALLOW].map(([type, label]) => {
      const row = get.get(type);
      return { action_type: type, label, on: Boolean(row), uses: row?.uses || 0, last_used_at: row?.last_used_at || '' };
    }),
  };
}

module.exports = { createPermissions };
