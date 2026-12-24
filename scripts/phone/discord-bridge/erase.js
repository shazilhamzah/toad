'use strict';

// "Delete my Toad data": the bridge's part. duet-agent deletes tasks, suggestions and files first.
// Never touched: budget emails and clarifications, the university tracker, settings and safety rules.

const fs = require('node:fs');
const path = require('node:path');

const TABLES = ['app_messages', 'assistant_memory', 'assistant_profile', 'assistant_skills', 'pending_approvals', 'workspace_jobs',
  'assistant_permissions', 'app_channels', 'app_channel_ideas_off'];

function eraseBridge(db, { reminders = false, backups = false, backupDir = '', reseed = () => {} } = {}) {
  db.exec('PRAGMA secure_delete = ON'); // overwrite the text on disk, don't just unlink it
  db.exec('BEGIN IMMEDIATE');
  const count = {};
  try {
    for (const table of TABLES) count[table] = Number(db.prepare(`DELETE FROM ${table}`).run().changes);
    count.assistant_rules = Number(db.prepare("DELETE FROM assistant_rules WHERE kind <> 'safety'").run().changes);
    if (reminders) count.assistant_reminders = Number(db.prepare('DELETE FROM assistant_reminders').run().changes);
    db.prepare("DELETE FROM assistant_settings WHERE key = 'duet_v1_seeded'").run();
    reseed(); // the starter skills, and the safety rule if it was missing
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* another service is reading: SQLite does it later */ }
  if (backups && backupDir) {
    count.backups = 0;
    for (const name of fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : []) {
      if (!/^n8n-backup-[\d-]+\.tar\.gz\.enc$/.test(name)) continue;
      fs.unlinkSync(path.join(backupDir, name));
      count.backups += 1;
    }
    // Each deploy leaves an unencrypted copy of the database to go back to.
    const deploys = path.dirname(backupDir);
    for (const name of fs.readdirSync(deploys)) {
      const copy = path.join(deploys, name, 'prev', 'state.db');
      if (!/^duet-deploy\d+$/.test(name) || !fs.existsSync(copy)) continue;
      fs.unlinkSync(copy);
      count.backups += 1;
    }
  }
  return count;
}

module.exports = { eraseBridge };
