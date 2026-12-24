'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { createWatch } = require('./watch.js');
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  SlashCommandBuilder,
  AttachmentBuilder,
} = require('discord.js');

const BRIDGE_HOST = process.env.BRIDGE_HOST || '127.0.0.1';
const BRIDGE_PORT = Number.parseInt(process.env.BRIDGE_PORT || '3456', 10);
const BRIDGE_SHARED_SECRET = process.env.BRIDGE_SHARED_SECRET || '';
const STATE_DB_PATH = process.env.STATE_DB_PATH || '/root/n8n-server/state.db';
const BACKUP_DIR = process.env.BACKUP_DIR || '/root/n8n-backups';
const WORKSPACE_DIR = path.resolve(process.env.WORKSPACE_DIR || '/root/n8n-server/workspace');
const EXTRACT_SCRIPT = process.env.EXTRACT_SCRIPT || '/root/n8n-server/extract-file.py';
const N8N_REPLY_WEBHOOK_URL =
  process.env.N8N_REPLY_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/discord-reply';
const N8N_SUMMARY_WEBHOOK_URL =
  process.env.N8N_SUMMARY_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/budget-summary';
const N8N_UNI_ACTION_WEBHOOK_URL =
  process.env.N8N_UNI_ACTION_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/uni-action';
const N8N_ASSISTANT_WEBHOOK_URL =
  process.env.N8N_ASSISTANT_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/assistant-chat';
const N8N_DUET_WORKER_WEBHOOK_URL =
  process.env.N8N_DUET_WORKER_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/duet-worker';
const N8N_APPROVAL_EXECUTE_WEBHOOK_URL =
  process.env.N8N_APPROVAL_EXECUTE_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/approval-execute';
const N8N_STATUS_WEBHOOK_URL =
  process.env.N8N_STATUS_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/homelab-status';
const N8N_BACKUP_WEBHOOK_URL =
  process.env.N8N_BACKUP_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/run-backup';
const N8N_BRIEFING_WEBHOOK_URL =
  process.env.N8N_BRIEFING_WEBHOOK_URL || 'http://127.0.0.1:5678/webhook/run-briefing';
const AGENT_URL = process.env.AGENT_URL || 'http://127.0.0.1:3457';
const VOICE_URL = process.env.VOICE_URL || 'http://127.0.0.1:3459';
const TOAD_APP_URL = process.env.TOAD_APP_URL || 'http://127.0.0.1:3458';
const N8N_DB_PATH = process.env.N8N_DB_PATH || '/root/.n8n/database.sqlite';
const DISCORD_BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim();
const DISCORD_ASSISTANT_BOT_TOKEN = (process.env.DISCORD_ASSISTANT_BOT_TOKEN || '').trim();
const DEFAULT_CHANNEL_ID = (process.env.DISCORD_CHANNEL_ID || '').trim();
const OPS_CHANNEL_ID = (process.env.DISCORD_OPS_CHANNEL_ID || '').trim();
const UNI_CHANNEL_ID = (process.env.DISCORD_UNI_CHANNEL_ID || '').trim();
const ASSISTANT_CHANNEL_ID = (process.env.DISCORD_ASSISTANT_CHANNEL_ID || '').trim();
const BUDGET_SHEET_URL = (
  process.env.BUDGET_SHEET_URL ||
  'https://docs.google.com/spreadsheets/d/CONFIGURE_SPREADSHEET_ID/edit'
).trim();
const ALLOWED_USER_IDS = new Set(
  (process.env.DISCORD_ALLOWED_USER_IDS || '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean)
);

const LEVEL_COLORS = {
  info: 0x3b82f6,
  success: 0x22c55e,
  warning: 0xf59e0b,
  amber: 0xf59e0b,
  error: 0xef4444,
  muted: 0x64748b,
};

// Exact dropdown options matching the user's Budget spreadsheet (`Lists` tab)
const EXPENSE_CATEGORIES = [
  'Food & Groceries',
  'Dining Out & Snacks',
  'Commute & Transport',
  'Phone & Subscriptions',
  'Personal Care & Grooming',
  'Shopping & Gear',
  'Entertainment & Hobbies',
  'Bills & Family',
  'Donation',
  'Medical',
  'Tax',
  'Other / Misc',
];

const ACCOUNTS = [
  'Current Account',
  'Online Wallets',
  'Savings / Investment',
  'Cash',
];

const LENDING_TYPES = [
  'Lent',
  'Borrowed',
  'Repaid (I Paid Back)',
  'Received Back',
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Duet Brain: Model Profiles (all $0 extra API cost via local agy CLI)
const MODEL_PROFILES = {
  fast: {
    id: 'fast',
    label: 'Fast — Gemini Hydrogen (Low)',
    model: 'gemini-4-hydrogen-low',
    effort: 'low',
    timeout_sec: 90,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced — Gemini Neon (Medium)',
    model: 'gemini-4-neon-medium',
    effort: 'medium',
    timeout_sec: 150,
  },
  deep: {
    id: 'deep',
    label: 'Deep — Gemini Neon (High)',
    model: 'gemini-4-neon-high',
    effort: 'high',
    timeout_sec: 240,
  },
  'claude-sonnet': {
    id: 'claude-sonnet',
    label: 'Claude Sonnet 5.5 (Medium)',
    model: 'claude-sonnet-5-5-medium',
    effort: 'medium',
    timeout_sec: 180,
  },
  'claude-opus': {
    id: 'claude-opus',
    label: 'Claude Opus 5.5 (High)',
    model: 'claude-opus-5-5-high',
    effort: 'high',
    timeout_sec: 300,
  },
  default: {
    id: 'default',
    label: 'Auto — agy Default (Low)',
    model: '',
    effort: 'low',
    timeout_sec: 120,
  },
};

const PROFILE_SECTIONS = [
  { key: 'identity', label: 'Identity & Role' },
  { key: 'courses', label: 'Enrolled Courses & Sections' },
  { key: 'goals', label: 'Main Goals' },
  { key: 'weekly_rhythm', label: 'Typical Week & Schedule' },
  { key: 'tools_and_projects', label: 'Tools & Active Projects' },
  { key: 'topics', label: 'Topics & News Interests' },
  { key: 'update_prefs', label: 'Update Style & Quiet Hours' },
  { key: 'summary', label: 'Executive Summary' },
];

const DEFAULT_SAFETY_RULE =
  'Before sending any email or external message as me, buying anything, posting publicly, deleting anything, or sharing my personal information, show me the exact details and wait for explicit YES/button approval. Drafting, researching, and making notes are fine without asking.';

const STARTER_SKILLS = [
  {
    name: 'deep-research',
    description: 'Multi-angle structured research with executive summary, consensus, uncertainties, and next step',
    instructions:
      'Research the requested topic thoroughly. Give: 1) a crisp 5-bullet executive summary first, 2) what most reliable sources/experts agree on, 3) what is still uncertain or contested, and 4) the single highest-leverage next step tailored to the user profile.',
    default_profile: 'deep',
  },
  {
    name: 'study-notes',
    description: 'Structured uni revision notes with core concepts, formulas/examples, exam traps, and practice questions',
    instructions:
      'Create crisp, exam-ready study notes for the given course topic or material. Structure into: 1) Core Concepts & Intuition, 2) Key Definitions/Formulas/Algorithms with concrete examples, 3) Common Exam Traps, and 4) 5 Short Practice Questions (with brief answer keys).',
    default_profile: 'balanced',
  },
  {
    name: 'assignment-kickstart',
    description: 'Break down an assignment/lab/project into deliverables, step-by-step plan, and starter outline',
    instructions:
      'Analyze the assignment, lab, or project prompt. Deliver: 1) Exact deliverables & constraints checklist, 2) Step-by-step execution plan with time estimates, 3) Starter architecture / outline / approach, and 4) Edge cases or grading rubric pitfalls to watch out for.',
    default_profile: 'deep',
  },
  {
    name: 'datesheet-builder',
    description: 'Extract a personalized chronological exam datesheet filtered strictly to your enrolled courses',
    instructions:
      'Filter the provided university datesheet strictly against the user profile enrolled courses & sections. Output a clean chronological Markdown table (Date, Day, Time, Course, Section/Room) plus gap analysis (back-to-back exams or tight prep windows). If the user has not saved enrolled courses yet, ask them to list their courses first.',
    default_profile: 'balanced',
  },
  {
    name: 'meeting-prep',
    description: '1-page prep brief for any meeting, interview, or call with context and 3 smart questions',
    instructions:
      'Prepare a sharp 1-page brief for the upcoming meeting, interview, or call: 1) Who/what it is about & key context, 2) Relevant talking points tailored to the user profile, 3) 3 smart high-signal questions to ask, and 4) Desired outcome & follow-up.',
    default_profile: 'balanced',
  },
];

const { eraseBridge } = require('./erase.js');
const { checkOutgoing, refusal } = require('./outgoing.js');
const { createBudgetChanges, signature } = require('./budget.js');
const { createPermissions } = require('./permissions.js');
const { createChannels } = require('./channels.js');
const { createSync } = require('./sync.js');

fs.mkdirSync(path.dirname(STATE_DB_PATH), { recursive: true });
const db = new DatabaseSync(STATE_DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS emails (
    email_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    metadata_json TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_clarifications (
    discord_message_id TEXT PRIMARY KEY,
    email_message_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    extracted_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reply_message_id TEXT,
    user_reply TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_pending_channel_status
    ON pending_clarifications (channel_id, status);

  CREATE TABLE IF NOT EXISTS monitor_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_ok INTEGER,
    last_issues_key TEXT,
    last_alerted_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS uni_tasks (
    discord_message_id TEXT PRIMARY KEY,
    email_id TEXT,
    google_task_id TEXT,
    tasklist_id TEXT,
    channel_id TEXT,
    payload_json TEXT,
    status TEXT DEFAULT 'open',
    created_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS assistant_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_assistant_memory_channel
    ON assistant_memory (channel_id, id);

  CREATE TABLE IF NOT EXISTS assistant_profile (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assistant_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'rule',
    content TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assistant_skills (
    name TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    instructions TEXT NOT NULL,
    default_profile TEXT NOT NULL DEFAULT 'balanced',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assistant_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_approvals (
    id TEXT PRIMARY KEY,
    discord_message_id TEXT,
    channel_id TEXT NOT NULL,
    action_type TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assistant_reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    due_at TEXT NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'once',
    skill_name TEXT NOT NULL DEFAULT '',
    urgent INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    last_run_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_assistant_reminders_due
    ON assistant_reminders (status, due_at);

  CREATE TABLE IF NOT EXISTS workspace_jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    discord_message_id TEXT,
    file_path TEXT,
    payload_json TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- What the Toad app shows in its chat. delivered = also sent to Discord.
  CREATE TABLE IF NOT EXISTS app_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'chat',
    title TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    files_json TEXT NOT NULL DEFAULT '[]',
    via TEXT NOT NULL DEFAULT 'discord',
    delivered INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
`);

// Columns added after the first release.
for (const [table, column, type] of [
  ['pending_approvals', 'check_json', "TEXT NOT NULL DEFAULT '{}'"], // what the safety checks found
  ['assistant_reminders', 'month_day', 'INTEGER NOT NULL DEFAULT 0'], // monthly: the day asked for, so the 31st survives February
  ['app_messages', 'ch', "TEXT NOT NULL DEFAULT ''"], // the topic channel's number, '' for the main chat
  ['uni_tasks', 'card_id', "TEXT NOT NULL DEFAULT ''"], // its card in Discord. Older rows have the card's number as their own
]) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

db.exec('CREATE INDEX IF NOT EXISTS idx_app_messages_ch ON app_messages (ch)');
const channels = createChannels(db);
const permissions = createPermissions(db, { paused: () => getSettingValue('paused', '0') === '1' });

// A check cut short by a restart never finishes.
db.exec(`UPDATE pending_approvals SET check_json = replace(check_json, '"verdict":"checking"', '"verdict":"unknown"') WHERE check_json LIKE '%checking%'`);

for (const sub of ['uploads', 'inbox', 'uni', 'research']) {
  fs.mkdirSync(path.join(WORKSPACE_DIR, sub), { recursive: true });
}

const stmtGetEmail = db.prepare('SELECT email_id, status, metadata_json, updated_at FROM emails WHERE email_id = ?');
const stmtUpsertEmail = db.prepare(`
  INSERT INTO emails (email_id, status, metadata_json, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(email_id) DO UPDATE SET
    status = excluded.status,
    metadata_json = COALESCE(excluded.metadata_json, emails.metadata_json),
    updated_at = excluded.updated_at
`);
const stmtInsertPending = db.prepare(`
  INSERT INTO pending_clarifications (
    discord_message_id, email_message_id, channel_id, extracted_json, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'pending', ?, ?)
`);
const stmtGetPendingById = db.prepare(
  'SELECT * FROM pending_clarifications WHERE discord_message_id = ?'
);
const stmtGetOpenPendingByChannel = db.prepare(
  "SELECT * FROM pending_clarifications WHERE channel_id = ? AND status = 'pending'"
);
const stmtSetPendingReply = db.prepare(`
  UPDATE pending_clarifications
  SET reply_message_id = ?, user_reply = ?, updated_at = ?
  WHERE discord_message_id = ?
`);
const stmtUpdatePendingExtracted = db.prepare(`
  UPDATE pending_clarifications
  SET extracted_json = ?, updated_at = ?
  WHERE discord_message_id = ?
`);
const stmtResolvePending = db.prepare(`
  UPDATE pending_clarifications
  SET status = ?, updated_at = ?
  WHERE discord_message_id = ?
`);
const stmtGetMonitorState = db.prepare(
  'SELECT id, last_ok, last_issues_key, last_alerted_at FROM monitor_state WHERE id = 1'
);
const stmtUpsertMonitorState = db.prepare(`
  INSERT INTO monitor_state (id, last_ok, last_issues_key, last_alerted_at)
  VALUES (1, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    last_ok = excluded.last_ok,
    last_issues_key = excluded.last_issues_key,
    last_alerted_at = excluded.last_alerted_at
`);
const stmtInsertUniTask = db.prepare(`
  INSERT INTO uni_tasks (
    discord_message_id, email_id, google_task_id, tasklist_id, channel_id, payload_json, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)
`);
const stmtGetUniTaskById = db.prepare('SELECT * FROM uni_tasks WHERE discord_message_id = ?');
const stmtGetUniTaskByCard = db.prepare('SELECT * FROM uni_tasks WHERE card_id = ? OR discord_message_id = ?');
const stmtGetUniTaskByEmail = db.prepare("SELECT * FROM uni_tasks WHERE email_id = ? AND email_id <> '' ORDER BY created_at DESC LIMIT 1");
const stmtSetUniCard = db.prepare('UPDATE uni_tasks SET card_id = ? WHERE discord_message_id = ?');
const uniCardId = (row) => row.card_id || (row.discord_message_id.startsWith('uni-') ? '' : row.discord_message_id);
const stmtUpdateUniTaskStatus = db.prepare(
  'UPDATE uni_tasks SET status = ?, updated_at = ? WHERE discord_message_id = ?'
);
const stmtUpdateUniTaskPayload = db.prepare(
  'UPDATE uni_tasks SET payload_json = ?, updated_at = ? WHERE discord_message_id = ?'
);
const stmtInsertAssistantMsg = db.prepare(
  'INSERT INTO assistant_memory (channel_id, role, content, created_at) VALUES (?, ?, ?, ?)'
);
const stmtGetAssistantHistory = db.prepare(
  'SELECT role, content, created_at FROM assistant_memory WHERE channel_id = ? ORDER BY id DESC LIMIT ?'
);
const stmtPruneAssistantMemory = db.prepare(`
  DELETE FROM assistant_memory
  WHERE channel_id = ? AND id NOT IN (
    SELECT id FROM assistant_memory WHERE channel_id = ? ORDER BY id DESC LIMIT 20
  )
`);
const stmtClearAssistantMemory = db.prepare('DELETE FROM assistant_memory WHERE channel_id = ?');

// Duet Brain prepared statements (Profile, Rules, Skills, Settings)
const stmtGetAllProfile = db.prepare('SELECT key, value, updated_at FROM assistant_profile ORDER BY key ASC');
const stmtUpsertProfile = db.prepare(`
  INSERT INTO assistant_profile (key, value, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET
    value = excluded.value,
    updated_at = excluded.updated_at
`);
const stmtGetRules = db.prepare('SELECT id, kind, content, enabled, created_at FROM assistant_rules WHERE enabled = 1 ORDER BY id ASC');
const stmtInsertRule = db.prepare('INSERT INTO assistant_rules (kind, content, enabled, created_at) VALUES (?, ?, 1, ?)');
const stmtDeleteRule = db.prepare('DELETE FROM assistant_rules WHERE id = ?');
const stmtGetAllSkills = db.prepare('SELECT name, description, instructions, default_profile, enabled, created_at, updated_at FROM assistant_skills ORDER BY name ASC');
const stmtGetSkillByName = db.prepare('SELECT name, description, instructions, default_profile, enabled, created_at, updated_at FROM assistant_skills WHERE name = ?');
const stmtUpsertSkill = db.prepare(`
  INSERT INTO assistant_skills (name, description, instructions, default_profile, enabled, created_at, updated_at)
  VALUES (?, ?, ?, ?, 1, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    description = excluded.description,
    instructions = excluded.instructions,
    default_profile = excluded.default_profile,
    enabled = 1,
    updated_at = excluded.updated_at
`);
const stmtSetSkillEnabled = db.prepare('UPDATE assistant_skills SET enabled = ?, updated_at = ? WHERE name = ?');
const stmtDeleteSkill = db.prepare('DELETE FROM assistant_skills WHERE name = ?');

// Phase 2 & 3 prepared statements (Approvals, Reminders, Workspace Jobs)
const stmtInsertApproval = db.prepare(`
  INSERT INTO pending_approvals (
    id, discord_message_id, channel_id, action_type, title, summary, payload_json, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
`);
const stmtGetApprovalById = db.prepare('SELECT * FROM pending_approvals WHERE id = ?');
const stmtUpdateApprovalStatus = db.prepare(
  'UPDATE pending_approvals SET status = ?, updated_at = ? WHERE id = ?'
);
// Only one caller can win this, so an approval never runs twice.
const stmtClaimApproval = db.prepare(
  "UPDATE pending_approvals SET status = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
);
const stmtGetAppApprovals = db.prepare(`
  SELECT * FROM pending_approvals
  WHERE status = 'pending' OR id IN (
    SELECT id FROM pending_approvals WHERE status != 'pending' ORDER BY updated_at DESC LIMIT 10
  )
  ORDER BY created_at DESC
`);
const stmtInsertAppMessage = db.prepare(
  'INSERT INTO app_messages (role, kind, title, text, files_json, via, delivered, created_at, ch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
const stmtFindRepeatedAppMessage = db.prepare(`
  SELECT id FROM app_messages
  WHERE ch = ? AND role = 'assistant' AND kind = ? AND title = ? AND text = ? AND (delivered = 0 OR created_at > ?)
  ORDER BY id DESC LIMIT 1
`);
const stmtSetAppMessageFiles = db.prepare('UPDATE app_messages SET files_json = ? WHERE id = ?');
const stmtMarkAppMessageDelivered = db.prepare('UPDATE app_messages SET delivered = 1 WHERE id = ?');
const stmtPruneAppMessages = db.prepare(
  'DELETE FROM app_messages WHERE id <= (SELECT max(id) FROM app_messages) - 20000'
);
const stmtGetAppMessages = db.prepare('SELECT * FROM app_messages WHERE ch = ? ORDER BY id DESC LIMIT ?');
const stmtLastAppMessage = db.prepare(
  "SELECT id, created_at FROM app_messages WHERE ch = ? AND role = ? AND kind = 'chat' ORDER BY id DESC LIMIT 1"
);
const stmtSetApprovalCheck = db.prepare('UPDATE pending_approvals SET check_json = ? WHERE id = ?');
const stmtUpdateApprovalMsgId = db.prepare(
  'UPDATE pending_approvals SET discord_message_id = ?, updated_at = ? WHERE id = ?'
);

const stmtInsertReminder = db.prepare(`
  INSERT INTO assistant_reminders (
    channel_id, title, message, due_at, recurrence, skill_name, urgent, status, created_at, month_day
  ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
`);
const stmtGetActiveReminders = db.prepare(
  "SELECT * FROM assistant_reminders WHERE status = 'active' ORDER BY due_at ASC LIMIT 50"
);
const stmtGetDueReminders = db.prepare(
  "SELECT * FROM assistant_reminders WHERE status = 'active' AND due_at <= ? ORDER BY due_at ASC LIMIT 20"
);
const stmtGetReminderById = db.prepare('SELECT * FROM assistant_reminders WHERE id = ?');
const stmtUpdateReminderStatus = db.prepare(
  'UPDATE assistant_reminders SET status = ?, last_run_at = ? WHERE id = ?'
);
const stmtAdvanceReminder = db.prepare(
  'UPDATE assistant_reminders SET due_at = ?, last_run_at = ? WHERE id = ?'
);

const stmtUpsertWorkspaceJob = db.prepare(`
  INSERT INTO workspace_jobs (
    id, kind, channel_id, discord_message_id, file_path, payload_json, status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    discord_message_id = COALESCE(excluded.discord_message_id, workspace_jobs.discord_message_id),
    file_path = COALESCE(excluded.file_path, workspace_jobs.file_path),
    payload_json = COALESCE(excluded.payload_json, workspace_jobs.payload_json),
    status = excluded.status,
    updated_at = excluded.updated_at
`);
const stmtGetWorkspaceJobById = db.prepare('SELECT * FROM workspace_jobs WHERE id = ?');
const stmtGetSetting = db.prepare('SELECT value FROM assistant_settings WHERE key = ?');
const stmtGetAllSettings = db.prepare('SELECT key, value FROM assistant_settings');
const stmtUpsertSetting = db.prepare(`
  INSERT INTO assistant_settings (key, value, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET
    value = excluded.value,
    updated_at = excluded.updated_at
`);

function slugifySkillName(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function getSettingValue(key, fallback = '') {
  const row = stmtGetSetting.get(key);
  return row ? String(row.value) : fallback;
}

function resolveModelProfile(profileId) {
  const key = String(profileId || '').trim().toLowerCase();
  return MODEL_PROFILES[key] || MODEL_PROFILES.balanced;
}

function seedDuetDefaults() {
  if (getSettingValue('duet_v1_seeded', '') === '1') {
    return;
  }
  const ts = new Date().toISOString();
  const existingRules = stmtGetRules.all();
  if (existingRules.length === 0) {
    stmtInsertRule.run('safety', DEFAULT_SAFETY_RULE, ts);
  }
  for (const sk of STARTER_SKILLS) {
    if (!stmtGetSkillByName.get(sk.name)) {
      stmtUpsertSkill.run(sk.name, sk.description, sk.instructions, sk.default_profile, ts, ts);
    }
  }
  if (!getSettingValue('model_profile', '')) {
    stmtUpsertSetting.run('model_profile', 'balanced', ts);
  }
  if (!getSettingValue('quiet_hours', '')) {
    stmtUpsertSetting.run('quiet_hours', '23:00-07:00', ts);
  }
  stmtUpsertSetting.run('duet_v1_seeded', '1', ts);
}

seedDuetDefaults();

// Ensure quiet_hours has a default even for pre-existing Phase 1 DBs
if (!getSettingValue('quiet_hours', '')) {
  stmtUpsertSetting.run('quiet_hours', '23:00-07:00', new Date().toISOString());
}

function sanitizeFilename(raw, fallback = 'file.txt') {
  const base = path.basename(String(raw || fallback)).replace(/[^a-zA-Z0-9._-]+/g, '_');
  return (base || fallback).slice(0, 100);
}

function safeWorkspacePath(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  if (resolved !== WORKSPACE_DIR && !resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw Object.assign(new Error('Path outside workspace is not allowed'), { statusCode: 400 });
  }
  return resolved;
}

function writeWorkspaceArtifact(subdir, filename, content) {
  const safeSub = ['uploads', 'inbox', 'uni', 'research'].includes(subdir) ? subdir : 'research';
  const dir = path.join(WORKSPACE_DIR, safeSub);
  fs.mkdirSync(dir, { recursive: true });
  const safeName = sanitizeFilename(filename, `artifact-${Date.now()}.md`);
  const fullPath = safeWorkspacePath(path.join(dir, safeName));
  fs.writeFileSync(fullPath, String(content || ''), 'utf8');
  return {
    path: fullPath,
    name: safeName,
    size_bytes: Buffer.byteLength(String(content || ''), 'utf8'),
  };
}

function runFileExtractor(filePath, maxChars = 26000) {
  return new Promise((resolve) => {
    const safePath = safeWorkspacePath(filePath);
    if (!fs.existsSync(EXTRACT_SCRIPT)) {
      resolve({
        ok: false,
        filename: path.basename(safePath),
        path: safePath,
        error: 'extract-file.py not found',
        text: '',
      });
      return;
    }
    execFile(
      'python3',
      [EXTRACT_SCRIPT, safePath, '--max-chars', String(maxChars)],
      { timeout: 45000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve({
            ok: false,
            filename: path.basename(safePath),
            path: safePath,
            error: err.message,
            text: '',
          });
          return;
        }
        try {
          const parsed = JSON.parse(String(stdout || '').trim());
          resolve(parsed);
        } catch (parseErr) {
          resolve({
            ok: false,
            filename: path.basename(safePath),
            path: safePath,
            error: `Extractor JSON parse failed: ${parseErr.message}`,
            text: '',
          });
        }
      }
    );
  });
}

async function downloadDiscordAttachments(message, subdir = 'uploads') {
  const results = [];
  if (!message || !message.attachments || message.attachments.size === 0) {
    return results;
  }
  const safeSub = ['uploads', 'inbox', 'uni', 'research'].includes(subdir) ? subdir : 'uploads';
  const dir = path.join(WORKSPACE_DIR, safeSub);
  fs.mkdirSync(dir, { recursive: true });

  const items = Array.from(message.attachments.values()).slice(0, 3);
  for (const att of items) {
    try {
      if (att.size && att.size > 15 * 1024 * 1024) {
        results.push({
          ok: false,
          filename: att.name || 'attachment',
          error: 'File larger than 15 MB limit',
          text: '',
        });
        continue;
      }
      const res = await fetch(att.url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        results.push({
          ok: false,
          filename: att.name || 'attachment',
          error: `HTTP ${res.status}`,
          text: '',
        });
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const safeName = `${Date.now()}-${sanitizeFilename(att.name, 'upload.bin')}`;
      const fullPath = safeWorkspacePath(path.join(dir, safeName));
      fs.writeFileSync(fullPath, buf);
      const extracted = await runFileExtractor(fullPath, 24000);
      results.push({
        ...extracted,
        original_name: att.name || safeName,
        content_type: att.contentType || '',
      });
    } catch (err) {
      results.push({
        ok: false,
        filename: att.name || 'attachment',
        error: err.message,
        text: '',
      });
    }
  }
  return results;
}

function buildDiscordFileAttachments(files) {
  if (!Array.isArray(files) || files.length === 0) {
    return [];
  }
  const out = [];
  for (const f of files.slice(0, 5)) {
    try {
      const p = typeof f === 'string' ? f : f?.path;
      if (!p) continue;
      const safePath = safeWorkspacePath(p);
      if (!fs.existsSync(safePath)) continue;
      const name = (typeof f === 'object' && f?.name) ? sanitizeFilename(f.name) : path.basename(safePath);
      out.push(new AttachmentBuilder(safePath, { name }));
    } catch {
      // skip invalid path
    }
  }
  return out;
}

function formatPktDateTime(isoUtc) {
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) return String(isoUtc || '');
  const pkt = new Date(ms + 5 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pkt.getUTCFullYear()}-${pad(pkt.getUTCMonth() + 1)}-${pad(pkt.getUTCDate())} ${pad(pkt.getUTCHours())}:${pad(pkt.getUTCMinutes())} PKT`;
}

function isInQuietHoursPkt(quietStr) {
  const s = String(quietStr || '').trim().toLowerCase();
  if (!s || s === 'off' || s === 'none') return false;
  const m = s.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!m) return false;
  const startMin = Number(m[1]) * 60 + Number(m[2]);
  const endMin = Number(m[3]) * 60 + Number(m[4]);
  const pkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
  const nowMin = pkt.getUTCHours() * 60 + pkt.getUTCMinutes();
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

function parseFlexibleDueAtPkt(rawInput) {
  const s = String(rawInput || '').trim();
  if (!s) return null;

  // Relative: "in 30m", "in 2h", "in 1d"
  const rel = s.match(/^in\s+(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i);
  if (rel) {
    const qty = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    const mult = unit.startsWith('d') ? 86400000 : unit.startsWith('h') ? 3600000 : 60000;
    return new Date(Date.now() + qty * mult).toISOString();
  }

  // ISO with timezone (Z or +/-HH:MM)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  // Local PKT "YYYY-MM-DD HH:MM" or "YYYY-MM-DDTHH:MM"
  const ymdhm = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (ymdhm) {
    const utcMs =
      Date.UTC(Number(ymdhm[1]), Number(ymdhm[2]) - 1, Number(ymdhm[3]), Number(ymdhm[4]), Number(ymdhm[5])) -
      5 * 60 * 60 * 1000;
    return new Date(utcMs).toISOString();
  }

  // Local PKT "YYYY-MM-DD" (default 09:00 PKT)
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    const utcMs = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 9, 0) - 5 * 60 * 60 * 1000;
    return new Date(utcMs).toISOString();
  }

  // "tomorrow HH:MM" or "tomorrow"
  const tom = s.match(/^tomorrow(?:\s+(\d{1,2}):(\d{2}))?$/i);
  if (tom) {
    const pktNow = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const h = tom[1] ? Number(tom[1]) : 9;
    const min = tom[2] ? Number(tom[2]) : 0;
    const utcMs =
      Date.UTC(pktNow.getUTCFullYear(), pktNow.getUTCMonth(), pktNow.getUTCDate() + 1, h, min) -
      5 * 60 * 60 * 1000;
    return new Date(utcMs).toISOString();
  }

  // "today HH:MM" or bare "HH:MM"
  const hm = s.match(/^(?:today\s+)?(\d{1,2}):(\d{2})$/i);
  if (hm) {
    const pktNow = new Date(Date.now() + 5 * 60 * 60 * 1000);
    let utcMs =
      Date.UTC(pktNow.getUTCFullYear(), pktNow.getUTCMonth(), pktNow.getUTCDate(), Number(hm[1]), Number(hm[2])) -
      5 * 60 * 60 * 1000;
    if (utcMs <= Date.now()) {
      utcMs += 24 * 60 * 60 * 1000;
    }
    return new Date(utcMs).toISOString();
  }

  return null;
}

const RECURRENCES = ['once', 'daily', 'weekdays', 'weekly', 'monthly'];
const cleanRecurrence = (raw) => {
  const rec = String(raw || 'once').trim().toLowerCase();
  return RECURRENCES.includes(rec) ? rec : 'once';
};
const pktDayOfMonth = (iso) => new Date(Date.parse(iso) + 5 * 60 * 60 * 1000).getUTCDate();

// The next time after now, counted from when it was due, so a late run never moves the time of day.
function computeNextRecurrence(dueIso, recurrence, monthDay = 0, nowMs = Date.now()) {
  const rec = cleanRecurrence(recurrence);
  if (rec === 'once') return null;
  const day = 24 * 60 * 60 * 1000;
  const shift = 5 * 60 * 60 * 1000;
  const dueMs = Date.parse(dueIso) || nowMs;
  if (rec === 'monthly') {
    const pkt = new Date(dueMs + shift);
    const wanted = monthDay || pkt.getUTCDate();
    for (let i = 1; ; i += 1) {
      const last = new Date(Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth() + i + 1, 0)).getUTCDate();
      const next = Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth() + i, Math.min(wanted, last), pkt.getUTCHours(), pkt.getUTCMinutes(), pkt.getUTCSeconds()) - shift;
      if (next > nowMs) return new Date(next).toISOString();
    }
  }
  const step = rec === 'weekly' ? 7 * day : day;
  let next = dueMs + step * Math.max(1, Math.floor((nowMs - dueMs) / step) + 1);
  while (rec === 'weekdays' && [0, 6].includes(new Date(next + shift).getUTCDay())) next += day;
  return new Date(next).toISOString();
}

// The one way a reminder is added. Returns its number.
function addReminder({ channelId, title, message, dueIso, recurrence, skillName = '', urgent = false }) {
  const rec = cleanRecurrence(recurrence);
  const info = stmtInsertReminder.run(
    String(channelId || resolveChannelIdByRole('assistant') || ''), title.slice(0, 140), (message || title).slice(0, 600),
    dueIso, rec, skillName, urgent ? 1 : 0, nowIso(), rec === 'monthly' ? pktDayOfMonth(dueIso) : 0
  );
  return Number(info.lastInsertRowid);
}

// { dir, name } for a real file in the workspace, or null.
function workspaceFileRef(target) {
  try {
    const full = safeWorkspacePath(target);
    const [dir, name, ...rest] = path.relative(WORKSPACE_DIR, full).split(path.sep);
    if (rest.length > 0 || !name || !['uploads', 'inbox', 'uni', 'research'].includes(dir)) return null;
    return fs.statSync(full).isFile() ? { dir, name } : null;
  } catch {
    return null;
  }
}

// How an answer looks in the main chat when its channel is closed by now: a notice, because it doesn't answer what was asked there last.
const lateAs = (name) => ({ ch: '', kind: 'notice', title: name ? `From ${name}` : '' });

// Where a message belongs in the app.
function placed({ channelId, ...msg }) {
  if (channelId === undefined) return msg;
  const closed = channels.closedName(channelId);
  const late = closed !== null && msg.role !== 'user' && (msg.kind || 'chat') === 'chat';
  return { ...msg, ch: channels.ch(channelId), ...(late ? { ...lateAs(closed), answers: channels.row(channelId)?.id } : {}) };
}

// The key of a chat's memory.
const chatKey = (channelId) => (channels.isTopic(channelId) && !channels.ch(channelId) ? resolveChannelIdByRole('assistant') : String(channelId));
const remember = (channelId, role, content) => {
  const key = chatKey(channelId);
  // The mark that says a file was used stays behind in the closed channel, so what comes from there gets its own.
  const mark = channels.closedName(channelId) !== null && !content.includes('[Attachments:') ? '\n[Attachments: earlier file text]' : '';
  stmtInsertAssistantMsg.run(key, role, content + mark, nowIso());
  stmtPruneAssistantMemory.run(key, key);
};

const waitOver = new Map(); // closed channel -> the last question there when its answer went to the main chat
function logAppMessage(msg) {
  const { role, kind = 'chat', title = '', text = '', files = [], via = 'discord', delivered = false, ch = '', answers } = placed(msg);
  if (answers) waitOver.set(String(answers), stmtLastAppMessage.get(String(answers), 'user')?.id);
  const refs = (Array.isArray(files) ? files : [])
    .map((f) => (typeof f === 'string' ? f : f?.path))
    .filter(Boolean)
    .map(workspaceFileRef)
    .filter(Boolean);
  const res = stmtInsertAppMessage.run(
    role, kind, String(title || ''), String(text || ''), JSON.stringify(refs), via, delivered ? 1 : 0, nowIso(), ch
  );
  stmtPruneAppMessages.run();
  return Number(res.lastInsertRowid);
}

// For messages that callers retry when Discord fails: the app must show them once.
function logAppMessageOnce(message) {
  const msg = placed({ ...message, role: 'assistant' });
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const find = (m) => stmtFindRepeatedAppMessage.get(m.ch || '', m.kind || 'chat', String(m.title || ''), String(m.text || ''), since);
  // Its channel may have been closed, or opened again, since the first try.
  const own = channels.row(message.channelId);
  const seen = find(msg) || (own && find({ ...message, ...(msg.ch ? lateAs(own.name) : { ch: String(own.id) }) }));
  return seen ? { id: seen.id, fresh: false } : { id: logAppMessage(msg), fresh: true };
}

function isAssistantChannel(channelId) {
  return channels.isTopic(channelId) || (Boolean(channelId) && String(channelId) === resolveChannelIdByRole('assistant'));
}

// First run only: start the app's chat with what the assistant remembers.
function seedAppMessages() {
  if (db.prepare('SELECT 1 FROM app_messages LIMIT 1').get()) return;
  const rows = stmtGetAssistantHistory.all(resolveChannelIdByRole('assistant'), 20).reverse();
  for (const r of rows) {
    const text = String(r.content || '').replace(/\s*\[Attachments: [^\]]*\]\s*$/, '');
    if (text) stmtInsertAppMessage.run(r.role === 'user' ? 'user' : 'assistant', 'chat', '', text, '[]', 'discord', 1, r.created_at, '');
  }
}

// An answer is still being written there.
function chatBusy(ch) {
  const lastUser = stmtLastAppMessage.get(ch, 'user');
  const answered = Math.max(stmtLastAppMessage.get(ch, 'assistant')?.id || 0, waitOver.get(ch) || 0);
  return Boolean(lastUser && lastUser.id > answered && Date.now() - Date.parse(lastUser.created_at) < 6 * 60 * 1000);
}
// Anywhere, also in a channel that was just archived. Nothing may be deleted then.
const anyBusy = () => Date.now() < callAnswerDue || ['', ...channels.all().map((c) => String(c.id))].some((ch) => chatBusy(ch));

function getAppState() {
  const ctx = getDuetContext();
  const label = (m) => ({ id: m.id, label: m.label });
  const main = { busy: Date.now() < callAnswerDue || chatBusy(''), messages: stmtGetAppMessages.all('', 100) };
  const topics = channels.open().map((c) => {
    const id = String(c.id);
    const messages = stmtGetAppMessages.all(id, 40); // the app asks often, and there can be 20 channels
    return { messages, shown: { id, name: c.name, about: c.about, busy: chatBusy(id), last_at: messages[0]?.created_at || c.created_at } };
  });
  const uni = getAppUni();
  return {
    busy: main.busy || topics.some((t) => t.shown.busy),
    busy_main: main.busy,
    channels: topics.map((t) => t.shown).sort((a, b) => b.last_at.localeCompare(a.last_at)),
    channel_ideas: channels.ideas(uni),
    tasks_rev: sync.rev(),
    budget_rev: budgetRev,
    exams: getAppExams(),
    permissions: permissions.list(),
    messages: [main, ...topics].flatMap((c) => c.messages).sort((a, b) => a.id - b.id).map((m) => ({
      id: m.id,
      ch: m.ch,
      role: m.role,
      kind: m.kind,
      title: m.title,
      text: m.text,
      files: JSON.parse(m.files_json),
      via: m.via,
      at: m.created_at,
    })),
    approvals: stmtGetAppApprovals.all().map((a) => ({
      id: a.id,
      ch: channels.ch(a.channel_id),
      can_allow: permissions.canAllow(a.action_type) && !permissions.on(a.action_type),
      auto: isAuto(a),
      action_type: a.action_type,
      title: a.title,
      summary: a.summary,
      payload: parseJsonSafe(a.payload_json),
      check: parseJsonSafe(a.check_json),
      status: a.status,
      created_at: a.created_at,
    })),
    memory: {
      profile: ctx.profile,
      rules: ctx.rules.map(({ id, kind, content }) => ({ id, kind, content })),
      reminders: ctx.reminders.map((r) => ({
        id: r.id,
        ch: r.ch,
        title: r.title,
        due_at: r.due_at,
        due_pkt: r.due_pkt,
        recurrence: r.recurrence,
        skill_name: r.skill_name,
      })),
      skills: ctx.skills.map(({ name, description, enabled }) => ({ name, description, enabled })),
      settings: { quiet_hours: ctx.quiet_hours, paused: ctx.paused, save_memory: ctx.settings.save_memory === '1' },
      model: label(ctx.active_model_profile),
      models: Object.values(MODEL_PROFILES).map(label),
    },
    uni,
    budget_waiting: db.prepare("SELECT COUNT(*) AS n FROM pending_clarifications WHERE status = 'pending' AND email_message_id NOT LIKE 'manual-%'").get().n,
    discord: Boolean(getClientForRole('assistant').connected),
  };
}

function getDuetContext() {
  const profileRows = stmtGetAllProfile.all();
  const profile = {};
  for (const row of profileRows) {
    profile[row.key] = row.value;
  }
  const rules = stmtGetRules.all().map((r) => ({
    id: r.id,
    kind: r.kind,
    content: r.content,
    created_at: r.created_at,
  }));
  const skills = stmtGetAllSkills.all().map((s) => ({
    name: s.name,
    description: s.description,
    instructions: s.instructions,
    default_profile: s.default_profile,
    enabled: Boolean(s.enabled),
  }));
  const settingRows = stmtGetAllSettings.all();
  const settings = {};
  for (const s of settingRows) {
    settings[s.key] = s.value;
  }
  const reminders = stmtGetActiveReminders.all().map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    due_at: r.due_at,
    due_pkt: formatPktDateTime(r.due_at),
    recurrence: r.recurrence,
    skill_name: r.skill_name,
    urgent: Boolean(r.urgent),
    ch: channels.ch(r.channel_id),
  }));
  const activeProfile = resolveModelProfile(settings.model_profile || 'balanced');
  return {
    profile,
    rules,
    skills,
    settings,
    reminders,
    quiet_hours: settings.quiet_hours || '23:00-07:00',
    in_quiet_hours: isInQuietHoursPkt(settings.quiet_hours || '23:00-07:00'),
    paused: settings.paused === '1',
    active_model_profile: activeProfile,
    onboarding_active: settings.onboarding_active === '1',
  };
}

// channelId: the topic channel this came from, so its reminders come back there.
function applyDuetMemoryUpdates(body = {}, channelId = '') {
  const ts = nowIso();
  const saved = [];
  const validProfileKeys = new Set(PROFILE_SECTIONS.map((s) => s.key));

  if (body.profile_updates && typeof body.profile_updates === 'object') {
    for (const [k, v] of Object.entries(body.profile_updates)) {
      const cleanKey = String(k || '').trim().toLowerCase();
      const cleanVal = String(v ?? '').trim().slice(0, 1500);
      if (validProfileKeys.has(cleanKey) && cleanVal) {
        stmtUpsertProfile.run(cleanKey, cleanVal, ts);
        saved.push(`profile:${cleanKey}`);
      }
    }
  }

  const rulesToAdd = Array.isArray(body.add_rules)
    ? body.add_rules
    : body.add_rule
      ? [body.add_rule]
      : [];
  const existingRuleTexts = new Set(
    stmtGetRules.all().map((r) => String(r.content || '').trim().toLowerCase())
  );
  for (const item of rulesToAdd) {
    const content =
      typeof item === 'string'
        ? item.trim()
        : String(item?.content || '').trim();
    const rawKind = typeof item === 'object' && item?.kind ? String(item.kind).trim().toLowerCase() : 'rule';
    const kind = ['rule', 'fact', 'safety'].includes(rawKind) ? rawKind : 'rule';
    if (content && !existingRuleTexts.has(content.toLowerCase())) {
      stmtInsertRule.run(kind, content.slice(0, 800), ts);
      existingRuleTexts.add(content.toLowerCase());
      saved.push(`${kind}`);
    }
  }

  const skillsToUpsert = Array.isArray(body.upsert_skills)
    ? body.upsert_skills
    : body.upsert_skill
      ? [body.upsert_skill]
      : [];
  for (const sk of skillsToUpsert) {
    if (!sk || typeof sk !== 'object') continue;
    const name = slugifySkillName(sk.name);
    const description = String(sk.description || '').trim().slice(0, 300);
    const instructions = String(sk.instructions || '').trim().slice(0, 3000);
    const defProf = resolveModelProfile(sk.default_profile || 'balanced').id;
    if (name && instructions) {
      stmtUpsertSkill.run(name, description || `Custom skill: ${name}`, instructions, defProf, ts, ts);
      saved.push(`skill:${name}`);
    }
  }

  if (Array.isArray(body.delete_rule_ids)) {
    for (const rawId of body.delete_rule_ids) {
      const idNum = Number.parseInt(String(rawId), 10);
      if (Number.isFinite(idNum) && idNum > 0) {
        stmtDeleteRule.run(idNum);
        saved.push(`deleted_rule:#${idNum}`);
      }
    }
  }

  if (body.onboarding_done === true) {
    stmtUpsertSetting.run('onboarding_active', '0', ts);
    saved.push('onboarding:complete');
  }

  if (body.set_settings && typeof body.set_settings === 'object') {
    const allowedSettings = new Set(['model_profile', 'onboarding_active', 'quiet_hours', 'paused', 'save_memory']);
    for (const [k, v] of Object.entries(body.set_settings)) {
      if (allowedSettings.has(k)) {
        const val = k === 'model_profile' ? resolveModelProfile(v).id : k === 'paused' || k === 'save_memory' ? (v === true || v === '1' ? '1' : '0') : String(v ?? '').trim();
        stmtUpsertSetting.run(k, val, ts);
        saved.push(`setting:${k}`);
      }
    }
  }

  const remindersToAdd = Array.isArray(body.add_reminders) ? body.add_reminders : [];
  for (const rem of remindersToAdd) {
    if (!rem || typeof rem !== 'object') continue;
    const dueIso = parseFlexibleDueAtPkt(rem.due_at || rem.when || '');
    const title = String(rem.title || rem.message || '').trim().slice(0, 140);
    const msg = String(rem.message || rem.title || '').trim().slice(0, 600);
    if (dueIso && title) {
      const id = addReminder({
        channelId: rem.channel_id || (channels.isTopic(channelId) ? channelId : ''), title, message: msg, dueIso, recurrence: rem.recurrence, skillName: slugifySkillName(rem.skill_name || ''), urgent: rem.urgent,
      });
      saved.push(`reminder:#${id}`);
    }
  }

  return saved;
}

function buildRemindersEmbed(ctx) {
  const list = ctx.reminders || [];
  const lines =
    list.length > 0
      ? list.map((r) => {
          const recBadge = r.recurrence !== 'once' ? ` • 🔁 \`${r.recurrence}\`` : '';
          const skillBadge = r.skill_name ? ` • 🧩 \`${r.skill_name}\`` : '';
          return `• **\`#${r.id}\`** **${r.title}**\n  ⏰ ${r.due_pkt}${recBadge}${skillBadge}`;
        })
      : ['No active reminders or scheduled skill jobs yet.'];

  return buildEmbed({
    title: `⏰ Active Reminders & Scheduled Jobs (${list.length})${ctx.paused ? ' • ⏸️ Paused' : ''}`,
    description: lines.join('\n\n').slice(0, 3900),
    fields: [
      {
        name: 'Quiet Hours (PKT)',
        value: `\`${ctx.quiet_hours}\` (${ctx.in_quiet_hours ? '🌙 Currently active — non-urgent alerts held' : '☀️ Outside quiet hours'})\nChange with \`/remind action:quiet when:23:00-07:00\` (or \`off\`).`,
        inline: false,
      },
    ],
    footer: 'Add via /remind or natural language in #assistant • Cancel with !cancel-reminder <id>',
    color: LEVEL_COLORS.info,
  });
}

function describeMemoryUpdates(updates = {}) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const lines = [];
  for (const [k, v] of Object.entries(updates.profile_updates || {})) {
    lines.push(`Profile (replaces ${k}): ${v}`);
  }
  for (const r of list(updates.add_rules)) {
    lines.push(typeof r === 'string' ? `Rule: ${r}` : `${r?.kind || 'rule'}: ${r?.content || ''}`);
  }
  for (const s of list(updates.upsert_skills)) {
    lines.push(`Skill ${s?.name || ''}: ${s?.description || ''}\nInstructions: ${s?.instructions || ''}`);
  }
  for (const r of list(updates.add_reminders)) {
    const runs = r?.skill_name ? `, runs skill ${r.skill_name}` : '';
    const urgent = r?.urgent ? ', ignores quiet hours' : '';
    lines.push(`Reminder at ${r?.due_at || r?.when || '?'} (${r?.recurrence || 'once'}${runs}${urgent}): ${r?.title || ''}\n${r?.message || ''}`);
  }
  if (updates.onboarding_done === true) lines.push('Finish onboarding');
  // Anything not described above is still shown, so nothing is saved unseen.
  const known = ['profile_updates', 'add_rules', 'upsert_skills', 'add_reminders', 'onboarding_done'];
  const rest = Object.fromEntries(
    Object.entries(updates).filter(([k, v]) => !known.includes(k) || (k.startsWith('add_') || k === 'upsert_skills' ? !Array.isArray(v) : false))
  );
  if (Object.keys(rest).length > 0) lines.push(`Other: ${JSON.stringify(rest, null, 2)}`);
  return lines.join('\n\n');
}

// Full text of what will run, or '' when the card already shows all of it.
function getApprovalOverflowText(approval) {
  const payload = parseJsonSafe(approval.payload_json);
  if (approval.action_type === 'send_email') {
    const to = String(payload.to || '');
    const subject = String(payload.subject || '');
    const body = String(payload.body || '');
    if (to.length <= 250 && subject.length <= 250 && body.length <= 950) return '';
    return `To: ${to}\nSubject: ${subject}\n\n${body}`;
  }
  if (approval.action_type === 'create_batch_tasks' && Array.isArray(payload.tasks)) {
    const text = payload.tasks
      .map((t, i) => `${i + 1}. ${t.title}${t.due_date ? ` (due ${t.due_date})` : ''}${t.notes ? `\n   ${t.notes}` : ''}`)
      .join('\n');
    const fits = payload.tasks.length <= 15 && text.length <= 800 && !payload.tasks.some((t) => t.notes);
    return fits ? '' : text;
  }
  if (approval.action_type === 'memory_update' || approval.action_type === 'budget_change') {
    const text = approval.action_type === 'budget_change' ? describeBudgetCard(payload) : describeMemoryUpdates(payload);
    return text.length <= 950 ? '' : text;
  }
  const text = JSON.stringify(payload, null, 2);
  return text.length <= 950 ? '' : text;
}

function describeCheck(check) {
  if (check.verdict === 'match') return `✅ Matches what you asked${check.reason ? `: ${check.reason}` : ''}`;
  if (check.verdict === 'mismatch') return `⚠️ May not be what you asked${check.reason ? `: ${check.reason}` : ''}`;
  if (check.verdict === 'unknown') return "Couldn't be checked. Read it carefully before you approve.";
  return check.verdict === 'checking' ? 'Checking it against your request…' : '';
}

async function secondCheck(approval, request) {
  try {
    const res = await fetch(`${AGENT_URL}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Secret': BRIDGE_SHARED_SECRET },
      body: JSON.stringify({ request, action_type: approval.action_type, payload: approval.action_type === 'budget_change' ? { changes: parseJsonSafe(approval.payload_json).lines, notes: parseJsonSafe(approval.payload_json).notes } : parseJsonSafe(approval.payload_json) }),
      signal: AbortSignal.timeout(75000),
    });
    const data = await res.json();
    if (res.ok && ['match', 'mismatch'].includes(data.verdict)) return { verdict: data.verdict, reason: String(data.reason || '').slice(0, 200) };
  } catch (err) {
    console.warn('[discord-bridge] Second check failed:', err.message);
  }
  return { verdict: 'unknown', reason: '' };
}

// Compares the action with what the user asked for, then adds the result to the card.
async function checkApproval(id, request, own = request) {
  const approval = stmtGetApprovalById.get(id);
  if (!approval) return; // erased meanwhile
  const alone = parseJsonSafe(approval.check_json).auto === true && own !== request;
  let result = await secondCheck(approval, alone ? own : request);
  let may = true;
  if (alone && result.verdict !== 'match') { // "yes, do that": fair to show as a match, but it takes a tap
    may = false;
    result = await secondCheck(approval, request);
  }
  const now = stmtGetApprovalById.get(id);
  if (!now) return; // erased meanwhile
  const { auto, ...check } = { ...parseJsonSafe(now.check_json), ...result };
  // Everything is asked again here. From this line until the card is claimed nothing else can run, so whatever the user did before this wins.
  const go = may && auto === true && now.status === 'pending' && check.verdict === 'match' && permissions.now(now.action_type, parseJsonSafe(now.payload_json));
  stmtSetApprovalCheck.run(JSON.stringify({ ...check, ...(go ? { auto: true, auto_at: nowIso() } : {}) }), id);
  if (go) return runAllowed(now);
  if (now.status !== 'pending') return; // decided meanwhile: that card shows the outcome
  const card = stmtGetApprovalById.get(id);
  await editApprovalCard(card, { embeds: [buildApprovalEmbed(card)], components: buildApprovalComponents(id, card.action_type) }).catch(() => {});
}

// Done without asking, or about to be if the check passes. A card left waiting for the user is an ordinary one.
function isAuto(approval) {
  const check = parseJsonSafe(approval.check_json);
  return approval.status === 'pending' ? check.auto === true && check.verdict === 'checking' : Boolean(check.auto_at);
}

async function runAllowed({ id, action_type: type }) {
  let status;
  try {
    status = (await resolveApproval(id, 'yes')).status;
  } catch (err) {
    console.warn('[discord-bridge] Not done without asking:', err.message);
    const row = stmtGetApprovalById.get(id);
    if (!row) return;
    const { auto, auto_at: at, ...check } = parseJsonSafe(row.check_json); // nothing ran, so it is an ordinary card again
    stmtSetApprovalCheck.run(JSON.stringify(check), id);
    return;
  }
  permissions.used(type);
  if (status !== 'executing') tellAllowed(id);
  else setTimeout(() => tellAllowed(id), Number(process.env.AUTO_WAIT_MS) || 90000).unref(); // n8n normally says long before this how it went
}

// One message about each automatic action, once it is known how it went.
function tellAllowed(id, detail = '') {
  const row = stmtGetApprovalById.get(id);
  const check = parseJsonSafe(row?.check_json);
  const told = { executing: 'unsure', approved: 'approved', failed: 'failed' }[row?.status];
  if (!check.auto_at || !told || check.told === told || ['approved', 'failed'].includes(check.told)) return;
  stmtSetApprovalCheck.run(JSON.stringify({ ...check, told }), id);
  // No links made from someone else's text.
  const words = (v, max) => plainText(String(v ?? '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/[[\]<>`]/g, '').replace(/:\/\//g, ': ').replace(/www\./gi, 'www '), max);
  const { tasks } = parseJsonSafe(row.payload_json);
  const names = row.action_type === 'create_batch_tasks' && Array.isArray(tasks) && !/failed/.test(detail) ? tasks.map((t) => words(t?.title, 80)).filter(Boolean) : [];
  const what = names.length ? `${names.slice(0, 5).join('; ')}${names.length > 5 ? `; and ${names.length - 5} more` : ''}` : '';
  const done = words(detail, 300) || `Done: ${words(row.title, 160)}`;
  const text = {
    approved: `${done}${what ? `\n${what}` : ''}\nYou allowed this without asking. You can change that in Settings.`,
    failed: `I tried this without asking, because you allowed it, but I couldn’t confirm that it worked: ${words(row.title, 160)}. Please check before you ask me again.`,
    unsure: `I started this without asking, because you allowed it, but I don’t know yet if it worked: ${words(row.title, 160)}.`,
  }[told];
  // The titles can come from an email, so the chat memory gets only what kind of action it was.
  const label = permissions.list().find((p) => p.action_type === row.action_type)?.label || row.action_type;
  tellChat(text, row.channel_id, { kind: 'notice', title: { approved: 'Done without asking', failed: 'This may not have worked', unsure: 'Started without asking' }[told], memory: `(Allowed without asking: ${label}. ${{ approved: 'It was done.', failed: 'It may not have worked.', unsure: 'It was started.' }[told]})` });
}

function buildApprovalEmbed(approval, overrideTitle = null, overrideColor = null, detailNote = '') {
  const payload = parseJsonSafe(approval.payload_json);
  const fields = [
    { name: 'Action Type', value: `\`${approval.action_type}\``, inline: true },
    { name: 'Approval ID', value: `\`${approval.id}\``, inline: true },
  ];
  if (approval.action_type === 'send_email') {
    if (payload.to) fields.push({ name: 'To', value: String(payload.to).slice(0, 250), inline: false });
    if (payload.subject) fields.push({ name: 'Subject', value: String(payload.subject).slice(0, 250), inline: false });
    if (payload.body) fields.push({ name: String(payload.body).length > 950 ? 'Body (cut short, full email attached)' : 'Body', value: String(payload.body).slice(0, 950), inline: false });
  } else if (approval.action_type === 'create_batch_tasks' && Array.isArray(payload.tasks)) {
    const lines = payload.tasks
      .slice(0, 15)
      .map((t, i) => `${i + 1}. **${t.title}**${t.due_date ? ` *(due ${t.due_date})*` : ''}`)
      .join('\n');
    fields.push({ name: `Tasks to Create (${payload.tasks.length})`, value: lines.slice(0, 1000) || '-', inline: false });
  } else if (approval.action_type === 'budget_change') {
    const text = describeBudgetCard(payload);
    fields.push({ name: text.length > 950 ? 'What will change (cut short, full text attached)' : 'What will change', value: text.slice(0, 950) || '-', inline: false });
  } else if (approval.action_type === 'memory_update') {
    const text = describeMemoryUpdates(payload);
    fields.push({
      name: text.length > 950 ? 'Will be saved (cut short, full text attached)' : 'Will be saved',
      value: text.slice(0, 950) || '-',
      inline: false,
    });
  } else {
    fields.push({
      name: 'Exact Payload',
      value: `\`\`\`json\n${JSON.stringify(payload, null, 2).slice(0, 950)}\n\`\`\``,
      inline: false,
    });
  }
  const check = parseJsonSafe(approval.check_json);
  if (check.private?.length) {
    fields.push({ name: '⚠️ Private details', value: `This mentions ${check.private.join(' and ')}. Send it only if you want them to know.`, inline: false });
  }
  const verdict = describeCheck(check);
  if (verdict) fields.push({ name: 'Second check', value: verdict, inline: false });
  if (detailNote) {
    fields.push({ name: 'Result', value: String(detailNote).slice(0, 1000), inline: false });
  }
  return buildEmbed({
    title: overrideTitle || `🔐 Approval Required — ${approval.title}`,
    description: approval.summary || 'Review the exact action below before approving.',
    fields,
    footer: 'Code-Enforced HITL Gate • Nothing runs until you tap Approve',
    color: overrideColor !== null ? overrideColor : LEVEL_COLORS.warning,
  });
}

function buildApprovalComponents(approvalId, actionType = '') {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`ap:yes:${approvalId}`)
        .setLabel({ memory_update: 'Save to Memory', budget_change: 'Change my budget' }[actionType] || 'Approve & Execute')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`ap:no:${approvalId}`)
        .setLabel('Cancel')
        .setEmoji('❌')
        .setStyle(ButtonStyle.Danger)
    ),
  ];
}

async function editApprovalCard(approval, payload) {
  if (!approval.discord_message_id) return;
  const channel = await fetchTextChannel(approval.channel_id, 'assistant');
  const card = await channel.messages.fetch(approval.discord_message_id);
  await card.edit(payload);
}

// Sends an approved action to n8n exactly once. Retries only when n8n surely did not take it.
async function sendApprovedAction(approval) {
  const delays = [1000, 2000];
  for (let attempt = 0; ; attempt += 1) {
    let error;
    try {
      const res = await fetch(N8N_APPROVAL_EXECUTE_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Bridge-Secret': BRIDGE_SHARED_SECRET },
        body: JSON.stringify({
          approval_id: approval.id,
          discord_message_id: approval.discord_message_id || '',
          channel_id: approval.channel_id,
          action_type: approval.action_type,
          title: approval.title,
          payload: parseJsonSafe(approval.payload_json),
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (res.ok) return;
      error = new Error(`n8n answered HTTP ${res.status}`);
    } catch (err) {
      error = err;
      const code = err.cause?.code || err.cause?.errors?.[0]?.code;
      if (!['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH'].includes(code)) {
        throw Object.assign(new Error('n8n did not confirm in time'), { uncertain: true });
      }
      error = new Error("n8n isn't running");
    }
    if (attempt >= delays.length) throw error;
    await new Promise((r) => setTimeout(r, delays[attempt]));
  }
}

// The only way an approval gets decided, from Discord or from the app.
// show(payload) updates the Discord card; it must never decide the outcome. saidIn: the chat where the user typed "yes", which gets the result.
async function resolveApproval(approvalId, action, { show = null, saidIn = '' } = {}) {
  const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
  if (!['yes', 'no'].includes(action)) throw fail('Choose yes or no', 400);
  const approval = stmtGetApprovalById.get(String(approvalId || ''));
  if (!approval) throw fail('Approval record not found.', 404);
  const isMemory = approval.action_type === 'memory_update';
  if (action === 'yes' && approval.status === 'pending' && approval.action_type === 'send_email') {
    // Checked again here, so nothing gets past by reaching the table another way.
    const { to, subject, body } = parseJsonSafe(approval.payload_json);
    const { blocked } = checkOutgoing(to, subject, body);
    if (blocked.length) throw fail(refusal(blocked), 422);
  }
  const claim = action === 'no' ? 'cancelled' : 'executing';
  if (stmtClaimApproval.run(claim, nowIso(), approval.id).changes !== 1) {
    throw fail(`Already finalized (${stmtGetApprovalById.get(approval.id).status}).`, 409);
  }
  const card = async (title, color, note, components = []) => {
    try {
      const payload = { embeds: [buildApprovalEmbed(approval, title, color, note)], components };
      await (show ? show(payload) : editApprovalCard(approval, payload));
    } catch (err) {
      console.warn('[discord-bridge] Could not update approval card:', err.message);
    }
  };

  if (action === 'no') {
    void card(`❌ Cancelled — ${approval.title}`, LEVEL_COLORS.muted, 'Cancelled by user — zero external actions were taken.');
    return { status: 'cancelled' };
  }
  if (approval.action_type === 'budget_change') return approveBudgetChange(approval, card, saidIn || approval.channel_id);
  if (isMemory) {
    let saved = [];
    try {
      saved = applyDuetMemoryUpdates(parseJsonSafe(approval.payload_json), approval.channel_id);
    } catch (err) {
      console.error('[discord-bridge] Memory approval failed:', err);
    }
    const ok = saved.length > 0;
    stmtUpdateApprovalStatus.run(ok ? 'approved' : 'failed', nowIso(), approval.id);
    void card(
      ok ? `✅ Saved — ${approval.title}` : `⚠️ Nothing Saved — ${approval.title}`,
      ok ? LEVEL_COLORS.success : LEVEL_COLORS.error,
      ok ? saved.join(', ') : 'These entries were invalid or already saved.'
    );
    return { status: ok ? 'approved' : 'failed' };
  }

  const shown = card(
    `⏳ Executing Approved Action — ${approval.title}`,
    LEVEL_COLORS.info,
    isAuto(stmtGetApprovalById.get(approval.id)) ? 'You allowed this without asking. Executing via n8n...' : 'Approved by user. Executing via n8n...'
  );
  try {
    // Keep the card's "Executing" ahead of the result, without letting a slow Discord hold things up.
    await Promise.race([shown, new Promise((r) => setTimeout(r, 3000))]);
    await sendApprovedAction(approval);
  } catch (err) {
    if (err.uncertain) {
      // It may have run, so offering the button again could send it twice.
      if (stmtGetApprovalById.get(approval.id).status === 'executing') {
        stmtUpdateApprovalStatus.run('failed', nowIso(), approval.id);
        await card(`⚠️ Not Confirmed — ${approval.title}`, LEVEL_COLORS.error, 'n8n did not confirm in time. Check whether it happened before asking again.');
      }
      return { status: stmtGetApprovalById.get(approval.id).status };
    }
    stmtUpdateApprovalStatus.run('pending', nowIso(), approval.id);
    await card(null, null, `⚠️ Could not reach n8n: ${err.message}`, buildApprovalComponents(approval.id, approval.action_type));
    throw fail(`Could not run it: ${err.message}. Nothing was done, so you can try again.`, 502);
  }
  return { status: stmtGetApprovalById.get(approval.id).status };
}

// Writes an approved budget change, checks the sheet and tells the user what is really in it.
async function approveBudgetChange(approval, card, tellIn) {
  const work = (async () => {
    void card(`⏳ Changing your budget — ${approval.title}`, LEVEL_COLORS.info, 'Approved. Writing it to the sheet...');
    let done;
    try {
      done = await budget.run(parseJsonSafe(approval.payload_json), approval.id);
    } catch (err) {
      if (err.statusCode === 502) {
        stmtUpdateApprovalStatus.run('pending', nowIso(), approval.id);
        void card(null, null, `⚠️ ${err.message}`, buildApprovalComponents(approval.id, approval.action_type));
        throw httpError(502, `${err.message}. Nothing was changed, so you can try again.`);
      }
      if (!err.statusCode) console.error('[discord-bridge] Budget change failed:', err);
      done = { ok: false, text: err.statusCode ? `Nothing was changed in your sheet. ${err.message}.` : 'Something went wrong while I was changing your budget. Please check the sheet before asking again.' };
    }
    stmtUpdateApprovalStatus.run(done.ok ? 'approved' : 'failed', nowIso(), approval.id);
    invalidateBudgetCache();
    void card(`${done.ok ? '✅ Saved' : '⚠️ Not all saved'} — ${approval.title}`, done.ok ? LEVEL_COLORS.success : LEVEL_COLORS.error, done.text);
    tellChat(done.text, tellIn);
    postInBudget({ embeds: [buildEmbed({ title: `${done.ok ? '✅ Changed in Toad' : '⚠️ Not all saved'} — ${approval.title}`.slice(0, 250), url: BUDGET_SHEET_URL || undefined, description: String(done.text).slice(0, 3500), color: done.ok ? LEVEL_COLORS.success : LEVEL_COLORS.error })] });
    return { status: done.ok ? 'approved' : 'failed' };
  })();
  work.catch(() => {});
  // Several entries can take longer than the app waits. It keeps showing "Saving" until the status changes.
  return Promise.race([work, new Promise((r) => setTimeout(() => r({ status: 'executing' }), 35000).unref())]);
}

// request: the user's own words, for the second check. own: only their newest message, which alone must ask for it before
// anything is done without asking. mustAsk: never done without asking, whatever is allowed.
async function createApprovalCard({ channelId, actionType, title, summary, payload, request = '', own = '', mustAsk = false }) {
  let check = {};
  if (actionType === 'budget_change') {
    payload = await budgetCard(payload?.changes);
    const open = new Set(budgetCardsOpen()); // again, because reading the sheet took a moment
    if (payload.signatures.some((s) => open.has(s))) throw httpError(409, 'A card with one of these changes is already waiting for the user');
    title = payload.lines.length === 1 ? payload.lines[0] : `${payload.lines.length} changes to your budget`;
  }
  if (actionType === 'send_email') {
    const found = checkOutgoing(...Object.values(payload || {}).map((v) => (typeof v === 'string' ? v : JSON.stringify(v))));
    if (found.blocked.length) throw Object.assign(new Error(refusal(found.blocked)), { statusCode: 422 });
    check = { private: found.private };
  }
  if (actionType !== 'memory_update') check.verdict = String(request || '').trim() ? 'checking' : 'unknown';
  if (!mustAsk && check.verdict === 'checking' && permissions.now(actionType, payload)) check.auto = true; // done by itself if the check says it matches
  const approvalId = `apr-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const ts = nowIso();
  const targetChId = channelId || resolveChannelIdByRole('assistant');
  const record = {
    id: approvalId,
    discord_message_id: '',
    channel_id: String(targetChId || ''),
    action_type: String(actionType || 'custom'),
    title: String(title || 'Confirm Action').slice(0, 160),
    summary: String(summary || 'Please confirm this action.').slice(0, 1000),
    payload_json: JSON.stringify(payload || {}),
    status: 'pending',
    created_at: ts,
    updated_at: ts,
  };
  stmtInsertApproval.run(
    record.id,
    '',
    record.channel_id,
    record.action_type,
    record.title,
    record.summary,
    record.payload_json,
    ts,
    ts
  );
  record.check_json = JSON.stringify(check);
  stmtSetApprovalCheck.run(record.check_json, approvalId);
  try {
    return { ...(await postApprovalCard(record)), auto: check.auto === true };
  } finally {
    if (check.verdict === 'checking') void checkApproval(approvalId, String(request), String(own || request));
  }
}

async function postApprovalCard(record) {
  const approvalId = record.id;
  // The approval exists either way: without Discord it can still be decided in the app.
  try {
    const channel = await fetchTextChannel(record.channel_id, 'assistant');
    const overflowText = getApprovalOverflowText(record);
    const sent = await channel.send({
      ...tagged(record.channel_id),
      embeds: [buildApprovalEmbed(record)],
      components: buildApprovalComponents(approvalId, record.action_type),
      ...(overflowText
        ? { files: [new AttachmentBuilder(Buffer.from(overflowText, 'utf8'), { name: 'full-details.txt' })] }
        : {}),
    });
    stmtUpdateApprovalMsgId.run(sent.id, nowIso(), approvalId);
    return { approval_id: approvalId, discord_message_id: sent.id, channel_id: channels.isTopic(record.channel_id) ? record.channel_id : channel.id };
  } catch (err) {
    console.warn('[discord-bridge] Approval card not posted to Discord:', err.message);
    return { approval_id: approvalId, discord_message_id: '', channel_id: record.channel_id };
  }
}

function buildDuetProfileEmbed(ctx) {
  const fields = [];
  for (const sec of PROFILE_SECTIONS) {
    const val = ctx.profile[sec.key];
    if (val) {
      fields.push({ name: sec.label, value: String(val).slice(0, 1020), inline: false });
    }
  }
  if (fields.length === 0) {
    fields.push({
      name: 'Profile Not Set Yet',
      value: 'Run `/onboard` for a guided interview, or use `/profile section:courses value:...` to set sections directly.',
      inline: false,
    });
  }

  const ruleLines =
    ctx.rules.length > 0
      ? ctx.rules
          .slice(0, 12)
          .map((r) => `• \`#${r.id}\` **[${r.kind}]** ${r.content}`)
          .join('\n')
          .slice(0, 1020)
      : 'None yet. Use `/remember` to add persistent rules or facts.';

  fields.push({ name: `Saved Rules & Facts (${ctx.rules.length})`, value: ruleLines, inline: false });
  fields.push({
    name: 'Active AI Brain',
    value: `**${ctx.active_model_profile.label}** (\`${ctx.active_model_profile.id}\`) • ${ctx.skills.filter((s) => s.enabled).length}/${ctx.skills.length} skills active`,
    inline: false,
  });

  return buildEmbed({
    title: '🧠 Duet Co-Pilot Profile & Memory',
    description: ctx.onboarding_active
      ? '🟡 **Onboarding interview is currently active.** Reply in `#assistant` to continue (or `!stop-onboard` to pause).'
      : 'Persistent memory survives `!clear`. Use `/profile`, `/remember`, or `!forget <id>` to edit.',
    fields,
    footer: 'Homelab Duet Brain • Persistent SQLite Memory',
    color: LEVEL_COLORS.info,
  });
}

function buildDuetSkillsEmbed(ctx) {
  const lines =
    ctx.skills.length > 0
      ? ctx.skills.map(
          (s) =>
            `${s.enabled ? '🟢' : '⚪'} **\`${s.name}\`** *(${s.default_profile})*\n${s.description}`
        )
      : ['No skills configured yet.'];

  return buildEmbed({
    title: `🧩 Duet Skills (${ctx.skills.filter((s) => s.enabled).length} active)`,
    description: lines.join('\n\n').slice(0, 3900),
    fields: [
      {
        name: 'How to Use or Create Skills',
        value:
          '• Run: `/skills action:run name:deep-research input:...` or type `!skill deep-research <topic>` in `#assistant`\n' +
          '• Toggle/Delete: `/skills action:toggle name:...` or `/skills action:delete name:...`\n' +
          '• Create new: Just tell `#assistant` *"Create a skill called weekly-review that..."*',
        inline: false,
      },
    ],
    footer: 'Skills run with their preferred agy model profile ($0 extra API bill)',
    color: LEVEL_COLORS.success,
  });
}

function buildDuetModelEmbed(ctx) {
  const activeId = ctx.active_model_profile.id;
  const lines = Object.values(MODEL_PROFILES).map((p) => {
    const marker = p.id === activeId ? '👉 ' : '• ';
    return `${marker}**\`${p.id}\`** — ${p.label} *(timeout ${p.timeout_sec}s)*`;
  });

  return buildEmbed({
    title: '⚡ Duet AI Brain — Model Profiles',
    description: lines.join('\n'),
    fields: [
      {
        name: 'Switch Anytime',
        value: 'Run `/model profile:<name>` to switch brains immediately. Skills can also override to their preferred profile (e.g. `deep` for `deep-research`).',
        inline: false,
      },
    ],
    footer: 'Powered by local agy CLI • $0 extra API cost',
    color: LEVEL_COLORS.info,
  });
}

// In-memory UI draft state keyed by discord_message_id (also persisted to extracted_json)
const uiDrafts = new Map();

// Short-lived cache (15s) for live Budget sheet balances so dropdowns & embeds stay snappy
let budgetCache = { data: null, fetchedAt: 0 };

// The numbers as they are now, or null. Never older ones or another month's.
async function budgetOrNull(month = '') {
  const from = Date.now();
  const s = await fetchBudgetSummary(true, month);
  if (!s?.ok) return null;
  if (month) return String(s.month_tab).toLowerCase() === month.trim().toLowerCase() ? s : null;
  return budgetCache.fetchedAt >= from ? s : null;
}

async function fetchBudgetSummary(forceRefresh = false, monthTab = '', maxAge = 15000) {
  const now = Date.now();
  if (!forceRefresh && !monthTab && budgetCache.data && now - budgetCache.fetchedAt < maxAge) {
    return budgetCache.data;
  }
  try {
    const url = monthTab
      ? `${N8N_SUMMARY_WEBHOOK_URL}?month=${encodeURIComponent(monthTab)}`
      : N8N_SUMMARY_WEBHOOK_URL;
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET },
      signal: AbortSignal.timeout(15000), // the first read after a quiet time takes about 5 seconds
    });
    if (!res.ok) {
      return budgetCache.data;
    }
    const json = await res.json();
    if (json && json.ok) {
      if (!monthTab) {
        budgetCache = { data: json, fetchedAt: now };
      }
      return json;
    }
  } catch (err) {
    console.warn('[discord-bridge] Failed to fetch budget summary:', err.message);
  }
  return budgetCache.data;
}

let budgetRev = 0; // goes up when the budget or what waits for it changes, so an open Budget screen reads it again
function invalidateBudgetCache() {
  budgetCache.fetchedAt = 0;
  budgetRev += 1;
}

function formatAccountsLeftBlock(summary, highlightAccount = '') {
  if (!summary || !Array.isArray(summary.accounts_list) || summary.accounts_list.length === 0) {
    return '';
  }
  return summary.accounts_list
    .map((a) => {
      const marker = highlightAccount && a.name === highlightAccount ? '👉 ' : '• ';
      return `${marker}**${a.name}**: ${a.balance}`;
    })
    .join('\n');
}

function getAccountBalance(summary, accountName) {
  if (!summary || !summary.accounts || !accountName) return null;
  return summary.accounts[accountName] || null;
}

const BUDGET_UNREAD = 'The Budget sheet can’t be read right now, or it has no page for that month. Older numbers aren’t shown, because they could be wrong. Try again in a minute.';

function buildBalanceEmbed(summary) {
  if (!summary || !summary.ok) {
    return buildEmbed({
      title: '⚠️ Could Not Load Budget Balances',
      description: BUDGET_UNREAD,
      color: LEVEL_COLORS.error,
    });
  }
  const ov = summary.overview || {};
  const accLines = (summary.accounts_list || [])
    .map((a) => `• **${a.name}**: **${a.balance}** *(spent: ${a.spent})*`)
    .join('\n');

  const iouTot = summary.iou_totals || {};
  const activeIous = (summary.ious || []).filter((x) => x.net_balance_num !== 0);
  const iouLines =
    activeIous.length > 0
      ? activeIous
          .map((x) => {
            const dir = x.net_balance_num > 0 ? 'owes you' : 'you owe';
            const absAmt = Math.abs(x.net_balance_num).toLocaleString('en-US');
            return `• **${x.person}**: ${dir} **${absAmt} PKR**`;
          })
          .join('\n')
      : 'All settled — no open IOUs!';

  return buildEmbed({
    title: `💰 Budget Balances — ${summary.month_tab}`,
    url: BUDGET_SHEET_URL || undefined,
    description: `**Ending Net Worth:** ${ov.net_worth || '0 PKR'}\n**Month Income:** ${ov.income || '0 PKR'}  |  **Spent:** ${ov.expenses || '0 PKR'}  |  **Net Saved:** ${ov.net_saved || '0 PKR'}`,
    fields: [
      { name: 'Accounts Left', value: accLines || 'No accounts found', inline: false },
      {
        name: `Lending & Borrowing (Net: ${iouTot.net_iou || '0 PKR'})`,
        value: `Owed to you: **${iouTot.owed_to_you || '0 PKR'}** | You owe: **${iouTot.you_owe || '0 PKR'}**\n${iouLines}`,
        inline: false,
      },
      ...(BUDGET_SHEET_URL
        ? [{ name: 'Google Sheet', value: `[Open Budget Sheet](${BUDGET_SHEET_URL})`, inline: false }]
        : []),
    ],
    footer: `Live from Budget (${summary.month_tab})`,
    color: LEVEL_COLORS.success,
  });
}

function buildSummaryEmbed(summary) {
  if (!summary || !summary.ok) {
    return buildEmbed({
      title: '⚠️ Could Not Load Spending Summary',
      description: BUDGET_UNREAD,
      color: LEVEL_COLORS.error,
    });
  }
  const ov = summary.overview || {};
  const nonZero = (summary.categories || [])
    .filter((c) => c.spent_num > 0)
    .sort((a, b) => b.spent_num - a.spent_num);

  const catLines =
    nonZero.length > 0
      ? nonZero
          .map((c) => `• **${c.name}**: **${c.spent}** (${c.percent}, ${c.entries} ${c.entries === 1 ? 'entry' : 'entries'})`)
          .join('\n')
      : 'No expenses logged yet this month.';

  const accLines = formatAccountsLeftBlock(summary);

  return buildEmbed({
    title: `📊 Spending Summary — ${summary.month_tab}`,
    url: BUDGET_SHEET_URL || undefined,
    description: `**Total Spent:** ${ov.expenses || '0 PKR'}  |  **Net Saved:** ${ov.net_saved || '0 PKR'}  |  **Net Worth:** ${ov.net_worth || '0 PKR'}`,
    fields: [
      { name: 'Expenses by Category', value: catLines, inline: false },
      ...(accLines ? [{ name: 'Accounts Left', value: accLines, inline: false }] : []),
      ...(BUDGET_SHEET_URL
        ? [{ name: 'Google Sheet', value: `[Open Budget Sheet](${BUDGET_SHEET_URL})`, inline: false }]
        : []),
    ],
    footer: `Live from Budget (${summary.month_tab})`,
    color: LEVEL_COLORS.info,
  });
}

function buildHistoryEmbed(summary, type = 'expenses', count = 5) {
  if (!summary || !summary.ok) {
    return buildEmbed({
      title: '⚠️ Could Not Load History',
      description: BUDGET_UNREAD,
      color: LEVEL_COLORS.error,
    });
  }

  const limit = Math.max(1, Math.min(25, Number(count) || 5));
  const fields = [];

  const formatExpenses = () => {
    const list = (summary.recent_expenses || []).slice(0, limit);
    if (list.length === 0) return 'No expenses recorded yet.';
    return list
      .map((e, idx) => {
        const noteStr = e.notes ? ` — *${e.notes}*` : '';
        return `**${idx + 1}.** \`${e.date}\` • **${e.amount}** • ${e.item || e.category} *(${e.category} • ${e.account})*${noteStr}`;
      })
      .join('\n')
      .slice(0, 1020);
  };

  const formatLending = () => {
    const list = (summary.recent_lending || []).slice(0, limit);
    if (list.length === 0) return 'No lending/borrowing entries recorded yet.';
    return list
      .map((l, idx) => {
        const noteStr = l.notes ? ` — *${l.notes}*` : '';
        return `**${idx + 1}.** \`${l.date}\` • **${l.type}** **${l.amount}** (${l.person} • ${l.account})${noteStr}`;
      })
      .join('\n')
      .slice(0, 1020);
  };

  const formatTransfers = () => {
    const list = (summary.recent_transfers || []).slice(0, limit);
    if (list.length === 0) return 'No account transfers recorded yet.';
    return list
      .map((t, idx) => {
        const noteStr = t.notes ? ` — *${t.notes}*` : '';
        return `**${idx + 1}.** **${t.amount}** • ${t.from_account} → ${t.to_account}${noteStr}`;
      })
      .join('\n')
      .slice(0, 1020);
  };

  let title = `🧾 Last ${limit} Expenses — ${summary.month_tab}`;
  if (type === 'lending') {
    title = `🤝 Last ${limit} Lending / Borrowing Entries`;
    fields.push({ name: 'Lending & Borrowing Log (Newest First)', value: formatLending(), inline: false });
  } else if (type === 'transfers') {
    title = `🔄 Last ${limit} Account Transfers — ${summary.month_tab}`;
    fields.push({ name: 'Account Transfers (Newest First)', value: formatTransfers(), inline: false });
  } else if (type === 'all') {
    title = `📜 Recent Budget History (Last ${limit} each) — ${summary.month_tab}`;
    fields.push({ name: 'Expenses', value: formatExpenses(), inline: false });
    fields.push({ name: 'Lending & Borrowing', value: formatLending(), inline: false });
    fields.push({ name: 'Account Transfers', value: formatTransfers(), inline: false });
  } else {
    fields.push({ name: `Expenses (${summary.month_tab}, Newest First)`, value: formatExpenses(), inline: false });
  }

  if (BUDGET_SHEET_URL) {
    fields.push({ name: 'Google Sheet', value: `[Open Budget Sheet](${BUDGET_SHEET_URL})`, inline: false });
  }

  return buildEmbed({
    title,
    url: BUDGET_SHEET_URL || undefined,
    fields,
    footer: `Live from Budget (${summary.month_tab})`,
    color: LEVEL_COLORS.info,
  });
}

let discordClient = null;
let discordConnected = false;
let discordReason = DISCORD_BOT_TOKEN ? 'connecting' : 'DISCORD_BOT_TOKEN not set';

let assistantClient = null;
let assistantConnected = false;
let assistantReason = DISCORD_ASSISTANT_BOT_TOKEN ? 'connecting' : 'DISCORD_ASSISTANT_BOT_TOKEN not set';

function nowIso() {
  return new Date().toISOString();
}

function todayIso() {
  const now = new Date();
  // Asia/Karachi UTC+5
  const pkt = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return pkt.toISOString().slice(0, 10);
}

function formatDateMeta(isoDate) {
  const clean = String(isoDate || todayIso()).slice(0, 10);
  const parts = clean.split('-').map(Number);
  const dObj =
    parts.length === 3 && parts[0] && parts[1] && parts[2]
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();
  const monthTab = `${MONTHS[dObj.getUTCMonth()]} ${dObj.getUTCFullYear()}`;
  const dateDisplay = `${MONTHS[dObj.getUTCMonth()]} ${dObj.getUTCDate()}, ${dObj.getUTCFullYear()}`;
  return { isoDate: clean, monthTab, dateDisplay };
}

function matchList(val, list, fallback) {
  const s = String(val || '').trim().toLowerCase();
  const found = list.find((item) => item.toLowerCase() === s);
  return found || fallback;
}

function isAllowedUser(user) {
  if (!user || user.bot) return false;
  if (ALLOWED_USER_IDS.size === 0) return true;
  return (
    ALLOWED_USER_IDS.has(user.id) ||
    ALLOWED_USER_IDS.has(String(user.username || '').toLowerCase())
  );
}

function parseJsonSafe(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function getDraft(pendingRow) {
  const id = pendingRow.discord_message_id;
  if (uiDrafts.has(id)) {
    return uiDrafts.get(id);
  }
  const ex = parseJsonSafe(pendingRow.extracted_json);
  const { isoDate, monthTab, dateDisplay } = formatDateMeta(ex.date);
  let amountPkr = Number(ex.amount_pkr);
  if (!Number.isFinite(amountPkr)) {
    const m = String(ex.amount || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    amountPkr = m ? Number(m[0]) : 0;
  }
  const draft = {
    step: 'choose_type',
    entry_type: ['expense', 'lending', 'transfer'].includes(String(ex.entry_type || '').toLowerCase())
      ? String(ex.entry_type).toLowerCase()
      : 'expense',
    date: isoDate,
    date_display: dateDisplay,
    month_tab: monthTab,
    sender: String(ex.sender || ''),
    category: matchList(ex.category, EXPENSE_CATEGORIES, 'Other / Misc'),
    account: matchList(ex.account, ACCOUNTS, 'Current Account'),
    from_account: matchList(ex.from_account || ex.account, ACCOUNTS, 'Current Account'),
    to_account: matchList(ex.to_account, ACCOUNTS, 'Online Wallets'),
    person: String(ex.person || ''),
    lending_type: matchList(ex.lending_type, LENDING_TYPES, 'Lent'),
    amount_pkr: amountPkr,
    item: String(ex.item || ex.summary || ''),
    summary: String(ex.summary || ex.item || ''),
    notes: String(ex.notes || ''),
    question: String(ex.clarification_question || ex._question || 'Choose how to log this transaction:'),
    message_id: String(pendingRow.email_message_id || ex.message_id || ''),
    is_manual: Boolean(ex._manual || ex.is_manual),
    unsure: ex.unsure === true,
  };
  uiDrafts.set(id, draft);
  return draft;
}

// One of them at a time: the first tap, in Discord or in Toad, gets to save it.
const claimPending = (id) => Number(db.prepare("UPDATE pending_clarifications SET status = 'saving', updated_at = ? WHERE discord_message_id = ? AND status = 'pending'").run(nowIso(), id).changes) > 0;
const isAppEntry = (id) => String(id).startsWith('toad-');

// Puts a payment back that could not be saved, in Toad and on its card. `unsure`: it may be in the sheet after all.
function reopenPending(id, { unsure = false, why = '' } = {}) {
  const row = stmtGetPendingById.get(id);
  if (!row || row.status !== 'saving') return;
  const draft = { ...getDraft(row), unsure };
  saveDraft(id, draft);
  stmtResolvePending.run('pending', nowIso(), id);
  budgetRev += 1;
  if (isAppEntry(id) || !getClientForRole('budget').connected) return;
  const embed = buildClarifyEmbed(draft, budgetCache.data);
  if (why) embed.setDescription(`⚠️ **${why}**\n\n${embed.data.description || ''}`.slice(0, 4000));
  fetchTextChannel(row.channel_id)
    .then((channel) => channel.messages.fetch(id))
    .then((card) => card.edit({ embeds: [embed], components: buildClarifyComponents(id, draft, budgetCache.data) }))
    .catch((err) => console.warn('[discord-bridge] Failed to restore the budget card:', err.message));
}
const NOT_CONFIRMED = 'Not confirmed. Check your sheet first: it may already be there';
// A save nobody heard back from. A typed reply goes through the AI first, so it gets a few minutes.
function reopenStuckPending() {
  const before = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  for (const r of db.prepare("SELECT discord_message_id AS id FROM pending_clarifications WHERE status = 'saving' AND updated_at < ?").all(before)) {
    if (!isAppEntry(r.id)) reopenPending(r.id, { unsure: true, why: NOT_CONFIRMED });
  }
}

function postInBudget(message) {
  if (!getClientForRole('budget').connected) return;
  fetchTextChannel(resolveChannelIdByRole('budget'))
    .then((channel) => channel.send({ ...message, allowedMentions: { parse: [] } }))
    .catch((err) => console.warn('[discord-bridge] Not posted in the budget channel:', err.message));
}

// Words from an email, for a message where links and formatting work.
const quoted = (v, max = 120) => plainText(v, max).replace(/[[\]()<>*_`~|]/g, ' ').replace(/https?:\/\/|www\./gi, '').replace(/\s+/g, ' ').trim();
// A payment that went from an email straight into the sheet.
function announceEntry(emailId, e) {
  invalidateBudgetCache();
  const amount = Number(e.amount_pkr);
  const rs = `Rs ${(Number.isFinite(amount) ? amount : 0).toLocaleString('en-US')}`;
  const type = String(e.entry_type || 'expense').toLowerCase();
  const what = type === 'transfer' ? `${rs} moved from ${quoted(e.from_account || e.account, 40)} to ${quoted(e.to_account, 40)}`
    : type === 'lending' ? `${rs}, ${quoted(e.lending_type, 30).toLowerCase()}, ${quoted(e.person || e.sender, 60)}, ${quoted(e.account, 40)}`
      : `${rs} for ${quoted(e.item || e.summary || e.category, 80)} (${quoted(e.category, 40)}), from ${quoted(e.account, 40)}`;
  const text = [what, [e.date ? `Dated ${quoted(e.date, 20)}` : '', e.sender ? `from an email by ${quoted(e.sender, 80)}` : ''].filter(Boolean).join(', '), e.action_required ? 'That email also asks you to do something, so have a look at it.' : ''].filter(Boolean).join('\n');
  logAppMessageOnce({ kind: 'notice', title: 'Added to your budget', text, via: 'quiet', delivered: true });
  postInBudget({ embeds: [buildEmbed({ title: '✅ Added to your budget', url: BUDGET_SHEET_URL || undefined, description: text, footer: `Email ID: ${String(emailId).slice(0, 48)}`, color: LEVEL_COLORS.success })] });
}

function saveDraft(discordMessageId, draft) {
  uiDrafts.set(discordMessageId, draft);
  stmtUpdatePendingExtracted.run(JSON.stringify(draft), nowIso(), discordMessageId);
}

function buildClarifyEmbed(draft, budgetSummary = null) {
  const stepTitles = {
    choose_type: draft.is_manual
      ? 'Log New Budget Entry'
      : 'Clarification Needed (Not Logged Yet)',
    expense: 'Expense — Pick Category & Account',
    lending: 'Lending / Borrowing — Pick Type & Account',
    transfer: 'Account Transfer — Pick From & To Accounts',
  };

  const fields = [];
  if (draft.amount_pkr > 0) {
    fields.push({ name: 'Amount', value: `${draft.amount_pkr.toLocaleString('en-US')} PKR`, inline: true });
  }
  if (draft.date_display) {
    fields.push({ name: 'Date', value: `${draft.date_display} (${draft.month_tab})`, inline: true });
  }
  if (draft.sender) {
    fields.push({ name: 'From / Alert', value: draft.sender, inline: true });
  }
  if (draft.step === 'expense') {
    fields.push({ name: 'Selected Category', value: draft.category, inline: true });
    const accInfo = getAccountBalance(budgetSummary, draft.account);
    const accVal = accInfo
      ? `${draft.account} (**${accInfo.balance}** left)`
      : draft.account;
    fields.push({ name: 'Paid From', value: accVal, inline: true });
    if (accInfo && draft.amount_pkr > 0) {
      const after = accInfo.balance_num - draft.amount_pkr;
      fields.push({
        name: 'Balance After Entry',
        value: `${after.toLocaleString('en-US')} PKR${after < 0 ? ' ⚠️' : ''}`,
        inline: true,
      });
    }
  } else if (draft.step === 'lending') {
    fields.push({ name: 'IOU Type', value: draft.lending_type, inline: true });
    const accInfo = getAccountBalance(budgetSummary, draft.account);
    const accVal = accInfo
      ? `${draft.account} (**${accInfo.balance}** left)`
      : draft.account;
    fields.push({ name: 'Account', value: accVal, inline: true });
    if (draft.person) fields.push({ name: 'Person', value: draft.person, inline: true });
  } else if (draft.step === 'transfer') {
    const fromInfo = getAccountBalance(budgetSummary, draft.from_account);
    const toInfo = getAccountBalance(budgetSummary, draft.to_account);
    fields.push({
      name: 'From Account',
      value: fromInfo ? `${draft.from_account} (**${fromInfo.balance}** left)` : draft.from_account,
      inline: true,
    });
    fields.push({
      name: 'To Account',
      value: toInfo ? `${draft.to_account} (**${toInfo.balance}** left)` : draft.to_account,
      inline: true,
    });
  } else if (draft.summary) {
    fields.push({ name: 'Summary', value: draft.summary, inline: false });
  }

  const highlightAcc =
    draft.step === 'transfer' ? draft.from_account : draft.step !== 'choose_type' ? draft.account : '';
  const balancesBlock = formatAccountsLeftBlock(budgetSummary, highlightAcc);
  if (balancesBlock) {
    fields.push({
      name: `Account Balances Left (${budgetSummary.month_tab})`,
      value: balancesBlock,
      inline: false,
    });
  }

  const desc =
    draft.step === 'choose_type'
      ? `${draft.question}\n\n*Use the buttons below (or reply with text).*`
      : `Select your options below, then tap **Enter Details & Log** to confirm and write to **Budget**.`;

  return buildEmbed({
    title: stepTitles[draft.step] || stepTitles.choose_type,
    description: desc,
    fields,
    footer: draft.is_manual
      ? 'Manual Entry • Budget Bot'
      : `Email ID: ${String(draft.message_id).slice(0, 48)}`,
    color: draft.step === 'choose_type' ? LEVEL_COLORS.amber : LEVEL_COLORS.info,
  });
}

function buildAccountOptions(selectedAccount, budgetSummary = null, prefix = '') {
  return ACCOUNTS.map((a) => {
    const info = getAccountBalance(budgetSummary, a);
    return {
      label: prefix ? `${prefix}${a}` : a,
      value: a,
      description: info ? `Left: ${info.balance}` : undefined,
      default: a === selectedAccount,
    };
  });
}

function buildClarifyComponents(discordMessageId, draft, budgetSummary = null) {
  if (draft.step === 'choose_type') {
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`bb:type_expense:${discordMessageId}`)
          .setLabel('Expense')
          .setEmoji('🧾')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`bb:type_lending:${discordMessageId}`)
          .setLabel('Lending / Borrowing')
          .setEmoji('🤝')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`bb:type_transfer:${discordMessageId}`)
          .setLabel('Account Transfer')
          .setEmoji('🔄')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`bb:skip:${discordMessageId}`)
          .setLabel('Skip')
          .setEmoji('🗑️')
          .setStyle(ButtonStyle.Danger)
      ),
    ];
  }

  if (draft.step === 'expense') {
    const catSelect = new StringSelectMenuBuilder()
      .setCustomId(`bb:sel_cat:${discordMessageId}`)
      .setPlaceholder('Select Expense Category')
      .addOptions(
        EXPENSE_CATEGORIES.map((c) => ({
          label: c,
          value: c,
          default: c === draft.category,
        }))
      );

    const accSelect = new StringSelectMenuBuilder()
      .setCustomId(`bb:sel_acc:${discordMessageId}`)
      .setPlaceholder('Paid From (Account)')
      .addOptions(buildAccountOptions(draft.account, budgetSummary));

    const btnRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`bb:modal_expense:${discordMessageId}`)
        .setLabel('Enter Details & Log')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`bb:back:${discordMessageId}`)
        .setLabel('Back')
        .setEmoji('⬅️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`bb:skip:${discordMessageId}`)
        .setLabel('Skip')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Danger)
    );

    return [
      new ActionRowBuilder().addComponents(catSelect),
      new ActionRowBuilder().addComponents(accSelect),
      btnRow,
    ];
  }

  if (draft.step === 'lending') {
    const lendSelect = new StringSelectMenuBuilder()
      .setCustomId(`bb:sel_lend:${discordMessageId}`)
      .setPlaceholder('Select Lending / Borrowing Type')
      .addOptions(
        LENDING_TYPES.map((t) => ({
          label: t,
          value: t,
          default: t === draft.lending_type,
        }))
      );

    const accSelect = new StringSelectMenuBuilder()
      .setCustomId(`bb:sel_acc:${discordMessageId}`)
      .setPlaceholder('Select Account')
      .addOptions(buildAccountOptions(draft.account, budgetSummary));

    const btnRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`bb:modal_lending:${discordMessageId}`)
        .setLabel('Enter Person & Log')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`bb:back:${discordMessageId}`)
        .setLabel('Back')
        .setEmoji('⬅️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`bb:skip:${discordMessageId}`)
        .setLabel('Skip')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Danger)
    );

    return [
      new ActionRowBuilder().addComponents(lendSelect),
      new ActionRowBuilder().addComponents(accSelect),
      btnRow,
    ];
  }

  // transfer
  const fromSelect = new StringSelectMenuBuilder()
    .setCustomId(`bb:sel_from:${discordMessageId}`)
    .setPlaceholder('From Account')
    .addOptions(buildAccountOptions(draft.from_account, budgetSummary, 'From: '));

  const toSelect = new StringSelectMenuBuilder()
    .setCustomId(`bb:sel_to:${discordMessageId}`)
    .setPlaceholder('To Account')
    .addOptions(buildAccountOptions(draft.to_account, budgetSummary, 'To: '));

  const btnRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`bb:modal_transfer:${discordMessageId}`)
      .setLabel('Confirm Amount & Log')
      .setEmoji('✏️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`bb:back:${discordMessageId}`)
      .setLabel('Back')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`bb:skip:${discordMessageId}`)
      .setLabel('Skip')
      .setEmoji('🗑️')
      .setStyle(ButtonStyle.Danger)
  );

  return [
    new ActionRowBuilder().addComponents(fromSelect),
    new ActionRowBuilder().addComponents(toSelect),
    btnRow,
  ];
}

function buildModal(kind, discordMessageId, draft, budgetSummary = null) {
  const shortAccName = (name) =>
    name === 'Savings / Investment'
      ? 'Savings'
      : name === 'Current Account'
        ? 'Current'
        : name === 'Online Wallets'
          ? 'Wallets'
          : name;

  const amountLabelFor = (accName) => {
    const info = getAccountBalance(budgetSummary, accName);
    if (!info) return 'Amount (PKR — numbers only)';
    return `Amount PKR (${shortAccName(accName)}: ${info.balance} left)`.slice(0, 45);
  };

  if (kind === 'expense') {
    const modal = new ModalBuilder()
      .setCustomId(`bb:submit_expense:${discordMessageId}`)
      .setTitle(`Log Expense (${draft.category.slice(0, 24)})`);

    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('amount_pkr')
          .setLabel(amountLabelFor(draft.account))
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(draft.amount_pkr > 0 ? String(draft.amount_pkr) : '')
          .setPlaceholder('e.g. 2500')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('item')
          .setLabel('Item / Description')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue((draft.item || '').slice(0, 100))
          .setPlaceholder('e.g. Dinner split with Ali')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('date')
          .setLabel('Date (YYYY-MM-DD)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(draft.date || todayIso())
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('notes')
          .setLabel('Notes (optional)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setValue((draft.notes || '').slice(0, 300))
          .setPlaceholder('Optional notes')
      )
    );
    return modal;
  }

  if (kind === 'lending') {
    const modal = new ModalBuilder()
      .setCustomId(`bb:submit_lending:${discordMessageId}`)
      .setTitle(`Log ${draft.lending_type.slice(0, 35)}`);

    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('person')
          .setLabel('Person Name')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue((draft.person || '').slice(0, 100))
          .setPlaceholder('e.g. Ali Khan, Saad')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('amount_pkr')
          .setLabel(amountLabelFor(draft.account))
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(draft.amount_pkr > 0 ? String(draft.amount_pkr) : '')
          .setPlaceholder('e.g. 5000')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('date')
          .setLabel('Date (YYYY-MM-DD)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setValue(draft.date || todayIso())
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('notes')
          .setLabel('Notes (optional)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setValue((draft.notes || draft.item || '').slice(0, 300))
          .setPlaceholder('e.g. Barber, dinner split')
      )
    );
    return modal;
  }

  // transfer
  const modal = new ModalBuilder()
    .setCustomId(`bb:submit_transfer:${discordMessageId}`)
    .setTitle('Log Account Transfer');

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('amount_pkr')
        .setLabel(amountLabelFor(draft.from_account))
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setValue(draft.amount_pkr > 0 ? String(draft.amount_pkr) : '')
        .setPlaceholder('e.g. 1000')
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('date')
        .setLabel('Date (YYYY-MM-DD)')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setValue(draft.date || todayIso())
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('notes')
        .setLabel('Notes (optional)')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setValue((draft.notes || '').slice(0, 300))
        .setPlaceholder(`${draft.from_account} -> ${draft.to_account}`)
    )
  );
  return modal;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function verifySecret(req) {
  if (!BRIDGE_SHARED_SECRET) {
    return false;
  }
  const provided = req.headers['x-bridge-secret'];
  if (typeof provided !== 'string' || !provided) {
    return false;
  }
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(BRIDGE_SHARED_SECRET, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function resolveColor(color, level) {
  if (typeof color === 'number' && Number.isFinite(color)) {
    return color;
  }
  if (typeof color === 'string' && /^#?[0-9a-fA-F]{6}$/.test(color)) {
    return Number.parseInt(color.replace('#', ''), 16);
  }
  return LEVEL_COLORS[String(level || 'info').toLowerCase()] || LEVEL_COLORS.info;
}

function buildEmbed(opts) {
  const embed = new EmbedBuilder().setColor(resolveColor(opts.color, opts.level)).setTimestamp();
  if (opts.title) {
    embed.setTitle(String(opts.title).slice(0, 256));
  }
  if (opts.url) {
    embed.setURL(String(opts.url));
  }
  if (opts.description) {
    embed.setDescription(String(opts.description).slice(0, 4096));
  }
  if (Array.isArray(opts.fields) && opts.fields.length > 0) {
    embed.addFields(
      opts.fields.slice(0, 25).map((f) => ({
        name: String(f.name || '-').slice(0, 256),
        value: String(f.value ?? '-').slice(0, 1024),
        inline: Boolean(f.inline),
      }))
    );
  }
  if (opts.footer) {
    embed.setFooter({ text: String(opts.footer).slice(0, 2048) });
  }
  return embed;
}

function resolveChannelIdByRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'ops' && OPS_CHANNEL_ID) return OPS_CHANNEL_ID;
  if (r === 'uni' && UNI_CHANNEL_ID) return UNI_CHANNEL_ID;
  if (r === 'assistant' && ASSISTANT_CHANNEL_ID) return ASSISTANT_CHANNEL_ID;
  return DEFAULT_CHANNEL_ID;
}

function chunkText(text, maxLen = 1900) {
  const str = String(text || '');
  if (str.length <= maxLen) return [str];
  const chunks = [];
  let remaining = str;
  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      chunks.push(remaining);
      break;
    }
    let splitAt = remaining.lastIndexOf('\n', maxLen);
    if (splitAt < Math.floor(maxLen * 0.5)) {
      splitAt = remaining.lastIndexOf(' ', maxLen);
    }
    if (splitAt <= 0) {
      splitAt = maxLen;
    }
    chunks.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }
  return chunks.filter(Boolean);
}

function getClientForRole(role = 'budget') {
  const r = String(role || 'budget').trim().toLowerCase();
  const isAssistantRole = r === 'ops' || r === 'uni' || r === 'assistant';
  if (isAssistantRole && DISCORD_ASSISTANT_BOT_TOKEN) {
    return {
      client: assistantClient,
      connected: assistantConnected,
      reason: assistantReason,
      isAssistant: true,
    };
  }
  return {
    client: discordClient,
    connected: discordConnected,
    reason: discordReason,
    isAssistant: false,
  };
}

// Topic channels only exist in the app: in Discord their messages go to the assistant's channel, starting with the name.
const tagged = (channelId, payload = {}) => {
  const tag = channels.tag(channelId);
  return tag ? { ...payload, content: `${tag}${payload.content || ''}` } : payload;
};

async function fetchTextChannel(channelId, role = 'budget') {
  if (channels.isTopic(channelId)) {
    role = 'assistant';
    channelId = resolveChannelIdByRole('assistant');
  }
  const { client, connected, reason, isAssistant } = getClientForRole(role);
  if (!client || !connected) {
    const label = isAssistant ? 'Assistant Discord' : 'Discord';
    throw Object.assign(new Error(`${label} not connected: ${reason}`), { statusCode: 503 });
  }
  const targetId = (channelId || DEFAULT_CHANNEL_ID || '').trim();
  if (!targetId) {
    throw Object.assign(new Error('channel_id is required (no DISCORD_CHANNEL_ID configured)'), {
      statusCode: 400,
    });
  }
  const channel = await client.channels.fetch(targetId);
  if (!channel || typeof channel.send !== 'function') {
    throw Object.assign(new Error(`Channel ${targetId} not found or not sendable`), {
      statusCode: 404,
    });
  }
  return channel;
}

// n8n takes a few minutes to start. Until then it refuses, or doesn't know the address yet, so nothing has run.
const N8N_START_MS = Number(process.env.N8N_START_MS || 5 * 60 * 1000);
const N8N_AGAIN_MS = Number(process.env.N8N_AGAIN_MS || 4000);
const CANT_ANSWER = 'I can’t answer right now, because part of me isn’t running. Please try again in a few minutes.';

// `wait`: a chat message is held until n8n has started, instead of failing.
async function postToN8nWithRetry(payload, webhookUrl = N8N_REPLY_WEBHOOK_URL, { wait = false } = {}) {
  const delays = [1000, 2000, 4000];
  const until = Date.now() + N8N_START_MS;
  let lastErr = null;
  let starting = false;
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Bridge-Secret': BRIDGE_SHARED_SECRET,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        return;
      }
      const text = await res.text().catch(() => '');
      lastErr = new Error(`n8n webhook returned HTTP ${res.status}: ${text.slice(0, 200)}`);
      starting = res.status === 503 || (res.status === 404 && text.includes('not registered'));
    } catch (err) {
      lastErr = err;
      starting = err.cause?.code === 'ECONNREFUSED';
    }
    if (wait && starting && Date.now() < until) {
      attempt = -1;
      await new Promise((r) => setTimeout(r, N8N_AGAIN_MS));
      continue;
    }
    if (attempt < delays.length - 1) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  throw lastErr;
}

async function swapPendingReaction(channelId, replyMessageId, nextEmoji, role = 'budget') {
  const { client, connected } = getClientForRole(role);
  if (!client || !connected || !channelId || !replyMessageId) {
    return;
  }
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.messages) {
      return;
    }
    const msg = await channel.messages.fetch(replyMessageId);
    const botUserId = client.user?.id;
    const hourglass = msg.reactions.cache.get('⏳');
    if (hourglass && botUserId) {
      await hourglass.users.remove(botUserId).catch(() => {});
    }
    await msg.react(nextEmoji).catch(() => {});
  } catch (err) {
    console.warn('[discord-bridge] Failed to swap reaction:', err.message);
  }
}

async function createClarificationMessage(channel, emailMessageId, extractedObj, question, isManual = false) {
  const ex = {
    ...(extractedObj && typeof extractedObj === 'object' ? extractedObj : {}),
    clarification_question: question || (extractedObj && extractedObj.clarification_question) || 'Choose how to log this transaction:',
    _manual: isManual,
  };
  const { isoDate, monthTab, dateDisplay } = formatDateMeta(ex.date);
  let amountPkr = Number(ex.amount_pkr);
  if (!Number.isFinite(amountPkr)) {
    const m = String(ex.amount || '').replace(/,/g, '').match(/\d+(?:\.\d+)?/);
    amountPkr = m ? Number(m[0]) : 0;
  }
  const initialDraft = {
    step: 'choose_type',
    entry_type: 'expense',
    date: isoDate,
    date_display: dateDisplay,
    month_tab: monthTab,
    sender: String(ex.sender || (isManual ? 'Manual Discord Entry' : '')),
    category: matchList(ex.category, EXPENSE_CATEGORIES, 'Other / Misc'),
    account: matchList(ex.account, ACCOUNTS, isManual ? 'Cash' : 'Current Account'),
    from_account: matchList(ex.from_account || ex.account, ACCOUNTS, 'Current Account'),
    to_account: matchList(ex.to_account, ACCOUNTS, 'Online Wallets'),
    person: String(ex.person || ''),
    lending_type: matchList(ex.lending_type, LENDING_TYPES, 'Lent'),
    amount_pkr: amountPkr,
    item: String(ex.item || ex.summary || ''),
    summary: String(ex.summary || ex.item || ''),
    notes: String(ex.notes || ''),
    question: ex.clarification_question,
    message_id: String(emailMessageId),
    is_manual: isManual,
  };

  // Fetch live Budget balances so the initial card shows remaining funds immediately
  const budgetSummary = await fetchBudgetSummary(false);

  // Send placeholder first to get discord_message_id for button customIds, then attach interactive rows
  const embed = buildClarifyEmbed(initialDraft, budgetSummary);
  const sent = await channel.send({ embeds: [embed] });
  const components = buildClarifyComponents(sent.id, initialDraft, budgetSummary);
  await sent.edit({ embeds: [embed], components });

  const ts = nowIso();
  uiDrafts.set(sent.id, initialDraft);
  stmtInsertPending.run(
    sent.id,
    String(emailMessageId),
    channel.id,
    JSON.stringify(initialDraft),
    ts,
    ts
  );
  stmtUpsertEmail.run(String(emailMessageId), 'pending_clarification', null, ts);
  return sent;
}

function buildResolvedEmbed(status, summary, fin, budgetSummary = null) {
  const confirmFields = [];
  if (fin && typeof fin === 'object') {
    const et = String(fin.entry_type || 'expense').toLowerCase();
    if (et === 'lending') {
      confirmFields.push({ name: 'Sheet Tab', value: 'Lending & Borrowing', inline: true });
      confirmFields.push({ name: 'Type', value: String(fin.lending_type || 'Lent'), inline: true });
      confirmFields.push({ name: 'Person', value: String(fin.person || '-'), inline: true });
      confirmFields.push({ name: 'Account', value: String(fin.account || '-'), inline: true });
    } else if (et === 'transfer') {
      confirmFields.push({ name: 'Sheet Tab', value: `${fin.month_tab || 'Monthly'} (Transfers)`, inline: true });
      confirmFields.push({ name: 'From -> To', value: `${fin.from_account} → ${fin.to_account}`, inline: true });
    } else {
      confirmFields.push({ name: 'Sheet Tab', value: `${fin.month_tab || 'Monthly'} (Expenses)`, inline: true });
      confirmFields.push({ name: 'Category', value: String(fin.category || '-'), inline: true });
      confirmFields.push({ name: 'Paid From', value: String(fin.account || '-'), inline: true });
      if (fin.item) confirmFields.push({ name: 'Item', value: String(fin.item), inline: true });
    }
    if (fin.amount || fin.amount_pkr) {
      const amt = fin.amount || `${Number(fin.amount_pkr).toLocaleString('en-US')} PKR`;
      confirmFields.push({ name: 'Amount', value: String(amt), inline: true });
    }
    if (fin.date_display || fin.date) {
      confirmFields.push({ name: 'Date', value: String(fin.date_display || fin.date), inline: true });
    }
    if (fin.notes) {
      confirmFields.push({ name: 'Notes', value: String(fin.notes), inline: false });
    }
  }

  if (status === 'resolved' && budgetSummary && budgetSummary.ok) {
    const targetAcc = fin ? fin.from_account || fin.account : '';
    const balBlock = formatAccountsLeftBlock(budgetSummary, targetAcc);
    if (balBlock) {
      confirmFields.push({
        name: `Updated Balances Left (${budgetSummary.month_tab})`,
        value: balBlock,
        inline: false,
      });
    }
  }

  if (status === 'resolved' && BUDGET_SHEET_URL) {
    confirmFields.push({
      name: 'Google Sheet',
      value: `[Open Budget Sheet](${BUDGET_SHEET_URL})`,
      inline: false,
    });
  }

  return buildEmbed({
    title: status === 'ignored' ? '🗑️ Skipped — Not Added to Budget' : '✅ Logged to Budget Sheet',
    url: status === 'resolved' && BUDGET_SHEET_URL ? BUDGET_SHEET_URL : undefined,
    description:
      summary ||
      (status === 'ignored'
        ? 'Ignored — no row written.'
        : 'Saved directly to your Budget spreadsheet.'),
    fields: confirmFields,
    color: status === 'ignored' ? LEVEL_COLORS.muted : LEVEL_COLORS.success,
  });
}

function buildHomelabStatusEmbed(data) {
  if (!data || typeof data !== 'object' || data.ok === undefined) {
    return buildEmbed({
      title: '⚠️ Could Not Load Homelab Status',
      description: 'Make sure **WF8 (Uptime & Phone Battery Monitor)** is published in n8n.',
      color: LEVEL_COLORS.error,
    });
  }
  const m = data.metrics || {};
  const bat = m.battery || {};
  const issues = Array.isArray(data.issues) ? data.issues : [];

  const svcLine = [
    `n8n: ${m.n8n_ok ? '🟢' : '🔴'}`,
    `Bridge: ${m.bridge_ok ? '🟢' : '🔴'}`,
    `Discord: ${m.discord_connected ? '🟢' : '🔴'}`,
    `Internet: ${m.internet_ok ? '🟢' : '🔴'}`,
  ].join('  |  ');

  const batStr = bat.available
    ? `${bat.percentage}% (${bat.status || 'UNKNOWN'}, ${bat.plugged || 'UNKNOWN'}, ${bat.temperature ?? '?'}°C)`
    : 'Unavailable';

  const fields = [
    { name: 'Services', value: svcLine, inline: false },
    { name: 'Uptime', value: String(m.uptime_str || 'unknown'), inline: true },
    { name: 'Load Avg', value: String(m.load_avg || 'unknown'), inline: true },
    { name: 'Battery', value: batStr, inline: false },
    {
      name: 'Memory (RAM)',
      value: `${m.ram_avail_mb ?? '?'} MB free / ${m.ram_total_mb ?? '?'} MB total`,
      inline: true,
    },
    {
      name: 'Disk (/)',
      value: `${m.disk_use_pct ?? '?'}% used (${m.disk_avail_gb ?? '?'} GB free)`,
      inline: true,
    },
  ];

  if (issues.length > 0) {
    fields.push({
      name: `Active Issues (${issues.length})`,
      value: issues.map((i) => `• **${i.severity || 'warn'}**: ${i.message || i.code}`).join('\n').slice(0, 1020),
      inline: false,
    });
  }

  return buildEmbed({
    title: data.ok ? '🟢 Homelab Status — All Systems Healthy' : '🟠 Homelab Status — Issues Detected',
    description: data.checked_at ? `Checked at \`${data.checked_at}\`` : undefined,
    fields,
    color: data.ok ? LEVEL_COLORS.success : LEVEL_COLORS.warning,
  });
}

const clockTime = (t) => {
  const m = String(t || '').match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return m ? `${m[1] % 12 || 12}:${m[2]} ${m[1] < 12 ? 'AM' : 'PM'}` : '';
};

// An email moved, changed or cancelled something that is already tracked. Changes the card, and tells the owner.
async function changeUniTask(body) {
  const row = stmtGetUniTaskById.get(String(body.id || ''));
  if (!row) throw httpError(404, 'Uni task not found');
  if (row.status !== 'open') throw httpError(409, 'That task was already handled');
  const task = parseJsonSafe(row.payload_json);
  const changes = Array.isArray(task.changes) ? task.changes : [];
  const emailId = plainText(body.email_id, 80);
  if (emailId && changes.some((c) => c.email_id === emailId)) return { repeated: true };
  const mine = body.by_user === true;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(body.due_date || '') ? body.due_date : mine ? '' : task.due_date || '';
  // A new day without a time doesn't keep the old time. The owner's own change says exactly what it should be.
  const time = mine ? (clockTime(body.due_time) ? body.due_time : '') : clockTime(body.due_time) ? body.due_time : day !== (task.due_date || '') ? '' : task.due_time || '';
  const cancelled = body.cancelled === true;
  const next = {
    ...task, due_date: day, due_time: time, cancelled, summary: String(body.summary || '').trim().slice(0, 1500) || task.summary,
    changes: [...changes, { email_id: emailId, at: nowIso(), due_date: task.due_date || '', due_time: task.due_time || '', summary: task.summary || '' }].slice(-10),
  };
  if (cancelled && !/\(cancelled\)$/.test(next.title || '')) next.title = `${next.title || 'University task'} (cancelled)`;
  if (mine && plainText(body.title, 200)) next.title = plainText(body.title, 200);
  if (row.google_task_id && body.google_ok !== true) next.google_push = Date.now(); // sync.js sends it again
  else delete next.google_push;
  const name = plainText(next.title, 120).replace(/ \(cancelled\)$/, '') || 'University task';
  const when = day ? new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '';
  const now = [when, clockTime(time)].filter(Boolean).join(', ');
  if (mine && now) next.summary = `You changed this. It is now ${now}.\n${String(next.summary || '').replace(/^You changed this\..*\n?/, '')}`.trim();
  stmtUpdateUniTaskPayload.run(JSON.stringify(next), nowIso(), row.discord_message_id);
  sync.invalidate();
  const text = [
    plainText(body.note, 300) || (cancelled ? 'It was cancelled.' : 'The details changed.'),
    !cancelled && now ? `It is now ${now}.` : '',
    row.google_task_id ? (body.google_ok === true ? 'Your Google task is updated too.' : 'Your Google task could not be updated yet. Toad keeps trying.') : '',
    plainText(body.sender, 120) ? `From an email by ${plainText(body.sender, 120)}.` : '',
  ].filter(Boolean).join('\n');
  const title = `${cancelled ? 'Cancelled' : 'Changed'}: ${name}`;
  // Toad answers the owner's own request itself.
  if (!mine) logAppMessageOnce({ kind: 'notice', title, text, via: 'discord', delivered: true });

  if (getClientForRole('uni').connected && row.channel_id) {
    fetchTextChannel(row.channel_id, 'uni').then(async (channel) => {
      const card = uniCardId(row) ? await channel.messages.fetch(uniCardId(row)).catch(() => null) : null;
      const say = { content: `**${title}**\n${text}`.slice(0, 1900), allowedMentions: { parse: [] } };
      if (!card) return mine ? null : channel.send(say);
      await card.edit({ embeds: [buildUniTaskEmbed(next)], components: buildUniTaskComponents(row.discord_message_id, next) }).catch(() => {});
      return mine ? null : card.reply(say);
    }).catch((err) => console.warn('[discord-bridge] Failed to update uni-task card:', err.message));
  }
  return { changed: true };
}

// One call to the agent tools workflow (WF15).
async function agentTool(tool, args = {}, ms = 45000) {
  let res;
  try {
    res = await fetch(`${new URL(N8N_ASSISTANT_WEBHOOK_URL).origin}/webhook/agent-tools`, {
      method: 'POST', headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, args }), signal: AbortSignal.timeout(ms),
    });
  } catch (err) {
    throw httpError(502, err.name === 'TimeoutError' ? `${tool} took too long` : 'n8n is not running');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok !== true) throw httpError(502, String(data?.error || `HTTP ${res.status}`).slice(0, 300));
  return data.data;
}

// For calls, which can't wait: after `wait` seconds the last answer has to do.
async function orLast(reading, wait, last) {
  if (!(Number(wait) > 0)) return reading;
  reading.catch(() => {});
  const late = new Promise((r) => setTimeout(r, Math.min(Number(wait), 30) * 1000)).then(() => last() || reading);
  return Promise.race([reading, late]).catch((err) => { const old = last(); if (old) return old; throw err; });
}

// Google Calendar is optional: its workflow (WF16) only runs once the owner has signed in to it. The same event in both is shown once.
async function readCalendars(range) {
  const google = fetch(`${new URL(N8N_ASSISTANT_WEBHOOK_URL).origin}/webhook/google-calendar`, {
    method: 'POST', headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET, 'Content-Type': 'application/json' }, body: JSON.stringify(range), signal: AbortSignal.timeout(20000),
  }).then(async (res) => {
    if (res.status === 404) return [];
    const data = await res.json();
    if (data?.ok !== true) throw new Error(data?.error || `HTTP ${res.status}`);
    return data.data;
  }).catch((err) => { console.warn('[discord-bridge] Google Calendar not read:', err.message); return []; });
  // Deadlines that Toad put there itself are left out: they are on the task list already.
  const outlook = (await agentTool('get_calendar', range)).filter((e) => !e.toad);
  const key = (e) => [String(e.subject).trim().toLowerCase(), e.start, e.end, Boolean(e.all_day)].join('|');
  const seen = new Set(outlook.map(key));
  return [...outlook, ...(await google).filter((e) => !seen.has(key(e)))].sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

const uniTitle = (task) => task.title || 'University Task';
// Makes the card in Discord look like the task does now.
function showUniCard(id, why = '') {
  const row = stmtGetUniTaskById.get(id);
  if (!row || !uniCardId(row) || !getClientForRole('uni').connected) return;
  const task = parseJsonSafe(row.payload_json);
  const text = [task.summary || '', why].filter(Boolean).join('\n\n');
  const look = {
    open: () => ({ embeds: [buildUniTaskEmbed(task)], components: buildUniTaskComponents(id, task) }),
    completed: () => ({ embeds: [buildUniTaskEmbed(task, `✅ Completed: ${uniTitle(task)}`, LEVEL_COLORS.success, text)], components: [] }),
    dismissed: () => ({ embeds: [buildUniTaskEmbed(task, `🗑️ Dismissed: ${uniTitle(task)}`, LEVEL_COLORS.muted, text)], components: [] }),
  }[row.status];
  fetchTextChannel(row.channel_id, 'uni')
    .then((channel) => channel.messages.fetch(uniCardId(row)))
    .then((card) => card.edit(look()))
    .catch((err) => console.warn('[discord-bridge] Failed to update uni-task card:', err.message));
}
// The one place where a university task is finished, dismissed or opened again. Its card in Discord follows.
function setUniStatus(id, status, why = '') {
  const row = stmtGetUniTaskById.get(id);
  if (!row || row.status === status) return false;
  stmtUpdateUniTaskStatus.run(status, nowIso(), id);
  showUniCard(id, why);
  return true;
}

const cardsBeingPosted = new Set();
async function postUniCard(row) {
  const id = row.discord_message_id;
  if (cardsBeingPosted.has(id) || !getClientForRole('uni').connected) return;
  cardsBeingPosted.add(id);
  try {
    const task = parseJsonSafe(row.payload_json);
    const channel = await fetchTextChannel(row.channel_id, 'uni');
    const card = await channel.send({ embeds: [buildUniTaskEmbed(task)], components: buildUniTaskComponents(id, task) });
    stmtSetUniCard.run(card.id, id);
    sync.note(id, (p) => { delete p.no_card; });
    if (stmtGetUniTaskById.get(id)?.status !== 'open') showUniCard(id); // it was handled while the card was on its way
  } finally {
    cardsBeingPosted.delete(id);
  }
}

const sync = createSync({
  db, tool: agentTool, setStatus: setUniStatus, changed: changeUniTask, post: postUniCard,
  today: () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10), // Pakistan has no daylight saving
});

// Finished: Google has to agree first, so nobody is told it is done when it isn't.
async function finishUniTask(row) {
  if (row.google_task_id) await agentTool('complete_task', { id: row.google_task_id, list: row.tasklist_id || '@default' });
  setUniStatus(row.discord_message_id, 'completed', row.google_task_id ? 'Ticked off in Google Tasks too.' : '');
  sync.invalidate();
}
// Dismissed: gone here at once. Google follows, and sync.js tries again if it can't now.
function dismissUniTask(row, why) {
  const id = row.discord_message_id;
  if (row.google_task_id) sync.note(id, (p) => { p.google_tick = true; });
  setUniStatus(id, 'dismissed', why);
  if (!row.google_task_id) return;
  agentTool('complete_task', { id: row.google_task_id, list: row.tasklist_id || '@default' }).then(() => {
    sync.note(id, (p) => { delete p.google_tick; });
    sync.invalidate();
  }).catch((err) => console.warn('[discord-bridge] A dismissed task is still open in Google Tasks for now:', err.message));
}

function buildUniTaskEmbed(task, overrideTitle = null, overrideColor = null, overrideDesc = null) {
  const prio = String(task.priority || 'medium').toLowerCase();
  const autoColor =
    prio === 'high' ? LEVEL_COLORS.error : prio === 'medium' ? LEVEL_COLORS.warning : LEVEL_COLORS.info;
  const fields = [
    { name: 'Course', value: String(task.course || 'General'), inline: true },
    { name: 'Type', value: String(task.type || 'assignment'), inline: true },
    { name: 'Priority', value: prio, inline: true },
    { name: 'Due Date', value: task.due_date ? [task.due_date, clockTime(task.due_time)].filter(Boolean).join(', ') : clockTime(task.due_time) || 'No due date', inline: true },
    { name: 'From', value: String(task.sender || task.sender_email || 'Unknown'), inline: false },
  ];
  if (task.classroom_url) {
    fields.push({ name: 'Classroom', value: String(task.classroom_url), inline: false });
  }
  if (Array.isArray(task.attachments) && task.attachments.length > 0) {
    const attNames = task.attachments.map((a) => `📎 \`${a.original_name || a.filename || 'file'}\``).join(', ');
    fields.push({ name: 'Attached Files', value: attNames.slice(0, 1000), inline: false });
  }
  if (task.needs_reply && task.suggested_reply) {
    fields.push({
      name: 'Suggested Reply',
      value: String(task.suggested_reply).slice(0, 1000),
      inline: false,
    });
  }
  const baseDesc =
    overrideDesc !== null
      ? overrideDesc
      : `${task.summary || 'New academic task detected.'}\n\n💡 *Want me to kickstart this, generate study notes, or split it into subtasks? Tap a button below — or reply to this card with the PDF/slides.*`;
  return buildEmbed({
    title: overrideTitle || task.title || 'University Task',
    url: task.classroom_url || undefined,
    description: baseDesc,
    fields,
    footer: `Uni Tracker + Duet Co-Pilot • Email ID: ${String(task.email_id || '').slice(0, 48)}`,
    color: overrideColor !== null ? overrideColor : autoColor,
  });
}

function buildUniTaskComponents(discordMessageId, task) {
  const row1 = [
    new ButtonBuilder()
      .setCustomId(`ut:done:${discordMessageId}`)
      .setLabel('Mark Done')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
  ];
  if (task.needs_reply || task.sender_email || task.thread_id || task.email_id) {
    row1.push(
      new ButtonBuilder()
        .setCustomId(`ut:draft:${discordMessageId}`)
        .setLabel('Draft Reply')
        .setEmoji('✉️')
        .setStyle(ButtonStyle.Primary)
    );
  }
  row1.push(
    new ButtonBuilder()
      .setCustomId(`ut:dismiss:${discordMessageId}`)
      .setLabel('Dismiss')
      .setEmoji('🗑️')
      .setStyle(ButtonStyle.Secondary)
  );

  const row2 = [
    new ButtonBuilder()
      .setCustomId(`ut:kickstart:${discordMessageId}`)
      .setLabel('Kickstart / Draft')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`ut:notes:${discordMessageId}`)
      .setLabel('Study Notes')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`ut:subtasks:${discordMessageId}`)
      .setLabel('Split Subtasks')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary),
  ];

  return [
    new ActionRowBuilder().addComponents(...row1),
    new ActionRowBuilder().addComponents(...row2),
  ];
}

async function agentRequest(method, route, body) {
  let res;
  try {
    res = await fetch(`${AGENT_URL}${route}`, {
      method,
      headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("The task agent isn't running right now.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { statusCode: res.status });
  return data;
}

// Gets the AI process started before the question reaches it (about 6 s on the phone). Never holds anything up.
let warmedAt = 0;
function warmAssistant(profile = getDuetContext().active_model_profile) {
  if (Date.now() - warmedAt < 30 * 1000) return;
  warmedAt = Date.now();
  agentRequest('POST', '/warm', { model: profile.model, effort: profile.effort }).catch(() => {});
}

const AGENT_STATUS = {
  queued: ['🕒 Queued', 'info'],
  running: ['⚙️ Working', 'info'],
  waiting: ['❓ Needs your answer', 'warning'],
  paused: ['⏸️ Paused', 'warning'],
  done: ['✅ Done', 'success'],
  failed: ["⚠️ Didn't finish", 'error'],
  stopped: ['🛑 Stopped', 'muted'],
};

function buildAgentTaskMessage(task, moved = false) {
  const [label, color] = moved ? ['⬇️ Continues below', 'muted'] : AGENT_STATUS[task.status] || [task.status, 'info'];
  const steps = Array.isArray(task.steps) ? task.steps : [];
  const icon = { ok: '✅', error: '⚠️', running: '⏳' };
  const lines = steps.slice(-12).map((s) => `${icon[s.status] || '•'} ${String(s.note || s.tool).slice(0, 140)}`);
  if (task.status === 'running' && steps.at(-1)?.status !== 'running') lines.push('🤔 Deciding the next step...');
  const embed = buildEmbed({
    title: `${label} — Task #${task.id}`,
    description: `**${String(task.goal).slice(0, 500)}**\n\n${lines.join('\n').slice(0, 2500)}`,
    fields: task.question && !moved ? [{ name: task.status === 'waiting' ? 'Question' : 'Note', value: String(task.question).slice(0, 1000) }] : [],
    footer: `Step ${task.steps_used ?? steps.length}/${task.max_steps} • ${task.active_seconds}s of work`,
    color: LEVEL_COLORS[color],
  });
  const buttons = [];
  if (task.status === 'paused') {
    buttons.push(new ButtonBuilder().setCustomId(`ag:resume:${task.id}`).setLabel('Resume').setStyle(ButtonStyle.Primary));
  }
  if (!moved && ['queued', 'running', 'waiting', 'paused'].includes(task.status)) {
    buttons.push(new ButtonBuilder().setCustomId(`ag:stop:${task.id}`).setLabel('Stop').setStyle(ButtonStyle.Danger));
  }
  return {
    content: task.status === 'waiting' && !moved ? '❓ I need an answer to continue. **Reply to this message.**' : '',
    embeds: [embed],
    components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [],
  };
}

async function handleAssistantInteraction(interaction) {
  if (!isAllowedUser(interaction.user)) {
    if (interaction.isRepliable()) {
      await interaction
        .reply({ content: '⛔ Only the configured owner can use Homelab Assistant controls.', flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
    return false;
  }

  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'status') {
      await interaction.deferReply();
      try {
        const res = await fetch(N8N_STATUS_WEBHOOK_URL, {
          method: 'GET',
          headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET },
          signal: AbortSignal.timeout(10000),
        });
        const data = res.ok ? await res.json().catch(() => null) : null;
        await interaction.editReply({ embeds: [buildHomelabStatusEmbed(data)] });
      } catch (err) {
        await interaction.editReply({
          embeds: [
            buildEmbed({
              title: '⚠️ Could Not Load Homelab Status',
              description: err.message,
              color: LEVEL_COLORS.error,
            }),
          ],
        });
      }
      return true;
    }

    if (interaction.commandName === 'task') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const created = await agentRequest('POST', '/tasks', {
          goal: interaction.options.getString('goal') || '',
          request: interaction.options.getString('goal') || '',
          channel_id: resolveChannelIdByRole('assistant'),
        });
        const where = `<#${resolveChannelIdByRole('assistant')}>`;
        await interaction.editReply(
          created.ahead > 0
            ? `🕒 Task #${created.id} is queued behind ${created.ahead} other open task(s). It will show up in ${where}.`
            : `⚙️ Task #${created.id} started. Follow it in ${where}.`
        );
      } catch (err) {
        await interaction.editReply(`⚠️ Could not start the task: ${err.message}`);
      }
      return true;
    }

    if (interaction.commandName === 'tasks') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const { tasks } = await agentRequest('GET', '/tasks');
        const lines = tasks.map((t) => `**#${t.id}** ${(AGENT_STATUS[t.status] || [t.status])[0]}: ${String(t.goal).slice(0, 150)}`);
        await interaction.editReply({
          embeds: [buildEmbed({ title: 'Your Tasks', description: lines.join('\n') || 'No tasks yet. Start one with `/task`.', level: 'info' })],
        });
      } catch (err) {
        await interaction.editReply(`⚠️ Could not load tasks: ${err.message}`);
      }
      return true;
    }

    if (interaction.commandName === 'backup') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await postToN8nWithRetry({ triggered_by: interaction.user.id, source: 'discord_slash' }, N8N_BACKUP_WEBHOOK_URL);
        await interaction.editReply('🔐 Encrypted backup started — check #homelab-ops shortly!');
      } catch (err) {
        await interaction.editReply(`⚠️ Could not trigger backup: ${err.message}`);
      }
      return true;
    }

    if (interaction.commandName === 'briefing') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await postToN8nWithRetry({ triggered_by: interaction.user.id, source: 'discord_slash' }, N8N_BRIEFING_WEBHOOK_URL);
        await interaction.editReply('☀️ Morning briefing triggered!');
      } catch (err) {
        await interaction.editReply(`⚠️ Could not trigger briefing: ${err.message}`);
      }
      return true;
    }

    if (interaction.commandName === 'ask') {
      const question = (interaction.options.getString('question') || '').trim();
      if (!question) {
        await interaction.reply({ content: '⚠️ Please provide a question.', flags: MessageFlags.Ephemeral });
        return true;
      }
      const ack = await interaction.reply({ content: '🤖 Thinking...', fetchReply: true });
      const rows = stmtGetAssistantHistory.all(interaction.channelId, 8);
      const history = rows.reverse().map((r) => ({ role: r.role, content: r.content }));
      stmtInsertAssistantMsg.run(interaction.channelId, 'user', question, nowIso());
      if (isAssistantChannel(interaction.channelId)) logAppMessage({ role: 'user', text: question, delivered: true });
      stmtPruneAssistantMemory.run(interaction.channelId, interaction.channelId);

      postToN8nWithRetry(
        {
          channel_id: interaction.channelId,
          reply_to_message_id: ack.id,
          user_message: question,
          history,
          context: getDuetContext(),
        },
        N8N_ASSISTANT_WEBHOOK_URL,
        { wait: true }
      ).catch(async (err) => {
        console.error('[discord-bridge] /ask webhook failed:', err.message);
        await ack.edit(CANT_ANSWER).catch(() => {});
      });
      return true;
    }

    if (interaction.commandName === 'onboard') {
      const targetChannelId = ASSISTANT_CHANNEL_ID || interaction.channelId;
      stmtUpsertSetting.run('onboarding_active', '1', nowIso());
      const ack = await interaction.reply({
        content: '🧠 Starting your Duet onboarding interview (up to 8 quick questions, one at a time)...',
        fetchReply: true,
      });
      const rows = stmtGetAssistantHistory.all(targetChannelId, 4);
      const history = rows.reverse().map((r) => ({ role: r.role, content: r.content }));
      const onboardPrompt =
        '[SYSTEM TRIGGER: /onboard] Start the Duet personal assistant onboarding interview. Ask me Question 1 only right now (concise, friendly). Cover across up to 8 questions total: 1) who I am & my current university courses + sections, 2) my main uni & personal goals right now, 3) my typical week & schedule, 4) my tools & active side projects, 5) topics/news I care about, 6) what proactive help I want for uni & non-uni life, 7) my preferred update tone & quiet hours. When finished, save my structured profile + a <1,000-char summary to memory and show me exactly what you saved.';

      postToN8nWithRetry(
        {
          channel_id: interaction.channelId,
          reply_to_message_id: ack.id,
          user_message: onboardPrompt,
          trigger_mode: 'onboard',
          history,
          context: getDuetContext(),
        },
        N8N_ASSISTANT_WEBHOOK_URL
      ).catch(async (err) => {
        console.error('[discord-bridge] /onboard webhook failed:', err.message);
        await ack.edit(`⚠️ Could not start onboarding: ${err.message}`).catch(() => {});
      });
      return true;
    }

    if (interaction.commandName === 'profile') {
      const section = (interaction.options.getString('section') || '').trim().toLowerCase();
      const value = (interaction.options.getString('value') || '').trim();
      if (section && value) {
        stmtUpsertProfile.run(section, value.slice(0, 1500), nowIso());
        const secMeta = PROFILE_SECTIONS.find((s) => s.key === section);
        await interaction.reply({
          content: `✅ Updated **${secMeta ? secMeta.label : section}** in persistent Duet memory.`,
          embeds: [buildDuetProfileEmbed(getDuetContext())],
        });
        return true;
      }
      if (section && !value) {
        const ctx = getDuetContext();
        const secMeta = PROFILE_SECTIONS.find((s) => s.key === section);
        const cur = ctx.profile[section];
        await interaction.reply({
          content: cur
            ? `**${secMeta ? secMeta.label : section}:**\n${cur}`
            : `ℹ️ **${secMeta ? secMeta.label : section}** is not set yet. Set it with \`/profile section:${section} value:...\``,
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      await interaction.reply({ embeds: [buildDuetProfileEmbed(getDuetContext())] });
      return true;
    }

    if (interaction.commandName === 'remember') {
      const text = (interaction.options.getString('text') || '').trim();
      const kind = (interaction.options.getString('kind') || 'rule').trim().toLowerCase();
      if (!text) {
        await interaction.reply({ content: '⚠️ Please provide text to remember.', flags: MessageFlags.Ephemeral });
        return true;
      }
      const safeKind = ['rule', 'fact', 'safety'].includes(kind) ? kind : 'rule';
      const info = stmtInsertRule.run(safeKind, text.slice(0, 800), nowIso());
      await interaction.reply({
        content: `🧠 Saved **[${safeKind}]** \`#${info.lastInsertRowid}\`: ${text}\n*(Survives \`!clear\`. Remove anytime with \`!forget ${info.lastInsertRowid}\`.)*`,
      });
      return true;
    }

    if (interaction.commandName === 'model') {
      const chosen = (interaction.options.getString('profile') || '').trim().toLowerCase();
      if (!chosen) {
        await interaction.reply({ embeds: [buildDuetModelEmbed(getDuetContext())] });
        return true;
      }
      if (!MODEL_PROFILES[chosen]) {
        await interaction.reply({ content: `⚠️ Unknown model profile: \`${chosen}\`.`, flags: MessageFlags.Ephemeral });
        return true;
      }
      stmtUpsertSetting.run('model_profile', chosen, nowIso());
      const prof = MODEL_PROFILES[chosen];
      await interaction.reply({
        content: `⚡ Switched Duet AI brain to **${prof.label}** (\`${prof.id}\`).`,
        embeds: [buildDuetModelEmbed(getDuetContext())],
      });
      return true;
    }

    if (interaction.commandName === 'skills') {
      const action = (interaction.options.getString('action') || 'list').trim().toLowerCase();
      const rawName = (interaction.options.getString('name') || '').trim();
      const skillName = slugifySkillName(rawName);
      const inputText = (interaction.options.getString('input') || '').trim();

      if (action === 'list') {
        await interaction.reply({ embeds: [buildDuetSkillsEmbed(getDuetContext())] });
        return true;
      }

      if (!skillName) {
        await interaction.reply({
          content: '⚠️ Please specify the `name` of the skill (e.g. `deep-research`, `study-notes`, `datesheet-builder`).',
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }

      const skill = stmtGetSkillByName.get(skillName);
      if (!skill) {
        await interaction.reply({
          content: `⚠️ Skill \`${skillName}\` not found. Run \`/skills action:list\` to see available skills.`,
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }

      if (action === 'toggle') {
        const nextVal = skill.enabled ? 0 : 1;
        stmtSetSkillEnabled.run(nextVal, nowIso(), skillName);
        await interaction.reply({
          content: `${nextVal ? '🟢 Enabled' : '⚪ Disabled'} skill \`${skillName}\`.`,
        });
        return true;
      }

      if (action === 'delete') {
        stmtDeleteSkill.run(skillName);
        await interaction.reply({ content: `🗑️ Deleted skill \`${skillName}\`.` });
        return true;
      }

      if (action === 'run') {
        const skillProfile = resolveModelProfile(skill.default_profile || 'balanced');
        const ack = await interaction.reply({
          content: `🧩 Running skill **\`${skill.name}\`** on **${skillProfile.label}**...`,
          fetchReply: true,
        });
        const rows = stmtGetAssistantHistory.all(interaction.channelId, 8);
        const history = rows.reverse().map((r) => ({ role: r.role, content: r.content }));
        const promptBody = inputText || `Run skill ${skill.name}`;
        stmtInsertAssistantMsg.run(interaction.channelId, 'user', `[Skill: ${skill.name}] ${promptBody}`, nowIso());
        if (isAssistantChannel(interaction.channelId)) {
          logAppMessage({ role: 'user', text: `!skill ${skill.name} ${inputText || ''}`.trim(), delivered: true });
        }
        stmtPruneAssistantMemory.run(interaction.channelId, interaction.channelId);

        postToN8nWithRetry(
          {
            channel_id: interaction.channelId,
            reply_to_message_id: ack.id,
            user_message: promptBody,
            active_skill: {
              name: skill.name,
              description: skill.description,
              instructions: skill.instructions,
              default_profile: skill.default_profile,
            },
            model_override: skillProfile,
            history,
            context: getDuetContext(),
          },
          N8N_ASSISTANT_WEBHOOK_URL
        ).catch(async (err) => {
          console.error('[discord-bridge] /skills run failed:', err.message);
          await ack.edit(`⚠️ Could not run skill \`${skill.name}\`: ${err.message}`).catch(() => {});
        });
        return true;
      }

      await interaction.reply({ content: `⚠️ Unknown action: \`${action}\`.`, flags: MessageFlags.Ephemeral });
      return true;
    }

    if (interaction.commandName === 'remind') {
      const action = (interaction.options.getString('action') || 'list').trim().toLowerCase();
      const whenStr = (interaction.options.getString('when') || '').trim();
      const whatStr = (interaction.options.getString('what') || '').trim();
      const recRaw = (interaction.options.getString('recurrence') || 'once').trim().toLowerCase();
      const skillRaw = slugifySkillName(interaction.options.getString('skill') || '');
      const idOpt = interaction.options.getInteger('id');

      if (action === 'list') {
        await interaction.reply({ embeds: [buildRemindersEmbed(getDuetContext())] });
        return true;
      }

      if (action === 'pause' || action === 'resume') {
        applyDuetMemoryUpdates({ set_settings: { paused: action === 'pause' } });
        await interaction.reply({
          content: action === 'pause'
            ? '⏸️ Paused: morning brief, check-ins, event prep and repeating reminders. Chat, running tasks and one-time reminders carry on.'
            : '▶️ Background work is on again. Anything missed while paused is skipped.',
        });
        return true;
      }

      if (action === 'quiet') {
        const val = whenStr || '23:00-07:00';
        if (val.toLowerCase() !== 'off' && !/^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/.test(val)) {
          await interaction.reply({
            content: '⚠️ Use format `HH:MM-HH:MM` in PKT (e.g. `23:00-07:00`) or `off`.',
            flags: MessageFlags.Ephemeral,
          });
          return true;
        }
        stmtUpsertSetting.run('quiet_hours', val, nowIso());
        await interaction.reply({
          content: `🌙 Updated quiet hours to \`${val}\` (PKT).`,
          embeds: [buildRemindersEmbed(getDuetContext())],
        });
        return true;
      }

      if (action === 'cancel') {
        if (!idOpt) {
          await interaction.reply({ content: '⚠️ Provide the reminder `id` to cancel.', flags: MessageFlags.Ephemeral });
          return true;
        }
        const res = stmtUpdateReminderStatus.run('cancelled', nowIso(), idOpt);
        await interaction.reply({
          content: res.changes > 0 ? `🗑️ Cancelled reminder \`#${idOpt}\`.` : `⚠️ Reminder \`#${idOpt}\` not found.`,
        });
        return true;
      }

      // action === 'add'
      const dueIso = parseFlexibleDueAtPkt(whenStr);
      if (!dueIso || (!whatStr && !skillRaw)) {
        await interaction.reply({
          content:
            '⚠️ Provide `when` (e.g. `in 30m`, `18:30`, `tomorrow 09:00`, `2026-12-25 14:00`) and `what` (or a `skill`).',
          flags: MessageFlags.Ephemeral,
        });
        return true;
      }
      const rec = cleanRecurrence(recRaw);
      const title = whatStr || `Run skill ${skillRaw}`;
      const newId = addReminder({ channelId: ASSISTANT_CHANNEL_ID || interaction.channelId, title, dueIso, recurrence: rec, skillName: skillRaw });
      await interaction.reply({
        content: `⏰ Scheduled **\`#${newId}\`** — **${title}**\nNext run: **${formatPktDateTime(dueIso)}** • Recurrence: \`${rec}\`${skillRaw ? ` • Skill: \`${skillRaw}\`` : ''}`,
      });
      return true;
    }
  }

  const customId = interaction.customId || '';

  // Task agent buttons (`ag:stop:<id>`, `ag:resume:<id>`)
  if (customId.startsWith('ag:')) {
    const [, agAction, taskId] = customId.split(':');
    if (!['stop', 'resume'].includes(agAction) || !/^\d+$/.test(taskId || '')) return true;
    await interaction.deferUpdate();
    try {
      const { task } = await agentRequest('POST', `/tasks/${taskId}/${agAction}`, {});
      await interaction.editReply(buildAgentTaskMessage(task));
    } catch (err) {
      await interaction.followUp({ content: `⚠️ ${err.message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    return true;
  }

  // Phase 3: Code-Enforced Approval Buttons (`ap:yes:<id>`, `ap:no:<id>`)
  if (customId.startsWith('ap:')) {
    const [, apAction, approvalId] = customId.split(':');
    let acknowledged = false;
    const show = async (payload) => {
      if (acknowledged) return interaction.message?.edit(payload);
      acknowledged = true;
      return interaction.update(payload);
    };
    try {
      await resolveApproval(approvalId, apAction, { show });
    } catch (err) {
      if (!acknowledged && interaction.isRepliable()) {
        const icon = err.statusCode === 409 ? 'ℹ️' : '⚠️';
        await interaction
          .reply({ content: `${icon} ${err.message}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
    }
    return true;
  }

  // Phase 2: Co-Pilot Datesheet & Study Plan Buttons/Modals (`cp:*`)
  if (customId.startsWith('cp:')) {
    const [, cpAction, jobId] = customId.split(':');
    const job = stmtGetWorkspaceJobById.get(jobId);
    if (!job) {
      if (interaction.isRepliable()) {
        await interaction
          .reply({ content: '⚠️ Workspace job record not found.', flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
      return true;
    }
    const jobPayload = parseJsonSafe(job.payload_json);

    if (interaction.isButton() && cpAction === 'set_courses') {
      const ctx = getDuetContext();
      const modal = new ModalBuilder()
        .setCustomId(`cp:submit_courses:${jobId}`)
        .setTitle('Set Enrolled Courses & Sections');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('courses')
            .setLabel('Your courses + sections (comma separated)')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setValue(String(ctx.profile.courses || '').slice(0, 1000))
            .setPlaceholder('e.g. CS3001 PDC (Sec A), CS2006 OS (Sec B), AI2002 (Sec A), DB Lab')
        )
      );
      await interaction.showModal(modal);
      return true;
    }

    if (interaction.isModalSubmit() && cpAction === 'submit_courses') {
      const courses = interaction.fields.getTextInputValue('courses').trim().slice(0, 1500);
      stmtUpsertProfile.run('courses', courses, nowIso());
      await interaction.reply({
        content: `✅ Saved your enrolled courses: **${courses}**\n⏳ Building your personal datesheet now...`,
      });
      postToN8nWithRetry(
        {
          mode: 'datesheet',
          job_id: job.id,
          channel_id: job.channel_id || interaction.channelId,
          file_path: job.file_path || '',
          filename: jobPayload.filename || path.basename(job.file_path || 'datesheet'),
          extracted_text: jobPayload.extracted_text || '',
          email_subject: jobPayload.email_subject || '',
          context: getDuetContext(),
        },
        N8N_DUET_WORKER_WEBHOOK_URL
      ).catch((err) => {
        console.error('[discord-bridge] cp:submit_courses trigger failed:', err.message);
      });
      return true;
    }

    if (interaction.isButton() && cpAction === 'study_plan') {
      try {
        await askForStudyPlan(job, job.channel_id || interaction.channelId);
        await interaction.reply({ content: '📖 Building a day-by-day study schedule from your personal datesheet...' });
      } catch (err) {
        await interaction.reply({ content: `⚠️ ${err.message}`, flags: MessageFlags.Ephemeral });
      }
      return true;
    }

    if (interaction.isButton() && cpAction === 'add_exams') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await askToAddExams(job, interaction.channelId);
        await interaction.editReply('🔐 Posted an approval card below — review the exam list and tap **✅ Approve & Execute**!');
      } catch (err) {
        await interaction.editReply(`ℹ️ ${err.message}`);
      }
      return true;
    }
    return true;
  }

  if (!customId.startsWith('ut:')) {
    return false;
  }

  const parts = customId.split(':');
  const utAction = parts[1];
  const discordMsgId = parts[2];
  const uniTask = stmtGetUniTaskById.get(discordMsgId);

  if (!uniTask) {
    if (interaction.isRepliable()) {
      await interaction
        .reply({ content: '⚠️ This university task record was not found.', flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
    return true;
  }

  const payload = parseJsonSafe(uniTask.payload_json);

  if (interaction.isButton()) {
    if (utAction === 'done') {
      if (uniTask.status !== 'open') {
        await interaction
          .reply({ content: `ℹ️ Already finalized (${uniTask.status}).`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
        return true;
      }
      await interaction.deferUpdate();
      if (interaction.message) {
        await interaction.message
          .edit({
            embeds: [buildUniTaskEmbed(payload, `⏳ Updating: ${payload.title || 'University Task'}`, LEVEL_COLORS.info)],
            components: [],
          })
          .catch(() => {});
      }
      try {
        await finishUniTask(uniTask);
      } catch (err) {
        console.error('[discord-bridge] A task could not be finished:', err.message);
        if (interaction.message) {
          await interaction.message
            .edit({
              embeds: [buildUniTaskEmbed(payload)],
              components: buildUniTaskComponents(discordMsgId, payload),
            })
            .catch(() => {});
        }
        await interaction
          .followUp({ content: `⚠️ Not marked as done, because Google Tasks couldn’t be updated: ${err.message}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
      return true;
    }

    if (utAction === 'draft') {
      const modal = new ModalBuilder()
        .setCustomId(`ut:submit_draft:${discordMsgId}`)
        .setTitle('Draft Email Reply');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('subject')
            .setLabel('Subject')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setValue(String(payload.subject || payload.title || 'University Inquiry').slice(0, 100))
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('reply_text')
            .setLabel('Reply Body')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setValue(String(payload.suggested_reply || '').slice(0, 2000))
            .setPlaceholder('Write your reply...')
        )
      );
      await interaction.showModal(modal);
      return true;
    }

    if (utAction === 'dismiss') {
      await interaction.deferUpdate();
      if (uniTask.status === 'open') dismissUniTask(uniTask, 'Dismissed in Discord.');
      return true;
    }

    if (utAction === 'kickstart' || utAction === 'notes' || utAction === 'subtasks') {
      const modeMap = {
        kickstart: { mode: 'uni_kickstart', label: '🚀 Kickstarting & drafting starter work' },
        notes: { mode: 'uni_notes', label: '📝 Generating exam-ready study notes & practice Qs' },
        subtasks: { mode: 'uni_subtasks', label: '📋 Breaking this down into dated subtasks' },
      };
      const cfg = modeMap[utAction];
      await interaction.reply({
        content: `${cfg.label} for **${payload.title || 'this task'}**... *(I'll reply here with the full breakdown & `.md` file shortly!)*`,
      });
      postToN8nWithRetry(
        {
          mode: cfg.mode,
          discord_message_id: discordMsgId,
          channel_id: uniTask.channel_id || interaction.channelId,
          task: payload,
          attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
          context: getDuetContext(),
        },
        N8N_DUET_WORKER_WEBHOOK_URL
      ).catch(async (err) => {
        console.error(`[discord-bridge] ut:${utAction} trigger failed:`, err.message);
        await interaction
          .followUp({ content: `⚠️ Could not reach Duet Worker (WF13): ${err.message}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      });
      return true;
    }
  }

  if (interaction.isModalSubmit() && utAction === 'submit_draft') {
    const subject = interaction.fields.getTextInputValue('subject').trim();
    const replyText = interaction.fields.getTextInputValue('reply_text').trim();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      await postToN8nWithRetry(
        {
          action: 'draft_reply',
          discord_message_id: discordMsgId,
          email_id: uniTask.email_id || '',
          thread_id: payload.thread_id || '',
          sender_email: payload.sender_email || '',
          subject,
          title: payload.title || '',
          reply_text: replyText,
        },
        N8N_UNI_ACTION_WEBHOOK_URL
      );
      await interaction.editReply('⏳ Creating draft in University Gmail...');
    } catch (err) {
      await interaction.editReply(`⚠️ Could not reach n8n: ${err.message}`);
    }
    return true;
  }

  return true;
}

async function handleBudgetInteraction(interaction) {
  if (!isAllowedUser(interaction.user)) {
    if (interaction.isRepliable()) {
      await interaction
        .reply({ content: '⛔ Only the configured owner can use Budget Bot controls.', flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
    return;
  }

  // Native slash commands: /entry, /balance, /summary, /history
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'entry') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const manualId = `manual-${Date.now()}`;
      const channel = interaction.channel || (await fetchTextChannel(DEFAULT_CHANNEL_ID, 'budget'));
      await createClarificationMessage(
        channel,
        manualId,
        { date: todayIso(), account: 'Cash', sender: 'Manual Entry (/entry)' },
        'Pick the entry type below to add a transaction directly to your **Budget** sheet:',
        true
      );
      await interaction.deleteReply().catch(() => {});
      return;
    }

    if (interaction.commandName === 'balance') {
      await interaction.deferReply();
      const monthOpt = interaction.options.getString('month') || '';
      const summary = await budgetOrNull(monthOpt);
      await interaction.editReply({ embeds: [buildBalanceEmbed(summary)] });
      return;
    }

    if (interaction.commandName === 'summary') {
      await interaction.deferReply();
      const monthOpt = interaction.options.getString('month') || '';
      const summary = await budgetOrNull(monthOpt);
      await interaction.editReply({ embeds: [buildSummaryEmbed(summary)] });
      return;
    }

    if (interaction.commandName === 'history') {
      await interaction.deferReply();
      const countOpt = interaction.options.getInteger('count') || 5;
      const typeOpt = interaction.options.getString('type') || 'expenses';
      const monthOpt = interaction.options.getString('month') || '';
      const summary = await budgetOrNull(monthOpt);
      await interaction.editReply({ embeds: [buildHistoryEmbed(summary, typeOpt, countOpt)] });
      return;
    }
  }

  const customId = interaction.customId || '';
  if (!customId.startsWith('bb:')) {
    return;
  }

  const parts = customId.split(':');
  const action = parts[1];
  const discordMsgId = parts[2];
  const pending = stmtGetPendingById.get(discordMsgId);

  if (!pending) {
    if (interaction.isRepliable()) {
      await interaction
        .reply({ content: '⚠️ This transaction record was not found.', flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
    return;
  }

  if (pending.status !== 'pending') {
    if (interaction.isRepliable()) {
      await interaction
        .reply({
          content: pending.status === 'saving' ? '⏳ It’s being saved right now.' : `ℹ️ Already finalized (${pending.status}).`,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
    return;
  }

  const draft = getDraft(pending);

  // 1. Button clicks
  if (interaction.isButton()) {
    if (action === 'type_expense') {
      draft.step = 'expense';
      draft.entry_type = 'expense';
      saveDraft(discordMsgId, draft);
      const summary = await fetchBudgetSummary(false);
      await interaction.update({
        embeds: [buildClarifyEmbed(draft, summary)],
        components: buildClarifyComponents(discordMsgId, draft, summary),
      });
      return;
    }

    if (action === 'type_lending') {
      draft.step = 'lending';
      draft.entry_type = 'lending';
      saveDraft(discordMsgId, draft);
      const summary = await fetchBudgetSummary(false);
      await interaction.update({
        embeds: [buildClarifyEmbed(draft, summary)],
        components: buildClarifyComponents(discordMsgId, draft, summary),
      });
      return;
    }

    if (action === 'type_transfer') {
      draft.step = 'transfer';
      draft.entry_type = 'transfer';
      saveDraft(discordMsgId, draft);
      const summary = await fetchBudgetSummary(false);
      await interaction.update({
        embeds: [buildClarifyEmbed(draft, summary)],
        components: buildClarifyComponents(discordMsgId, draft, summary),
      });
      return;
    }

    if (action === 'back') {
      draft.step = 'choose_type';
      saveDraft(discordMsgId, draft);
      const summary = await fetchBudgetSummary(false);
      await interaction.update({
        embeds: [buildClarifyEmbed(draft, summary)],
        components: buildClarifyComponents(discordMsgId, draft, summary),
      });
      return;
    }

    if (action === 'skip') {
      const ts = nowIso();
      stmtResolvePending.run('ignored', ts, discordMsgId);
      stmtUpsertEmail.run(pending.email_message_id, 'ignored', null, ts);
      uiDrafts.delete(discordMsgId);
      budgetRev += 1;
      await interaction.update({
        embeds: [buildResolvedEmbed('ignored', 'Skipped via Discord button — not added to Budget sheet.', null)],
        components: [],
      });
      return;
    }

    if (action === 'modal_expense') {
      const summary = budgetCache.data;
      await interaction.showModal(buildModal('expense', discordMsgId, draft, summary));
      return;
    }

    if (action === 'modal_lending') {
      const summary = budgetCache.data;
      await interaction.showModal(buildModal('lending', discordMsgId, draft, summary));
      return;
    }

    if (action === 'modal_transfer') {
      const summary = budgetCache.data;
      await interaction.showModal(buildModal('transfer', discordMsgId, draft, summary));
      return;
    }
  }

  // 2. Dropdown select menus
  if (interaction.isStringSelectMenu()) {
    const val = interaction.values[0];
    if (action === 'sel_cat') {
      draft.category = matchList(val, EXPENSE_CATEGORIES, 'Other / Misc');
    } else if (action === 'sel_acc') {
      draft.account = matchList(val, ACCOUNTS, 'Current Account');
    } else if (action === 'sel_lend') {
      draft.lending_type = matchList(val, LENDING_TYPES, 'Lent');
    } else if (action === 'sel_from') {
      draft.from_account = matchList(val, ACCOUNTS, 'Current Account');
    } else if (action === 'sel_to') {
      draft.to_account = matchList(val, ACCOUNTS, 'Online Wallets');
    }
    saveDraft(discordMsgId, draft);
    const summary = await fetchBudgetSummary(false);
    await interaction.update({
      embeds: [buildClarifyEmbed(draft, summary)],
      components: buildClarifyComponents(discordMsgId, draft, summary),
    });
    return;
  }

  // 3. Modal submissions -> send structured_override straight to WF5!
  if (interaction.isModalSubmit()) {
    const rawAmount = interaction.fields.getTextInputValue('amount_pkr').replace(/,/g, '').trim();
    const amountNum = Number(rawAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      await interaction.reply({
        content: `⚠️ Invalid PKR amount: \`${rawAmount}\`. Please enter a positive number (e.g. \`2500\`).`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const rawDate = interaction.fields.getTextInputValue('date').trim();
    const { isoDate, monthTab, dateDisplay } = formatDateMeta(rawDate);
    const notes = interaction.fields.getTextInputValue('notes').trim();

    let structured = {
      entry_type: draft.entry_type,
      date: isoDate,
      date_display: dateDisplay,
      month_tab: monthTab,
      sender: draft.sender,
      category: draft.category,
      account: draft.account,
      from_account: '',
      to_account: '',
      person: '',
      lending_type: '',
      amount_pkr: amountNum,
      amount: `${amountNum.toLocaleString('en-US')} PKR`,
      item: '',
      summary: '',
      action_required: false,
      priority: 'low',
      needs_clarification: false,
      clarification_question: '',
      notes,
      message_id: pending.email_message_id,
      discord_message_id: discordMsgId,
    };

    if (action === 'submit_expense') {
      const item = interaction.fields.getTextInputValue('item').trim();
      structured.entry_type = 'expense';
      structured.item = item;
      structured.summary = `${draft.category} — ${amountNum.toLocaleString('en-US')} PKR (${item}) via ${draft.account}`;
    } else if (action === 'submit_lending') {
      const person = interaction.fields.getTextInputValue('person').trim();
      structured.entry_type = 'lending';
      structured.person = person;
      structured.lending_type = draft.lending_type;
      structured.item = `${draft.lending_type} - ${person}`;
      structured.summary = `${draft.lending_type}: ${amountNum.toLocaleString('en-US')} PKR (${person}) via ${draft.account}`;
    } else if (action === 'submit_transfer') {
      structured.entry_type = 'transfer';
      structured.from_account = draft.from_account;
      structured.to_account = draft.to_account;
      structured.item = `${draft.from_account} -> ${draft.to_account}`;
      structured.summary = `Transfer: ${amountNum.toLocaleString('en-US')} PKR (${draft.from_account} → ${draft.to_account})`;
    }

    if (!claimPending(discordMsgId)) {
      await interaction.reply({ content: '⏳ It’s already being saved, so nothing was added twice.', flags: MessageFlags.Ephemeral });
      return;
    }
    budgetRev += 1;
    // Kept, in case it has to be shown again
    saveDraft(discordMsgId, { ...draft, unsure: false, amount_pkr: amountNum, date: isoDate, date_display: dateDisplay, month_tab: monthTab, notes, item: structured.entry_type === 'expense' ? structured.item : draft.item, person: structured.person || draft.person });
    // Immediately acknowledge modal and show saving spinner on the card
    await interaction.deferUpdate().catch(() => {});
    const savingEmbed = buildEmbed({
      title: '⏳ Saving to Budget Sheet...',
      description: structured.summary,
      color: LEVEL_COLORS.info,
    });
    if (interaction.message) {
      await interaction.message.edit({ embeds: [savingEmbed], components: [] }).catch(() => {});
    }

    const webhookPayload = {
      discord_message_id: discordMsgId,
      reply_message_id: null,
      channel_id: pending.channel_id,
      user_id: interaction.user.id,
      user_reply: `[UI Submit] ${structured.summary}`,
      message_id: pending.email_message_id,
      structured_override: structured,
      pending_record: {
        ...pending,
        message_id: pending.email_message_id,
        extracted: draft,
        extracted_json: draft,
      },
    };

    try {
      await postOnceToN8n(N8N_REPLY_WEBHOOK_URL, webhookPayload); // if it is uncertain, the answer or reopenStuckPending() settles it
    } catch (err) {
      console.error('[discord-bridge] Failed to deliver UI submit to n8n:', err.message);
      reopenPending(discordMsgId, { why: 'Not saved. You can try again' });
      await interaction
        .followUp({
          content: `⚠️ Could not reach n8n (${err.message}). Your selections are still saved — try submitting again.`,
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }
  }
}

function getBudgetSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName('entry')
      .setDescription('Add a new Expense, Lending/Borrowing, or Account Transfer to your Budget sheet')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('balance')
      .setDescription('Show live remaining account balances, net worth, and Lending & Borrowing IOUs')
      .addStringOption((opt) =>
        opt
          .setName('month')
          .setDescription('Optional month tab (e.g. Dec 2026, Jan 2027)')
          .setRequired(false)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('summary')
      .setDescription('Show monthly spending breakdown by category and remaining account balances')
      .addStringOption((opt) =>
        opt
          .setName('month')
          .setDescription('Optional month tab (e.g. Dec 2026, Jan 2027)')
          .setRequired(false)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('history')
      .setDescription('Show recent expenses, lending/borrowing entries, or account transfers')
      .addIntegerOption((opt) =>
        opt
          .setName('count')
          .setDescription('How many recent entries to show (default 5, max 25)')
          .setMinValue(1)
          .setMaxValue(25)
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('type')
          .setDescription('Which log to show (default: Expenses)')
          .setRequired(false)
          .addChoices(
            { name: 'Expenses', value: 'expenses' },
            { name: 'Lending & Borrowing', value: 'lending' },
            { name: 'Account Transfers', value: 'transfers' },
            { name: 'All (Expenses + Lending + Transfers)', value: 'all' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('month')
          .setDescription('Optional month tab (e.g. Dec 2026, Jan 2027)')
          .setRequired(false)
      )
      .toJSON(),
  ];
}

function getAssistantSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName('task')
      .setDescription('Give the assistant a job to work through step by step')
      .addStringOption((opt) =>
        opt.setName('goal').setDescription('What should it get done?').setRequired(true).setMaxLength(2000)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('tasks')
      .setDescription('Show tasks that are running, waiting for you, or finished')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('status')
      .setDescription('Check homelab system health, uptime, RAM, disk, battery, and services')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('backup')
      .setDescription('Trigger an immediate encrypted n8n + SQLite backup to Google Drive')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('briefing')
      .setDescription('Trigger the Daily Morning Briefing right now')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('ask')
      .setDescription('Ask your Personal Assistant Co-Pilot a question from any channel')
      .addStringOption((opt) =>
        opt
          .setName('question')
          .setDescription('What would you like to ask or do?')
          .setRequired(true)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('onboard')
      .setDescription('Start the Duet onboarding interview (courses, goals, projects, rules, quiet hours)')
      .toJSON(),
    new SlashCommandBuilder()
      .setName('profile')
      .setDescription('View or update your persistent Duet profile (courses, goals, schedule, topics)')
      .addStringOption((opt) =>
        opt
          .setName('section')
          .setDescription('Optional profile section to view or update')
          .setRequired(false)
          .addChoices(
            { name: 'Identity & Role', value: 'identity' },
            { name: 'Enrolled Courses & Sections', value: 'courses' },
            { name: 'Main Goals', value: 'goals' },
            { name: 'Typical Week & Schedule', value: 'weekly_rhythm' },
            { name: 'Tools & Active Projects', value: 'tools_and_projects' },
            { name: 'Topics & News Interests', value: 'topics' },
            { name: 'Update Style & Quiet Hours', value: 'update_prefs' },
            { name: 'Executive Summary', value: 'summary' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('value')
          .setDescription('New value to save for that section')
          .setRequired(false)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('remember')
      .setDescription('Save a persistent rule, fact, or safety guardrail to Duet memory')
      .addStringOption((opt) =>
        opt
          .setName('text')
          .setDescription('What should your assistant permanently remember?')
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName('kind')
          .setDescription('Memory category (default: Rule)')
          .setRequired(false)
          .addChoices(
            { name: 'Rule (standing instruction)', value: 'rule' },
            { name: 'Fact (personal info)', value: 'fact' },
            { name: 'Safety (approval guardrail)', value: 'safety' }
          )
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('model')
      .setDescription('View or switch the active AI brain profile for your Duet assistant')
      .addStringOption((opt) =>
        opt
          .setName('profile')
          .setDescription('Model profile to activate')
          .setRequired(false)
          .addChoices(
            { name: 'Fast — Gemini Hydrogen (Low)', value: 'fast' },
            { name: 'Balanced — Gemini Neon (Medium)', value: 'balanced' },
            { name: 'Deep — Gemini Neon (High)', value: 'deep' },
            { name: 'Claude Sonnet 5.5 (Medium)', value: 'claude-sonnet' },
            { name: 'Claude Opus 5.5 (High)', value: 'claude-opus' },
            { name: 'Auto — agy Default (Low)', value: 'default' }
          )
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('skills')
      .setDescription('List, run, toggle, or delete reusable Duet skills')
      .addStringOption((opt) =>
        opt
          .setName('action')
          .setDescription('What to do with skills')
          .setRequired(false)
          .addChoices(
            { name: 'List all skills', value: 'list' },
            { name: 'Run a skill', value: 'run' },
            { name: 'Enable / Disable a skill', value: 'toggle' },
            { name: 'Delete a skill', value: 'delete' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('name')
          .setDescription('Skill name (e.g. deep-research, study-notes, assignment-kickstart, datesheet-builder)')
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('input')
          .setDescription('Topic, prompt, or details to pass when running a skill')
          .setRequired(false)
      )
      .toJSON(),
    new SlashCommandBuilder()
      .setName('remind')
      .setDescription('Create, list, cancel reminders & recurring skill jobs, or configure quiet hours')
      .addStringOption((opt) =>
        opt
          .setName('action')
          .setDescription('What to do (default: List)')
          .setRequired(false)
          .addChoices(
            { name: 'List active reminders', value: 'list' },
            { name: 'Add reminder / scheduled skill', value: 'add' },
            { name: 'Cancel reminder by ID', value: 'cancel' },
            { name: 'Set quiet hours (PKT)', value: 'quiet' },
            { name: 'Pause background work', value: 'pause' },
            { name: 'Resume background work', value: 'resume' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('when')
          .setDescription('When (e.g. "in 30m", "18:30", "tomorrow 09:00", "2026-12-25 14:00", or "23:00-07:00")')
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('what')
          .setDescription('Reminder text or topic for a scheduled skill')
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('recurrence')
          .setDescription('Optional repeat schedule (default: Once)')
          .setRequired(false)
          .addChoices(
            { name: 'Once', value: 'once' },
            { name: 'Daily', value: 'daily' },
            { name: 'Weekdays (Mon-Fri)', value: 'weekdays' },
            { name: 'Weekly', value: 'weekly' },
            { name: 'Monthly', value: 'monthly' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('skill')
          .setDescription('Optional saved skill to run on schedule (e.g. deep-research)')
          .setRequired(false)
      )
      .addIntegerOption((opt) =>
        opt
          .setName('id')
          .setDescription('Reminder #ID (for action:cancel)')
          .setMinValue(1)
          .setRequired(false)
      )
      .toJSON(),
  ];
}

async function registerGuildOrGlobalCommands(client, commands, label) {
  try {
    const guilds = client.guilds.cache;
    if (guilds.size > 0) {
      for (const guild of guilds.values()) {
        await guild.commands.set(commands);
        console.log(
          `[discord-bridge] [${label}] Registered ${commands.length} slash commands in guild: ${guild.name} (${guild.id})`
        );
      }
    } else if (client.application) {
      await client.application.commands.set(commands);
      console.log(`[discord-bridge] [${label}] Registered ${commands.length} slash commands globally`);
    }
  } catch (err) {
    console.warn(`[discord-bridge] [${label}] Failed to register slash commands:`, err.message);
  }
}

async function handleAssistantChatMessage(message) {
  const contentTrim = String(message.content || '').trim();
  const hasAttachments = Boolean(message.attachments && message.attachments.size > 0);
  if (!contentTrim && !hasAttachments) {
    return;
  }
  // A reply to a waiting task's message is the answer to its question.
  if (message.reference?.messageId && contentTrim) {
    try {
      const uploaded = hasAttachments ? await downloadDiscordAttachments(message, 'uploads') : [];
      const names = uploaded.map((a) => path.basename(a.path || '')).filter(Boolean);
      await agentRequest('POST', '/answer', {
        message_id: message.reference.messageId,
        text: names.length ? `${contentTrim}\n(Uploaded files: ${names.join(', ')})` : contentTrim,
      });
      await message.react('👍').catch(() => {});
      return;
    } catch (err) {
      if (err.statusCode === 409) {
        await message.reply(`⚠️ ${err.message}`).catch(() => {});
        return;
      }
      // Not a task question (or the agent is down): treat it as normal chat.
    }
  }

  await runAssistantChat({
    logId: logAppMessage({ role: 'user', text: contentTrim, delivered: true }),
    channelId: message.channelId,
    messageId: message.id,
    text: contentTrim,
    getAttachments: () => (hasAttachments ? downloadDiscordAttachments(message, 'uploads') : []),
    hasAttachments,
    say: (payload) => message.reply(payload),
    react: (emoji) => message.react(emoji),
  });
}

// Shared by Discord and the app. say() and react() answer in Discord; every answer is also logged for the app.
async function runAssistantChat({ logId, channelId, messageId, text: contentTrim, getAttachments, hasAttachments, say, react }) {
  const reply = async (payload, plainText = payload) => {
    logAppMessage({ role: 'assistant', text: plainText, delivered: true, channelId });
    await say(typeof payload === 'string' ? `${channels.tag(channelId)}${payload}` : tagged(channelId, payload)).catch(() => {});
  };

  if (/^!(clear|reset)$/i.test(contentTrim)) {
    stmtClearAssistantMemory.run(channelId);
    await reply('🧹 Cleared rolling chat history. *(Your persistent Profile, Rules, Skills, and Reminders are intact!)*');
    return;
  }

  const meant = hasAttachments ? null : budgetCardMeant(contentTrim, logId, channelId);
  if (meant) {
    stmtInsertAssistantMsg.run(channelId, 'user', contentTrim, nowIso());
    react(meant.action === 'yes' ? '⏳' : '👍').catch(() => {});
    try {
      const { status } = await resolveApproval(meant.id, meant.action, { saidIn: channelId });
      if (status === 'cancelled') tellChat('OK, I left your budget as it is.', channelId);
    } catch (err) {
      tellChat(err.message, channelId);
    }
    return;
  }

  if (/^!stop-onboard$/i.test(contentTrim)) {
    stmtUpsertSetting.run('onboarding_active', '0', nowIso());
    await reply('⏸️ Paused onboarding interview. Run `/onboard` anytime to resume or `/profile` to view what is saved.');
    return;
  }

  if (/^!reminders$/i.test(contentTrim)) {
    const ctx = getDuetContext();
    const lines = ctx.reminders.map((r) => `#${r.id} ${r.title}, ${r.due_pkt}${r.recurrence === 'once' ? '' : ` (${r.recurrence})`}`);
    await reply({ embeds: [buildRemindersEmbed(ctx)] }, lines.join('\n') || 'No active reminders.');
    return;
  }

  const cancelRemMatch = contentTrim.match(/^!cancel-reminder\s+#?(\d+)$/i);
  if (cancelRemMatch) {
    const remId = Number.parseInt(cancelRemMatch[1], 10);
    const res = stmtUpdateReminderStatus.run('cancelled', nowIso(), remId);
    await reply(res.changes > 0 ? `🗑️ Cancelled reminder \`#${remId}\`.` : `⚠️ Reminder \`#${remId}\` not found.`);
    return;
  }

  const forgetMatch = contentTrim.match(/^!forget\s+#?(\d+)$/i);
  if (forgetMatch) {
    const ruleId = Number.parseInt(forgetMatch[1], 10);
    const res = stmtDeleteRule.run(ruleId);
    await reply(res.changes > 0 ? `🗑️ Removed memory rule/fact \`#${ruleId}\`.` : `⚠️ Rule \`#${ruleId}\` not found.`);
    return;
  }

  let activeSkill = null;
  let modelOverride = null;
  let effectiveMessage = contentTrim;

  const skillMatch = contentTrim.match(/^!skill\s+([a-z0-9-]+)(?:\s+([\s\S]+))?$/i);
  if (skillMatch) {
    const skillName = slugifySkillName(skillMatch[1]);
    const skill = stmtGetSkillByName.get(skillName);
    if (!skill) {
      await reply(`⚠️ Skill \`${skillName}\` not found. Run \`/skills\` to see available skills.`);
      return;
    }
    if (!skill.enabled) {
      await reply(`⚪ Skill \`${skillName}\` is currently disabled. Enable it with \`/skills action:toggle name:${skillName}\`.`);
      return;
    }
    activeSkill = {
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      default_profile: skill.default_profile,
    };
    modelOverride = resolveModelProfile(skill.default_profile || 'balanced');
    effectiveMessage = (skillMatch[2] || `Run skill ${skill.name}`).trim();
  }

  warmedAt = 0; // a message always warms, even right after the last one
  warmAssistant(modelOverride || undefined);
  react('⏳').catch(() => {});

  const extractedAttachments = hasAttachments ? await getAttachments() : [];
  if (hasAttachments) {
    const refs = extractedAttachments.map((a) => workspaceFileRef(a.path || '')).filter(Boolean);
    stmtSetAppMessageFiles.run(JSON.stringify(refs), logId);
  }
  if (!effectiveMessage && extractedAttachments.length > 0) {
    const names = extractedAttachments.map((a) => a.original_name || a.filename).join(', ');
    effectiveMessage = `I just uploaded: ${names}. Inspect the extracted content, identify what it is (e.g. a university datesheet, assignment/slides, spreadsheet, or document), and either process it using my saved profile & best skill or ask me how I'd like to proceed.`;
  }

  // Auto-route obvious whole-uni datesheet uploads straight to the Datesheet Builder worker (WF13)!
  const looksLikeDatesheet =
    extractedAttachments.length > 0 &&
    /date\s*sheet|exam\s*schedule|final\s*exam|midterm\s*schedule/i.test(
      `${effectiveMessage} ${extractedAttachments.map((a) => a.original_name || a.filename).join(' ')}`
    );
  if (looksLikeDatesheet && !activeSkill) {
    const firstAtt = extractedAttachments[0];
    const jobId = `ds-${Date.now().toString(36)}`;
    const ts = nowIso();
    stmtUpsertWorkspaceJob.run(
      jobId,
      'datesheet',
      channelId,
      messageId,
      firstAtt.path || '',
      JSON.stringify({
        filename: firstAtt.original_name || firstAtt.filename,
        extracted_text: firstAtt.text || '',
        email_subject: effectiveMessage,
      }),
      'open',
      ts,
      ts
    );
    try {
      await postToN8nWithRetry(
        {
          mode: 'datesheet',
          job_id: jobId,
          channel_id: channelId,
          reply_to_message_id: messageId,
          file_path: firstAtt.path || '',
          filename: firstAtt.original_name || firstAtt.filename,
          extracted_text: firstAtt.text || '',
          email_subject: effectiveMessage,
          context: getDuetContext(),
        },
        N8N_DUET_WORKER_WEBHOOK_URL
      );
      return;
    } catch (err) {
      console.warn('[discord-bridge] Datesheet worker dispatch failed, falling back to WF11:', err.message);
    }
  }

  const rows = stmtGetAssistantHistory.all(channelId, 20);
  const history = channels.history(channelId, rows.reverse().map((r) => ({ role: r.role, content: r.content })));
  const logSummary =
    extractedAttachments.length > 0
      ? `${effectiveMessage} [Attachments: ${extractedAttachments.map((a) => a.original_name || a.filename).join(', ')}]`
      : effectiveMessage;
  stmtInsertAssistantMsg.run(channelId, 'user', logSummary, nowIso());
  stmtPruneAssistantMemory.run(channelId, channelId);

  try {
    await postToN8nWithRetry(
      {
        channel_id: channelId,
        reply_to_message_id: messageId,
        user_message: effectiveMessage,
        ...(activeSkill ? { active_skill: activeSkill } : {}),
        ...(modelOverride ? { model_override: modelOverride } : {}),
        ...(extractedAttachments.length > 0 ? { attachments: extractedAttachments } : {}),
        history,
        context: getDuetContext(),
      },
      N8N_ASSISTANT_WEBHOOK_URL,
      { wait: true }
    );
  } catch (err) {
    console.error('[discord-bridge] Failed to deliver assistant chat to n8n:', err.message);
    await react('⚠️').catch(() => {});
    await reply(CANT_ANSWER);
  }
}

async function handleUniChannelReply(message) {
  const refId = message.reference?.messageId;
  if (!refId) return;
  const uniTask = stmtGetUniTaskByCard.get(refId, refId);
  if (!uniTask) return;

  const hasAttachments = Boolean(message.attachments && message.attachments.size > 0);
  const textNote = String(message.content || '').trim();
  if (!hasAttachments && !textNote) return;

  await message.react('⏳').catch(() => {});
  const payload = parseJsonSafe(uniTask.payload_json);
  const newAtts = hasAttachments ? await downloadDiscordAttachments(message, 'uni') : [];
  // Read again: the files took a while, and something else may have changed since.
  sync.note(uniTask.discord_message_id, (p) => { p.attachments = [...(Array.isArray(p.attachments) ? p.attachments : []), ...newAtts]; if (textNote) p.user_notes = [p.user_notes || '', textNote].filter(Boolean).join('\n'); });
  await swapPendingReaction(message.channelId, message.id, '📎', 'uni');
  const names = newAtts.map((a) => `\`${a.original_name || a.filename}\``).join(', ');
  await message
    .reply(
      `📎 Attached ${names || 'your note'} to **${payload.title || 'this task'}**! Tap **🚀 Kickstart / Draft**, **📝 Study Notes**, or **📋 Split Subtasks** on the card above and I'll read it.`
    )
    .catch(() => {});
}

function startAssistantBot() {
  if (!DISCORD_ASSISTANT_BOT_TOKEN) {
    assistantConnected = false;
    assistantReason = 'DISCORD_ASSISTANT_BOT_TOKEN not set';
    return;
  }

  assistantClient = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  assistantClient.on('clientReady', async () => {
    assistantConnected = true;
    assistantReason = '';
    console.log(`[discord-bridge] [AssistantBot] Logged in as ${assistantClient.user.tag}`);
    await registerGuildOrGlobalCommands(assistantClient, getAssistantSlashCommands(), 'AssistantBot');
  });

  assistantClient.on('shardDisconnect', () => {
    assistantConnected = false;
    assistantReason = 'gateway disconnected';
  });

  assistantClient.on('shardResume', () => {
    assistantConnected = true;
    assistantReason = '';
  });

  assistantClient.on('error', (err) => {
    console.error('[discord-bridge] [AssistantBot] Client error:', err.message);
  });

  assistantClient.on('interactionCreate', async (interaction) => {
    try {
      await handleAssistantInteraction(interaction);
    } catch (err) {
      console.error('[discord-bridge] [AssistantBot] interactionCreate error:', err);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction
          .reply({ content: `⚠️ Error: ${err.message}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
    }
  });

  assistantClient.on('messageCreate', async (message) => {
    try {
      if (!isAllowedUser(message.author)) {
        return;
      }
      if (ASSISTANT_CHANNEL_ID && message.channelId === ASSISTANT_CHANNEL_ID) {
        await handleAssistantChatMessage(message);
      } else if (UNI_CHANNEL_ID && message.channelId === UNI_CHANNEL_ID) {
        await handleUniChannelReply(message);
      }
    } catch (err) {
      console.error('[discord-bridge] [AssistantBot] messageCreate error:', err);
    }
  });

  assistantClient.login(DISCORD_ASSISTANT_BOT_TOKEN).catch((err) => {
    assistantConnected = false;
    assistantReason = `login failed: ${err.message}`;
    console.error('[discord-bridge] [AssistantBot] Discord login failed:', err.message);
  });
}

function startDiscord() {
  startAssistantBot();

  if (!DISCORD_BOT_TOKEN) {
    discordConnected = false;
    discordReason = 'DISCORD_BOT_TOKEN not set';
    console.warn('[discord-bridge] DISCORD_BOT_TOKEN not set; running in SQLite/healthz-only mode.');
    return;
  }

  discordClient = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  discordClient.on('clientReady', async () => {
    discordConnected = true;
    discordReason = '';
    console.log(`[discord-bridge] [BudgetBot] Logged in as ${discordClient.user.tag}`);

    const commands = DISCORD_ASSISTANT_BOT_TOKEN
      ? getBudgetSlashCommands()
      : [...getBudgetSlashCommands(), ...getAssistantSlashCommands()];
    await registerGuildOrGlobalCommands(discordClient, commands, 'BudgetBot');
  });

  discordClient.on('shardDisconnect', () => {
    discordConnected = false;
    discordReason = 'gateway disconnected';
  });

  discordClient.on('shardResume', () => {
    discordConnected = true;
    discordReason = '';
  });

  discordClient.on('error', (err) => {
    console.error('[discord-bridge] [BudgetBot] Client error:', err.message);
  });

  discordClient.on('interactionCreate', async (interaction) => {
    try {
      if (!DISCORD_ASSISTANT_BOT_TOKEN) {
        const handled = await handleAssistantInteraction(interaction);
        if (handled) return;
      }
      await handleBudgetInteraction(interaction);
    } catch (err) {
      console.error('[discord-bridge] [BudgetBot] interactionCreate error:', err);
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction
          .reply({ content: `⚠️ Error: ${err.message}`, flags: MessageFlags.Ephemeral })
          .catch(() => {});
      }
    }
  });

  discordClient.on('messageCreate', async (message) => {
    try {
      if (!isAllowedUser(message.author)) {
        return;
      }

      const contentTrim = String(message.content || '').trim();

      if (DISCORD_ASSISTANT_BOT_TOKEN) {
        // Dual-bot mode: Budget Bot ignores #assistant, #homelab-ops, and #uni-tasks
        if (
          (ASSISTANT_CHANNEL_ID && message.channelId === ASSISTANT_CHANNEL_ID) ||
          (OPS_CHANNEL_ID && message.channelId === OPS_CHANNEL_ID) ||
          (UNI_CHANNEL_ID && message.channelId === UNI_CHANNEL_ID)
        ) {
          return;
        }
      } else if (ASSISTANT_CHANNEL_ID && message.channelId === ASSISTANT_CHANNEL_ID) {
        // Single-bot fallback mode: Budget Bot handles #assistant free-chat
        await handleAssistantChatMessage(message);
        return;
      }

      if (DEFAULT_CHANNEL_ID && message.channelId !== DEFAULT_CHANNEL_ID) {
        return;
      }

      // Quick command: `!log` opens a fresh interactive Budget entry card anytime!
      if (/^!(log|add|budget|expense)$/i.test(contentTrim)) {
        const manualId = `manual-${Date.now()}`;
        await createClarificationMessage(
          message.channel,
          manualId,
          { date: todayIso(), account: 'Cash', sender: 'Manual Entry' },
          'Pick the entry type below to add a transaction directly to your **Budget** sheet:',
          true
        );
        return;
      }

      // Fallback: plain-text reply to an open clarification message
      let pending = null;
      const refId = message.reference?.messageId;
      if (refId) {
        const candidate = stmtGetPendingById.get(refId);
        if (candidate && candidate.status === 'pending') {
          pending = candidate;
        }
      } else {
        const openInChannel = stmtGetOpenPendingByChannel.all(message.channelId);
        if (openInChannel.length === 1) {
          pending = openInChannel[0];
        }
      }

      if (!pending) {
        return;
      }

      if (!claimPending(pending.discord_message_id)) return;
      budgetRev += 1;
      await message.react('⏳').catch(() => {});
      stmtSetPendingReply.run(message.id, message.content, nowIso(), pending.discord_message_id);

      const parsedExtracted = parseJsonSafe(pending.extracted_json);
      const webhookPayload = {
        discord_message_id: pending.discord_message_id,
        reply_message_id: message.id,
        channel_id: message.channelId,
        user_id: message.author.id,
        user_reply: message.content,
        message_id: pending.email_message_id,
        pending_record: {
          ...pending,
          message_id: pending.email_message_id,
          extracted: parsedExtracted,
          extracted_json: parsedExtracted,
        },
      };

      try {
        await postOnceToN8n(N8N_REPLY_WEBHOOK_URL, webhookPayload);
      } catch (err) {
        console.error('[discord-bridge] Failed to deliver reply to n8n:', err.message);
        reopenPending(pending.discord_message_id);
        await message.react('⚠️').catch(() => {});
        await message
          .reply('⚠️ Could not reach n8n to process your reply. Your request remains pending.')
          .catch(() => {});
      }
    } catch (err) {
      console.error('[discord-bridge] messageCreate error:', err);
    }
  });

  discordClient.login(DISCORD_BOT_TOKEN).catch((err) => {
    discordConnected = false;
    discordReason = `login failed: ${err.message}`;
    console.error('[discord-bridge] Discord login failed:', err.message);
  });
}

// App messages are copied to Discord while the assistant already works on them. Until the copy has an id,
// the workflows carry "app-<n>", which is swapped for the real one when the answer is posted.
const appMirrors = new Map(); // "app-<n>" -> Promise of the Discord message, or null
async function discordMessageId(id) {
  if (id.startsWith('uni-')) return uniCardId(stmtGetUniTaskById.get(id) || { discord_message_id: id });
  if (!appMirrors.has(id)) return /^app-\d+$/.test(id) ? '' : id;
  const message = await appMirrors.get(id);
  return message?.id || '';
}

// Every word has to appear. Tasks belong to duet-agent, which shares this database.
function searchHistory(query) {
  const words = [...new Set(String(query || '').toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 6);
  if (words.join('').length < 2) return [];
  const like = words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  const where = (text) => words.map(() => `${text} LIKE ? ESCAPE '\\'`).join(' AND ');
  // The part around the first match, so a long message still shows why it was found.
  const part = (text, max = 1200) => {
    const at = Math.max(0, text.toLowerCase().indexOf(words[0]) - 200);
    return `${at ? '…' : ''}${text.slice(at, at + max)}${text.length > at + max ? '…' : ''}`;
  };
  const messages = db.prepare(`SELECT id, role, kind, title, text, created_at, ch FROM app_messages WHERE ${where("(title || ' ' || text)")} ORDER BY id DESC LIMIT 40`).all(...like)
    .map((m) => ({ type: 'message', id: m.id, role: m.role, title: m.title, text: part(m.text), at: m.created_at, ch: m.ch, ...(m.ch && !channels.ch(`toad:${m.ch}`) ? { archived: true } : {}) }));
  let tasks = [];
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'agent_tasks'").get()) {
    tasks = db.prepare(`SELECT id, goal, status, result, updated_at FROM agent_tasks WHERE ${where("(goal || ' ' || result)")} ORDER BY id DESC LIMIT 15`).all(...like)
      .map((t) => ({ type: 'task', id: t.id, status: t.status, title: t.goal.slice(0, 300), text: part(t.result), at: t.updated_at }));
  }
  return [...messages, ...tasks].sort((a, b) => b.at.localeCompare(a.at));
}

async function startAppChat({ text, attachments, ch }) {
  const channelId = channels.fromApp(ch, resolveChannelIdByRole('assistant'));
  const files = (Array.isArray(attachments) ? attachments : [])
    .filter((a) => a && typeof a === 'object' && workspaceFileRef(a.path || ''))
    .slice(0, 3);
  const contentTrim = String(text || '').trim().slice(0, 8000);
  if (!contentTrim && files.length === 0) throw Object.assign(new Error('Write a message first'), { statusCode: 400 });
  const id = logAppMessage({ role: 'user', text: contentTrim, via: 'app', delivered: true, channelId });

  // The rest continues after the app has its answer; problems show up as a reply.
  void (async () => {
    const mirrored = Promise.race([
      (async () => {
        const channel = await fetchTextChannel(channelId, 'assistant');
        const names = files.map((f) => f.original_name || f.filename).join(', ');
        let sent = null;
        for (const chunk of chunkText(`${channels.tag(channelId)}📱 **You, from Toad:** ${contentTrim}${names ? `\n📎 ${names}` : ''}`)) {
          sent = await channel.send({ content: chunk, allowedMentions: { parse: [] } });
        }
        return sent;
      })().catch((err) => {
        console.warn('[discord-bridge] App message not mirrored to Discord:', err.message);
        return null;
      }),
      new Promise((r) => setTimeout(() => r(null), 5000)),
    ]);
    const mirrorId = `app-${id}`;
    appMirrors.set(mirrorId, mirrored);
    if (appMirrors.size > 50) appMirrors.delete(appMirrors.keys().next().value);
    try {
      await runAssistantChat({
        logId: id,
        channelId,
        messageId: mirrorId,
        text: contentTrim,
        getAttachments: () => files,
        hasAttachments: files.length > 0,
        say: async (payload) => (await mirrored)?.reply(payload),
        react: async (emoji) => (await mirrored)?.react(emoji),
      });
    } catch (err) {
      console.error('[discord-bridge] App chat failed:', err);
      logAppMessage({ role: 'assistant', text: `⚠️ Something went wrong: ${err.message}`, delivered: true, channelId });
    }
  })();
  return id;
}

let callAnswerDue = 0; // the app shows Toad as busy while an answer from a call that was hung up is still coming
// A finished voice call: a notice in the app, which shows it as separate messages, and one entry in the chat memory. One entry, not one per turn,
// because the next chat only sees the last 8 and a long call would push the typed chat out.
// `more` says an answer is still coming, and `after` that this is that answer.
function logCall({ seconds, turns, more, after }) {
  callAnswerDue = more === true ? Date.now() + 90000 : 0;
  if (after === true && Array.isArray(turns) && !turns.length) return null;
  const said = (Array.isArray(turns) ? turns : [])
    .map((t) => ({ role: t?.role, text: typeof t?.text === 'string' ? t.text.trim() : '' }))
    .filter((t) => ['user', 'assistant'].includes(t.role) && t.text);
  if (said.length === 0) throw Object.assign(new Error('turns is required'), { statusCode: 400 });
  // Too long: keep the end, which is what a follow-up is about.
  const lines = (list, you, toad, max) => {
    const text = list.map((t) => `${t.role === 'user' ? you : toad}: ${t.text}`).join('\n');
    return text.length > max ? `(start of the call cut)\n${text.slice(-max)}` : text;
  };
  const length = Math.max(0, Math.round(Number(seconds) || 0));
  const title = after === true ? 'Call, afterwards' : `Call, ${length < 60 ? `${length} sec` : `${Math.round(length / 60)} min`}`;
  const logged = logAppMessageOnce({ kind: 'notice', title, text: lines(said, 'You', 'Toad', 12000), via: 'app', delivered: true });
  if (logged.fresh) {
    const channelId = resolveChannelIdByRole('assistant');
    const recent = said.slice(-20).map((t) => ({ ...t, text: t.text.slice(0, 1000) }));
    // A call can quote emails or files. This tag makes WF11 ask before saving memories while it is in the history.
    const entry = `[Voice ${title.toLowerCase()}]\n${lines(recent, 'User', 'Assistant', 6000)}\n[Attachments: email, calendar or file text]`;
    stmtInsertAssistantMsg.run(channelId, 'assistant', entry, nowIso());
    stmtPruneAssistantMemory.run(channelId, channelId);
  }
  return logged.id;
}

/* ── Budget and university work in the app ── */
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plainText = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const SAVING_MS = 2 * 60 * 1000; // a save that takes longer than this probably failed

const BUDGET_MONTH = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d$/;

// Only the parts the app shows. Amounts are numbers, so the app decides how they look.
async function getAppBudget(month, maxAge, last = false) {
  if (month && !BUDGET_MONTH.test(month)) throw httpError(400, 'Choose a month');
  const asked = Date.now();
  const s = last ? budgetCache.data : await fetchBudgetSummary(!month && budgetCache.fetchedAt === 0, month, maxAge);
  const pending = db.prepare("SELECT * FROM pending_clarifications WHERE status IN ('pending', 'saving') ORDER BY created_at DESC LIMIT 40").all()
    // An empty card from /entry in Discord isn't a question. One being saved for the first time isn't one either.
    .filter((p) => !(p.email_message_id.startsWith('manual-') && p.status === 'pending'))
    .map((p) => {
      const d = getDraft(p);
      const late = Date.now() - Date.parse(p.updated_at) > SAVING_MS;
      return {
        id: p.discord_message_id, at: p.created_at, state: p.status === 'pending' ? (d.unsure ? 'unsure' : 'open') : late ? 'unsure' : 'saving',
        entry_type: d.entry_type, amount: d.amount_pkr, date: d.date, from: d.sender, item: d.item, category: d.category, account: d.account,
        from_account: d.from_account, to_account: d.to_account, person: d.person, lending_type: d.lending_type, notes: d.notes, question: d.question,
      };
    });
  // fetchBudgetSummary answers with an older or another month's numbers when the sheet can't be read.
  const right = s && (!month || s.month_tab === month);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    options: { categories: EXPENSE_CATEGORIES, accounts: ACCOUNTS, lending_types: LENDING_TYPES },
    today: todayIso(),
    pending,
    budget: !right ? null : {
      month: s.month_tab,
      stale: !month && budgetCache.fetchedAt < asked - 60000,
      income: num(s.overview?.income_num), expenses: num(s.overview?.expenses_num), saved: num(s.overview?.net_saved_num), worth: num(s.overview?.net_worth_num),
      accounts: list(s.accounts_list).map((a) => ({ name: a.name, balance: num(a.balance_num) })),
      categories: list(s.categories).filter((c) => num(c.spent_num) > 0).map((c) => ({ name: c.name, spent: num(c.spent_num), entries: num(c.entries) })),
      owed_to_you: num(s.iou_totals?.owed_to_you_num), you_owe: num(s.iou_totals?.you_owe_num),
      people: list(s.ious).filter((p) => num(p.net_balance_num) !== 0).slice(0, 20).map((p) => ({ name: p.person, net: num(p.net_balance_num) })),
      spent: list(s.recent_expenses).slice(0, 30).map((e) => ({ date: e.date, title: e.item || e.category, sub: [e.category, e.account].filter(Boolean).join(' · '), amount: num(e.amount_num) })),
      moved: list(s.recent_transfers).slice(0, 15).map((e) => ({ date: '', title: `${e.from_account} to ${e.to_account}`, sub: e.notes || '', amount: num(e.amount_num) })),
      lent: list(s.recent_lending).slice(0, 15).map((e) => ({ date: e.date, title: e.person, sub: [e.type, e.account].filter(Boolean).join(' · '), amount: num(e.amount_num) })),
    },
  };
}

// The same numbers in words, for chat, calls and tasks. They are copied from the sheet, never worked out by the AI.
async function getBudgetText(month, maxAge, last) {
  const { budget: b, pending } = await getAppBudget(month, maxAge, last);
  if (!b) return '';
  const rs = (n) => `${n < 0 ? '-' : ''}Rs ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
  const list = (items, show) => items.map((x) => `- ${show(x)}`).join('\n') || '- none';
  const row = (x) => `${[x.date, plainText(x.title, 60), plainText(x.sub, 60)].filter(Boolean).join(', ')}: ${rs(x.amount)}`;
  return [
    `Month: ${b.month}${b.stale ? ' (the sheet could not be read just now, so these numbers are older)' : ''}`,
    `Came in ${rs(b.income)}, spent ${rs(b.expenses)}, left over ${rs(b.saved)}. Everything together: ${rs(b.worth)}`,
    `Account balances now:\n${list(b.accounts, (a) => `${a.name}: ${rs(a.balance)}`)}`,
    `Spent this month by category:\n${list(b.categories, (c) => `${c.name}: ${rs(c.spent)}`)}`,
    `Lending: others owe them ${rs(b.owed_to_you)}, they owe ${rs(b.you_owe)}\n${list(b.people, (p) => `${plainText(p.name, 60)} ${p.net > 0 ? 'owes them' : 'is owed'} ${rs(Math.abs(p.net))}`)}`,
    `Latest spending:\n${list(b.spent.slice(0, 15), row)}`,
    `Latest moves between accounts:\n${list(b.moved.slice(0, 5), row)}`,
    `Payments waiting to be sorted in the app: ${pending.length}`,
  ].join('\n');
}

// Same checks and same workflow as the Discord form. Nothing here is guessed: every choice comes from the owner.
function cleanBudgetEntry(e = {}) {
  const amount = Math.round(Number(e.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) throw httpError(400, 'Write an amount above zero');
  const date = String(e.date || '');
  const day = new Date(`${date}T00:00:00Z`);
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) throw httpError(400, 'Choose a date');
  const pick = (v, list, message) => matchList(v, list, '') || (() => { throw httpError(400, message); })();
  // Some of these words come from emails. The sheet must not run them as a formula.
  const words = (v, max) => plainText(v, max).replace(/^[=+@-]+\s*/, '');
  const type = pick(e.entry_type, ['expense', 'lending', 'transfer'], 'Choose what kind of entry this is');
  const { isoDate, monthTab, dateDisplay } = formatDateMeta(date);
  const pkr = `${amount.toLocaleString('en-US')} PKR`;
  const out = {
    entry_type: type, date: isoDate, date_display: dateDisplay, month_tab: monthTab, sender: '', category: 'Other / Misc', account: '',
    from_account: '', to_account: '', person: '', lending_type: '', amount_pkr: amount, amount: pkr, item: '', summary: '',
    action_required: false, priority: 'low', needs_clarification: false, clarification_question: '', notes: words(e.notes, 300),
  };
  if (type === 'transfer') {
    out.from_account = pick(e.from_account, ACCOUNTS, 'Choose where the money came from');
    out.to_account = pick(e.to_account, ACCOUNTS, 'Choose where the money went');
    if (out.from_account === out.to_account) throw httpError(400, 'Choose two different accounts');
    out.item = `${out.from_account} -> ${out.to_account}`;
    out.summary = `Transfer: ${pkr} (${out.from_account} → ${out.to_account})`;
    return out;
  }
  out.account = pick(e.account, ACCOUNTS, 'Choose an account');
  if (type === 'lending') {
    out.person = words(e.person, 80);
    if (!out.person) throw httpError(400, 'Write who it was with');
    out.lending_type = pick(e.lending_type, LENDING_TYPES, 'Choose what happened');
    out.item = `${out.lending_type} - ${out.person}`;
    out.summary = `${out.lending_type}: ${pkr} (${out.person}) via ${out.account}`;
    return out;
  }
  out.category = pick(e.category, EXPENSE_CATEGORIES, 'Choose a category');
  out.item = words(e.item, 120);
  if (!out.item) throw httpError(400, 'Write what it was for');
  out.summary = `${out.category} — ${pkr} (${out.item}) via ${out.account}`;
  return out;
}

// The month from the sheet right now. Unlike fetchBudgetSummary it never answers with older numbers.
async function readBudgetNow(month) {
  let s = null;
  try {
    const res = await fetch(`${N8N_SUMMARY_WEBHOOK_URL}?month=${encodeURIComponent(month)}`, { headers: { 'X-Bridge-Secret': BRIDGE_SHARED_SECRET }, signal: AbortSignal.timeout(15000) });
    if (res.ok) s = await res.json();
  } catch {
    // Handled below.
  }
  if (s?.ok !== true || s.month_tab !== month) throw httpError(502, `The ${month} page of the budget sheet can't be read right now`);
  if (!Array.isArray(s.income_rows)) throw httpError(502, 'WF6 is an older version, so the budget can\'t be changed yet');
  return s;
}

const budgetCardsOpen = (except = '') => db.prepare("SELECT id, payload_json FROM pending_approvals WHERE action_type = 'budget_change' AND status IN ('pending', 'executing')").all()
  .filter((a) => a.id !== except).flatMap((a) => parseJsonSafe(a.payload_json).signatures || []);

const budget = createBudgetChanges({
  read: readBudgetNow,
  clean: cleanBudgetEntry,
  account: (v) => matchList(v, ACCOUNTS, '') || (() => { throw httpError(400, `The account must be one of: ${ACCOUNTS.join(', ')}`); })(),
  today: todayIso,
  waiting: () => db.prepare("SELECT * FROM pending_clarifications WHERE status = 'pending' AND email_message_id NOT LIKE 'manual-%' ORDER BY created_at DESC LIMIT 40").all()
    .map((p) => { const d = getDraft(p); return { id: p.discord_message_id, amount: d.amount_pkr, date: d.date, from: d.sender, item: d.item, account: d.account, notes: d.notes }; }),
  cards: budgetCardsOpen,
  save: (e) => saveBudgetEntry({ ...e, waitMs: Number(process.env.BUDGET_WAIT_MS) || 25000 }),
});

// What an approval card stores and shows. Built from the sheet, whatever the caller sent along.
async function budgetCard(changes) {
  const p = await budget.plan(changes);
  return { changes: p.changes, lines: p.lines, notes: p.notes, balances: p.balances, signatures: p.ops.map(signature) };
}
const describeBudgetCard = (p) => [(p.lines || []).map((l, i) => `${i + 1}. ${l}`).join('\n'), (p.notes || []).join('\n'), p.balances?.length ? `Balances after:\n${p.balances.join('\n')}` : ''].filter(Boolean).join('\n\n');

// Says something in the assistant chat, or in a topic channel, in the app and in Discord, and remembers it.
function tellChat(text, from = '', { memory = text, ...how } = {}) {
  const channelId = channels.isTopic(from) ? from : resolveChannelIdByRole('assistant');
  logAppMessage({ role: 'assistant', text, delivered: true, channelId, ...how });
  remember(channelId, 'assistant', memory);
  if (!getClientForRole('assistant').connected) return;
  fetchTextChannel(channelId, 'assistant')
    .then(async (channel) => { for (const content of chunkText(`${channels.tag(channelId)}${text}`, 1900)) await channel.send({ content, allowedMentions: { parse: [] } }); })
    .catch((err) => console.warn('[discord-bridge] Not posted to Discord:', err.message));
}

// "yes" typed in the chat right after a budget card counts as a tap on it, but only if it can't mean anything else.
function budgetCardMeant(text, logId, channelId) {
  const word = String(text).trim().replace(/[\s.!]+$/, '').toLowerCase();
  const action = /^(yes|yes please|yep|yeah|confirm|approve|go ahead|do it|yes do it|haan|han|ji|jee)$/.test(word) ? 'yes' : /^(no|nope|cancel|don['’]?t|nahi|nahin)$/.test(word) ? 'no' : '';
  if (!action) return null;
  // Discord shows the cards of every channel in one place, so there all of them count.
  const inApp = db.prepare('SELECT via FROM app_messages WHERE id = ?').get(logId)?.via === 'app';
  const ch = channels.ch(channelId);
  const open = db.prepare("SELECT * FROM pending_approvals WHERE status = 'pending' ORDER BY created_at DESC").all().filter((a) => (!inApp || channels.ch(a.channel_id) === ch) && Date.now() - Date.parse(a.created_at) < 30 * 60 * 1000);
  if (open.length !== 1 || open[0].action_type !== 'budget_change') return null;
  if (db.prepare("SELECT 1 FROM app_messages WHERE (? OR ch = ?) AND role = 'user' AND id < ? AND created_at > ?").get(inApp ? 0 : 1, ch, logId, open[0].created_at)) return null;
  try {
    if (db.prepare("SELECT 1 FROM agent_tasks WHERE status = 'waiting'").get()) return null; // could be the answer to that question
  } catch {
    // No tasks yet.
  }
  return { id: open[0].id, action };
}

// One try only. A second one after a timeout could put the entry in the sheet twice.
async function postOnceToN8n(url, body) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Secret': BRIDGE_SHARED_SECRET },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    if (err.cause?.code === 'ECONNREFUSED') throw httpError(502, 'n8n is not running');
    return false; // it may have arrived
  }
  if (!res.ok) throw httpError(502, `n8n answered HTTP ${res.status}`);
  return true;
}
const waitFor = async (check, ms = 12000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return check();
};

// change: one exact row to correct or clear, already checked by budget.js. WF3 checks the row again before touching it.
const budgetErrors = new Map(); // entry id -> why WF3 did not write it
async function saveBudgetEntry({ pending_id: pendingId, key, entry, change, waitMs }) {
  const structured = change ? { ...change } : cleanBudgetEntry(entry);
  if (!pendingId && !/^[\w-]{8,60}$/.test(key || '')) throw httpError(400, 'key is required');
  const id = pendingId ? String(pendingId) : `toad-${key}`;
  const old = stmtGetPendingById.get(id);
  if (pendingId && !old) throw httpError(404, 'That entry is gone');
  const saved = () => stmtGetPendingById.get(id)?.status === 'resolved';
  const over = () => budgetErrors.has(id) || ['resolved', 'failed'].includes(stmtGetPendingById.get(id)?.status);
  budgetErrors.delete(id);
  const outcome = async () => {
    await waitFor(over, waitMs);
    const error = saved() ? '' : budgetErrors.get(id);
    budgetErrors.delete(id);
    return { saved: saved(), ...(error ? { error } : {}) };
  };
  if (old && ['resolved', 'ignored'].includes(old.status)) {
    if (!pendingId && old.status === 'resolved') return { saved: true }; // the same tap, sent again
    throw httpError(409, 'That entry was already handled');
  }
  if (old?.status === 'saving' && (!pendingId || Date.now() - Date.parse(old.updated_at) < SAVING_MS)) return { saved: await waitFor(saved) };
  const ts = nowIso();
  const emailId = old ? old.email_message_id : `manual-${id}`;
  if (!old) stmtInsertPending.run(id, emailId, resolveChannelIdByRole('budget'), JSON.stringify({ ...structured, _manual: true }), ts, ts);
  if (old?.status === 'pending' ? !claimPending(id) : false) throw httpError(409, 'That entry is already being saved');
  stmtResolvePending.run('saving', ts, id);
  if (old) structured.sender = getDraft(old).sender;
  else structured.sender = 'Toad';
  try {
    await postOnceToN8n(N8N_REPLY_WEBHOOK_URL, {
      discord_message_id: id,
      reply_message_id: null,
      channel_id: old?.channel_id || resolveChannelIdByRole('budget'),
      user_id: 'toad',
      user_reply: `[UI Submit] ${structured.summary}`,
      message_id: emailId,
      structured_override: { ...structured, message_id: emailId, discord_message_id: id },
      pending_record: { discord_message_id: id, email_message_id: emailId, message_id: emailId, extracted: structured, extracted_json: structured },
    });
  } catch (err) {
    stmtResolvePending.run(old ? 'pending' : 'failed', nowIso(), id); // nothing was written, so it can be tried again
    throw err;
  }
  return outcome();
}

// Changes a card in Discord to match what was done in the app. Discord being down is fine.
function updateDiscordCard(role, channelId, messageId, embed) {
  if (!channelId || !getClientForRole(role).connected) return;
  fetchTextChannel(channelId, role)
    .then((channel) => channel.messages.fetch(messageId))
    .then((message) => message.edit({ embeds: [embed], components: [] }))
    .catch(() => {});
}

function skipBudgetEntry(id) {
  const row = stmtGetPendingById.get(id);
  if (!row) throw httpError(404, 'That entry is gone');
  if (!['pending', 'saving'].includes(row.status) || (row.status === 'saving' && Date.now() - Date.parse(row.updated_at) < SAVING_MS)) throw httpError(409, 'That entry was already handled');
  const ts = nowIso();
  stmtResolvePending.run('ignored', ts, id);
  stmtUpsertEmail.run(row.email_message_id, 'ignored', null, ts);
  uiDrafts.delete(id);
  budgetRev += 1;
  updateDiscordCard('budget', row.channel_id, id, buildResolvedEmbed('ignored', 'Skipped in Toad, not added to the Budget sheet.', null));
}

// The newest personal datesheet, for the University screen. Its exams can be put on the list once.
function getAppExams() {
  const job = db.prepare("SELECT * FROM workspace_jobs WHERE kind = 'datesheet' AND status = 'ready' ORDER BY created_at DESC LIMIT 1").get();
  const p = parseJsonSafe(job?.payload_json);
  const exams = (Array.isArray(p.exams) ? p.exams : []).filter((e) => e && typeof e === 'object');
  // After the last exam there is nothing left to offer.
  if (!exams.length || !exams.some((e) => String(e.date || '') >= todayIso())) return null;
  return {
    id: job.id, asked: Boolean(examsCard(p)), planning: uniBusy(job.id, 'plan'),
    exams: exams.slice(0, 30).map((e) => ({ course: quoted(e.course, 80) || 'Exam', date: plainText(e.date, 10), day: plainText(e.day, 12), time: plainText(e.time, 40), room: plainText(e.room, 60) })),
  };
}
// The card for adding them, unless it was turned down or failed.
const examsCard = (payload) => {
  const a = payload.exams_card ? stmtGetApprovalById.get(payload.exams_card) : null;
  return a && ['pending', 'executing', 'approved'].includes(a.status) ? a : null;
};
async function askToAddExams(job, channelId) {
  const p = parseJsonSafe(job.payload_json);
  const exams = Array.isArray(p.exams) ? p.exams : [];
  if (exams.length === 0) throw httpError(400, 'No exam dates were found in that datesheet');
  const card = examsCard(p);
  if (card) throw httpError(409, card.status === 'approved' ? 'Those exams are already on your list' : 'There is already a card waiting for your yes');
  const tasks = exams.map((ex) => ({
    title: `[Exam] ${ex.course || 'Course'}${ex.time ? ` (${ex.time})` : ''}`,
    due_date: ex.date || '',
    notes: [ex.day ? `Day: ${ex.day}` : '', ex.time ? `Time: ${ex.time}` : '', ex.room ? `Room: ${ex.room}` : ''].filter(Boolean).join(' | '),
  }));
  const made = await createApprovalCard({
    channelId, actionType: 'create_batch_tasks', title: `Add ${tasks.length} Personal Exams to Google Tasks`,
    summary: 'Confirm to add these exams to your Google Tasks list.', payload: { tasks },
    request: 'Add every exam from my personal datesheet to my Google Tasks.',
    mustAsk: true, // the exams come from a file
  });
  db.prepare("UPDATE workspace_jobs SET payload_json = json_set(payload_json, '$.exams_card', ?) WHERE id = ?").run(made.approval_id, job.id);
  return made;
}
async function askForStudyPlan(job, channelId) {
  const p = parseJsonSafe(job.payload_json);
  if (uniBusy(job.id, 'plan')) throw httpError(409, 'Toad is already working on that');
  uniWork.set(`${job.id}:plan`, Date.now());
  try {
    await postOnceToN8n(N8N_DUET_WORKER_WEBHOOK_URL, {
      mode: 'study_plan', job_id: job.id, channel_id: channelId, datesheet_markdown: p.personal_markdown || '', exams: Array.isArray(p.exams) ? p.exams : [], context: getDuetContext(),
    });
  } catch (err) {
    uniWork.delete(`${job.id}:plan`);
    throw err;
  }
}

const uniDrafts = new Map(); // "<card>:draft" -> how saving it in Gmail went
const uniWork = new Map(); // "<card>:<mode>" -> when the app asked for it
const UNI_WORK_MS = 10 * 60 * 1000;
const uniBusy = (id, kind) => Date.now() - (uniWork.get(`${id}:${kind}`) || 0) < UNI_WORK_MS;
const UNI_MODES = { kickstart: 'uni_kickstart', notes: 'uni_notes', subtasks: 'uni_subtasks' };
function getAppUni() {
  return db.prepare("SELECT * FROM uni_tasks WHERE status = 'open' ORDER BY created_at DESC LIMIT 60").all().map((r) => {
    const t = parseJsonSafe(r.payload_json);
    const url = String(t.classroom_url || '');
    return {
      id: r.discord_message_id,
      google_id: r.google_task_id || '',
      title: plainText(t.title, 200) || 'University task',
      course: plainText(t.course, 80), type: plainText(t.type, 40), priority: plainText(t.priority, 20).toLowerCase(), due: plainText(t.due_date, 40), time: plainText(t.due_time, 5),
      summary: String(t.summary || '').trim().slice(0, 1500),
      from: plainText(t.sender || t.sender_email, 120), to: plainText(t.sender_email, 120),
      subject: plainText(t.subject || t.title, 150), reply: String(t.suggested_reply || '').slice(0, 2000),
      url: /^https:\/\/[\w.-]+\.google\.com\//.test(url) ? url.slice(0, 500) : '',
      files: (Array.isArray(t.attachments) ? t.attachments : []).map((a) => plainText(a?.original_name || a?.filename, 120)).filter(Boolean).slice(0, 8),
      busy: Object.keys(UNI_MODES).filter((k) => uniBusy(r.discord_message_id, k)),
      at: r.created_at,
    };
  });
}

async function runUniAction(id, action, body) {
  const row = stmtGetUniTaskById.get(id);
  if (!row) throw httpError(404, 'That task is gone');
  if (row.status !== 'open') throw httpError(409, 'That task was already handled');
  const task = parseJsonSafe(row.payload_json);
  if (action === 'dismiss') {
    dismissUniTask(row, 'Dismissed in Toad.');
    return { done: true };
  }
  if (action === 'done') {
    await finishUniTask(row).catch(() => { throw httpError(502, 'Google Tasks couldn’t be updated, so it isn’t marked as done. Try again in a minute'); });
    return { done: true };
  }
  if (action === 'draft') {
    const subject = plainText(body.subject, 150);
    const reply = String(body.text || '').trim().slice(0, 5000);
    if (!subject || !reply) throw httpError(400, 'Write a subject and a message');
    uniDrafts.delete(`${id}:draft`);
    await postOnceToN8n(N8N_UNI_ACTION_WEBHOOK_URL, {
      action: 'draft_reply', discord_message_id: id, email_id: row.email_id || '', thread_id: task.thread_id || '', sender_email: task.sender_email || '', subject, title: task.title || '', reply_text: reply,
    });
    const key = `${id}:draft`;
    await waitFor(() => uniDrafts.has(key), 25000);
    const said = uniDrafts.get(key);
    uniDrafts.delete(key);
    if (said && !said.ok) throw httpError(502, 'Gmail didn’t save the draft. Try again in a minute');
    return { done: Boolean(said) };
  }
  if (uniBusy(id, action)) throw httpError(409, 'Toad is already working on that');
  uniWork.set(`${id}:${action}`, Date.now());
  try {
    await postOnceToN8n(N8N_DUET_WORKER_WEBHOOK_URL, {
      mode: UNI_MODES[action], discord_message_id: id, channel_id: row.channel_id, task,
      attachments: Array.isArray(task.attachments) ? task.attachments : [], context: getDuetContext(),
    });
  } catch (err) {
    uniWork.delete(`${id}:${action}`);
    throw err;
  }
  return { done: false };
}
// Work asked for in the app is answered in the app too, not only under the card in Discord.
function takeUniWork(cardId) {
  const asked = Object.keys(UNI_MODES).filter((k) => uniBusy(cardId, k));
  // Cards don't say which work an answer belongs to. The oldest one is the best guess.
  const first = asked.sort((a, b) => uniWork.get(`${cardId}:${a}`) - uniWork.get(`${cardId}:${b}`))[0];
  if (first) uniWork.delete(`${cardId}:${first}`);
  return Boolean(first);
}

const server = http.createServer(async (req, res) => {
  let inApp = false; // the app has this message, even if Discord fails after that
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/healthz') {
      return sendJson(res, 200, {
        ok: true,
        discord_connected: discordConnected,
        assistant_connected: assistantConnected,
        dual_bot: Boolean(DISCORD_ASSISTANT_BOT_TOKEN),
        interactive_ui: true,
        duet_brain: true,
        ...(discordConnected ? {} : { reason: discordReason }),
        ...(DISCORD_ASSISTANT_BOT_TOKEN && !assistantConnected ? { assistant_reason: assistantReason } : {}),
      });
    }

    if (!verifySecret(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }

    if (req.method === 'GET' && pathname === '/assistant/context') {
      return sendJson(res, 200, {
        ok: true,
        ...getDuetContext(),
      });
    }

    if (req.method === 'POST' && pathname === '/assistant/memory') {
      const { requires_confirmation: requiresConfirmation, channel_id: channelId, ...body } = await readJsonBody(req);
      if (requiresConfirmation === true) {
        const created = await createApprovalCard({
          channelId,
          actionType: 'memory_update',
          title: 'Save to Duet memory?',
          summary: 'An email, calendar or file was part of this, so check that these really came from you.',
          payload: body,
        });
        return sendJson(res, 200, { ok: true, saved: [], pending_approval: true, ...created });
      }
      const saved = applyDuetMemoryUpdates(body, channelId);
      return sendJson(res, 200, {
        ok: true,
        saved,
        context: getDuetContext(),
      });
    }

    if (req.method === 'GET' && pathname === '/app/state') {
      warmAssistant(); // the app only asks while it's on screen
      return sendJson(res, 200, { ok: true, ...getAppState() });
    }

    if (req.method === 'GET' && pathname === '/app/search') {
      return sendJson(res, 200, { ok: true, results: searchHistory(url.searchParams.get('q')) });
    }

    if (req.method === 'GET' && pathname === '/app/busy') {
      return sendJson(res, 200, { ok: true, busy: anyBusy() });
    }

    if (req.method === 'POST' && pathname === '/app/erase') {
      const body = await readJsonBody(req);
      if (body.confirm !== 'DELETE') return sendJson(res, 400, { ok: false, error: 'Not confirmed' });
      if (anyBusy()) return sendJson(res, 409, { ok: false, error: 'An answer is still being written' });
      const deleted = eraseBridge(db, { reminders: body.reminders === true, backups: body.backups === true, backupDir: BACKUP_DIR, reseed: seedDuetDefaults });
      return sendJson(res, 200, { ok: true, deleted });
    }

    if (req.method === 'POST' && pathname === '/app/chat') {
      return sendJson(res, 200, { ok: true, id: await startAppChat(await readJsonBody(req, 5 * 1024 * 1024)) });
    }

    // The only way to change what is allowed without asking. toad-app calls it for the signed-in user.
    if (req.method === 'POST' && pathname === '/app/permissions') {
      const body = await readJsonBody(req);
      permissions.set(body.action_type, body.on);
      return sendJson(res, 200, { ok: true, permissions: permissions.list() });
    }
    if (req.method === 'POST' && pathname === '/app/channels') {
      return sendJson(res, 200, { ok: true, id: channels.create(await readJsonBody(req)) });
    }
    if (req.method === 'POST' && pathname === '/app/channels/dismiss') {
      channels.dismissIdea((await readJsonBody(req)).name);
      return sendJson(res, 200, { ok: true });
    }
    const appChannel = pathname.match(/^\/app\/channels\/(\d{1,15})$/);
    if (req.method === 'POST' && appChannel) {
      channels.update(appChannel[1], await readJsonBody(req));
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/app/call-log') {
      return sendJson(res, 200, { ok: true, id: logCall(await readJsonBody(req, 1024 * 1024)) });
    }

    if (req.method === 'GET' && pathname === '/app/budget') {
      return sendJson(res, 200, { ok: true, ...(await getAppBudget(url.searchParams.get('month') || '')) });
    }
    if (req.method === 'GET' && pathname === '/budget/text') {
      const month = url.searchParams.get('month') || '';
      const text = await orLast(getBudgetText(month, Number(url.searchParams.get('age')) * 1000 || undefined), url.searchParams.get('wait'), () => budgetCache.data && !month && getBudgetText('', 0, true));
      return text ? sendJson(res, 200, { ok: true, text }) : sendJson(res, 502, { ok: false, error: 'The budget sheet can\u2019t be read right now, or it has no page for that month' });
    }
    if (req.method === 'GET' && pathname === '/budget/entries') {
      const month = url.searchParams.get('month') || '';
      if (month && !BUDGET_MONTH.test(month)) throw httpError(400, 'Write the month like Dec 2026');
      return sendJson(res, 200, { ok: true, text: await budget.find(month, url.searchParams.get('q') || '') });
    }
    // What a change would do, without doing it.
    if (req.method === 'POST' && pathname === '/budget/plan') {
      const { changes } = await readJsonBody(req);
      const p = await budget.plan(changes);
      return sendJson(res, 200, { ok: true, changes: p.changes, lines: p.lines, notes: p.notes, similar: p.similar, balances: p.balances });
    }
    // Which of these emails were not handled yet.
    if (req.method === 'POST' && pathname === '/emails/unseen') {
      const { ids } = await readJsonBody(req);
      if (!Array.isArray(ids)) throw httpError(400, 'ids is required');
      return sendJson(res, 200, { ok: true, ids: ids.map(String).filter((id) => !stmtGetEmail.get(id)) });
    }
    // Told by the app service, which is the one that sends notifications.
    if (req.method === 'POST' && pathname === '/watch/report') {
      const { push } = await readJsonBody(req);
      if (!['ok', 'failing', 'gone'].includes(push)) throw httpError(400, 'Unknown state');
      watch.report('push', push);
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && pathname === '/app/budget/entry') {
      return sendJson(res, 200, { ok: true, ...(await saveBudgetEntry(await readJsonBody(req))) });
    }
    const appSkip = pathname.match(/^\/app\/budget\/([\w-]{1,80})\/skip$/);
    if (req.method === 'POST' && appSkip) {
      skipBudgetEntry(appSkip[1]);
      return sendJson(res, 200, { ok: true });
    }
    const appUni = pathname.match(/^\/app\/uni\/([\w-]{1,80})\/(done|dismiss|draft|kickstart|notes|subtasks)$/);
    if (req.method === 'POST' && appUni) {
      return sendJson(res, 200, { ok: true, ...(await runUniAction(appUni[1], appUni[2], await readJsonBody(req))) });
    }

    const appExams = pathname.match(/^\/app\/exams\/([\w-]{1,64})\/(add|plan)$/);
    if (req.method === 'POST' && appExams) {
      const job = stmtGetWorkspaceJobById.get(appExams[1]);
      if (job?.kind !== 'datesheet') throw httpError(404, 'That datesheet is gone');
      if (appExams[2] === 'add') await askToAddExams(job, resolveChannelIdByRole('assistant')); // where its card shows in the app
      else await askForStudyPlan(job, resolveChannelIdByRole('assistant'));
      return sendJson(res, 200, { ok: true });
    }

    const appApproval = pathname.match(/^\/app\/approvals\/([\w-]+)$/);
    if (req.method === 'POST' && appApproval) {
      const { action } = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, ...(await resolveApproval(appApproval[1], action)) });
    }

    const appReminder = pathname.match(/^\/app\/reminders\/(\d+)\/cancel$/);
    if (req.method === 'POST' && appReminder) {
      const id = Number(appReminder[1]);
      if (stmtGetReminderById.get(id)?.status !== 'active') {
        return sendJson(res, 404, { ok: false, error: 'That reminder is already gone.' });
      }
      stmtUpdateReminderStatus.run('cancelled', nowIso(), id);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/workspace/extract') {
      const body = await readJsonBody(req, 25 * 1024 * 1024);
      const subdir = ['uploads', 'inbox', 'uni', 'research'].includes(body.subdir) ? body.subdir : 'inbox';
      const filename = `${Date.now()}-${sanitizeFilename(body.filename || 'attachment.bin')}`;
      if (!body.content_base64) {
        return sendJson(res, 400, { ok: false, error: 'content_base64 is required' });
      }
      const dir = path.join(WORKSPACE_DIR, subdir);
      fs.mkdirSync(dir, { recursive: true });
      const fullPath = safeWorkspacePath(path.join(dir, filename));
      fs.writeFileSync(fullPath, Buffer.from(String(body.content_base64), 'base64'));
      const maxChars = Number.parseInt(String(body.max_chars || '26000'), 10) || 26000;
      const extracted = await runFileExtractor(fullPath, maxChars);
      return sendJson(res, 200, {
        ...extracted,
        original_name: body.filename || filename,
      });
    }

    if (req.method === 'POST' && pathname === '/workspace/write') {
      const body = await readJsonBody(req, 5 * 1024 * 1024);
      const art = writeWorkspaceArtifact(body.subdir || 'research', body.filename || `note-${Date.now()}.md`, body.content || '');
      return sendJson(res, 200, { ok: true, ...art });
    }

    if (req.method === 'POST' && pathname === '/workspace/job') {
      const body = await readJsonBody(req, 5 * 1024 * 1024);
      const jobId = String(body.id || `job-${Date.now().toString(36)}`);
      const ts = nowIso();
      stmtUpsertWorkspaceJob.run(
        jobId,
        String(body.kind || 'datesheet'),
        String(body.channel_id || resolveChannelIdByRole('uni')),
        body.discord_message_id ? String(body.discord_message_id) : null,
        body.file_path ? String(body.file_path) : null,
        JSON.stringify(body.payload || {}),
        String(body.status || 'open'),
        ts,
        ts
      );
      return sendJson(res, 200, { ok: true, id: jobId });
    }

    if (req.method === 'POST' && pathname === '/discord/datesheet-card') {
      const body = await readJsonBody(req, 5 * 1024 * 1024);
      const jobId = String(body.job_id || `ds-${Date.now().toString(36)}`);
      const botRole = body.channel_role === 'assistant' ? 'assistant' : 'uni';
      const targetChannelId = body.channel_id || resolveChannelIdByRole(botRole);
      const needsCourses = Boolean(body.needs_courses);
      const inChat = isAssistantChannel(targetChannelId);
      const logged = logAppMessageOnce({
            // One that came by email isn't an answer to anything.
            ...(inChat ? { channelId: targetChannelId } : { kind: 'notice' }),
            title: body.title || 'Your datesheet',
            text: needsCourses
              ? 'I got the datesheet, but your courses aren’t saved yet. Send me your courses and sections, or set them on the card in Discord.'
              : [body.description || '', ...(Array.isArray(body.fields) ? body.fields : []).map((f) => `**${f.name}**\n${f.value}`)]
                  .filter(Boolean)
                  .join('\n\n') || 'Your datesheet is ready.',
            files: body.files,
          });
      inApp = true;
      const keepJob = (channelId, messageId) => stmtUpsertWorkspaceJob.run(jobId, 'datesheet', channels.isTopic(targetChannelId) ? targetChannelId : channelId, messageId, body.file_path ? String(body.file_path) : null,
        JSON.stringify(body.job_payload || {}), needsCourses ? 'awaiting_courses' : 'ready', nowIso(), nowIso());
      keepJob(targetChannelId, null); // also when Discord is down, so the app can use it
      const channel = await fetchTextChannel(targetChannelId, botRole).catch(() => null);
      if (!channel) return sendJson(res, 200, { ok: true, job_id: jobId, discord: false });
      const files = buildDiscordFileAttachments(body.files);

      const embed = buildEmbed({
        title: body.title || (needsCourses ? '📅 University Datesheet Received — Set Your Courses!' : '📅 Your Personal Datesheet'),
        description:
          body.description ||
          (needsCourses
            ? `I received **${body.filename || 'a university datesheet'}**, but your enrolled courses aren't saved yet.\n\nTap **✏️ Set My Courses** below and I'll filter out ONLY your exams immediately.`
            : 'Filtered strictly to your enrolled courses.'),
        fields: Array.isArray(body.fields) ? body.fields : [],
        footer: `Duet Datesheet Builder • Job ${jobId}`,
        color: needsCourses ? LEVEL_COLORS.warning : LEVEL_COLORS.success,
      });

      const components = needsCourses
        ? [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`cp:set_courses:${jobId}`)
                .setLabel('Set My Courses & Build')
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Primary)
            ),
          ]
        : [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`cp:add_exams:${jobId}`)
                .setLabel('Add Exams to Tasks')
                .setEmoji('📅')
                .setStyle(ButtonStyle.Success),
              new ButtonBuilder()
                .setCustomId(`cp:study_plan:${jobId}`)
                .setLabel('Build Study Plan')
                .setEmoji('📖')
                .setStyle(ButtonStyle.Primary),
              new ButtonBuilder()
                .setCustomId(`cp:set_courses:${jobId}`)
                .setLabel('Update Courses & Rebuild')
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Secondary)
            ),
          ];

      const sent = await channel.send({ ...tagged(targetChannelId), embeds: [embed], components, ...(files.length > 0 ? { files } : {}) });
      stmtMarkAppMessageDelivered.run(logged.id);
      keepJob(channel.id, sent.id);
      return sendJson(res, 200, { ok: true, job_id: jobId, discord_message_id: sent.id, channel_id: channel.id });
    }

    if (req.method === 'POST' && pathname === '/agent/progress') {
      const body = await readJsonBody(req);
      if (!body.task?.id) return sendJson(res, 400, { ok: false, error: 'task is required' });
      const channel = await fetchTextChannel(body.channel_id || resolveChannelIdByRole('assistant'), 'assistant');
      const payload = tagged(body.channel_id, buildAgentTaskMessage(body.task, body.moved === true));
      if (body.message_id) {
        const existing = await channel.messages.fetch(String(body.message_id)).catch(() => null);
        if (existing) {
          await existing.edit(payload);
          return sendJson(res, 200, { ok: true, discord_message_id: existing.id });
        }
      }
      if (body.moved === true) return sendJson(res, 200, { ok: true });
      const sent = await channel.send(payload);
      return sendJson(res, 200, { ok: true, discord_message_id: sent.id });
    }

    if (req.method === 'POST' && pathname === '/discord/assistant-approve') {
      const body = await readJsonBody(req);
      const created = await createApprovalCard({
        channelId: body.channel_id || resolveChannelIdByRole('assistant'),
        actionType: body.action_type || 'custom',
        title: body.title || 'Confirm Action',
        summary: body.summary || 'Review and confirm before execution.',
        payload: body.payload || {},
        request: body.request || '',
        own: typeof body.own === 'string' ? body.own.trim() : '',
        // The caller has to say that no file, email or web text was involved. One that says nothing gets an ordinary card,
        // and so does one whose own check already had doubts.
        mustAsk: body.from_files !== false || Boolean(body.outside) || ![undefined, null, 'match'].includes(body.checked),
      });
      return sendJson(res, 200, { ok: true, ...created });
    }

    if (req.method === 'POST' && pathname === '/discord/approval-done') {
      const body = await readJsonBody(req);
      const approvalId = String(body.approval_id || '');
      const approval = stmtGetApprovalById.get(approvalId);
      if (!approval) {
        return sendJson(res, 404, { ok: false, error: 'Approval not found' });
      }
      const ok = body.ok !== false;
      const detail = String(body.detail || (ok ? 'Action executed successfully.' : 'Execution failed.'));
      stmtUpdateApprovalStatus.run(ok ? 'approved' : 'failed', nowIso(), approvalId);
      tellAllowed(approvalId, body.detail);
      if (approval.action_type === 'create_batch_tasks') sync.invalidate();
      try {
        const channel = await fetchTextChannel(approval.channel_id, 'assistant');
        const origMsg = approval.discord_message_id
          ? await channel.messages.fetch(approval.discord_message_id).catch(() => null)
          : null;
        const embed = buildApprovalEmbed(
          approval,
          ok ? `✅ Approved & Executed — ${approval.title}` : `⚠️ Execution Failed — ${approval.title}`,
          ok ? LEVEL_COLORS.success : LEVEL_COLORS.error,
          detail
        );
        if (origMsg) {
          await origMsg.edit({ embeds: [embed], components: [] }).catch(() => {});
        } else {
          await channel.send(tagged(approval.channel_id, { embeds: [embed] })).catch(() => {});
        }
      } catch (err) {
        console.warn('[discord-bridge] Failed to update approval card:', err.message);
      }
      return sendJson(res, 200, { ok: true, approval_id: approvalId });
    }

    if (req.method === 'GET' && pathname === '/assistant/reminders/due') {
      const now = nowIso();
      const quietStr = getSettingValue('quiet_hours', '23:00-07:00');
      const inQuiet = isInQuietHoursPkt(quietStr);
      const paused = getSettingValue('paused', '0') === '1';
      const rows = stmtGetDueReminders.all(now).filter((r) => {
        if (!paused || r.recurrence === 'once') return true;
        // Paused: this run is skipped, so nothing piles up for later.
        stmtAdvanceReminder.run(computeNextRecurrence(r.due_at, r.recurrence, r.month_day), r.last_run_at, r.id);
        return false;
      });
      const due = rows.filter((r) => !inQuiet || Boolean(r.urgent));
      return sendJson(res, 200, {
        ok: true,
        in_quiet_hours: inQuiet,
        quiet_hours: quietStr,
        due: due.map((r) => ({
          id: r.id,
          channel_id: r.channel_id,
          title: r.title,
          message: r.message,
          due_at: r.due_at,
          due_pkt: formatPktDateTime(r.due_at),
          recurrence: r.recurrence,
          skill_name: r.skill_name,
          urgent: Boolean(r.urgent),
        })),
      });
    }

    if (req.method === 'POST' && pathname === '/assistant/reminders') {
      const body = await readJsonBody(req);
      const dueIso = parseFlexibleDueAtPkt(body.due_at || body.when || '');
      const title = String(body.title || body.message || '').trim().slice(0, 140);
      if (!dueIso || !title) {
        return sendJson(res, 400, { ok: false, error: 'Valid due_at/when and title are required' });
      }
      const msg = String(body.message || title).trim().slice(0, 600);
      const id = addReminder({
        channelId: body.channel_id, title, message: msg, dueIso, recurrence: body.recurrence, skillName: slugifySkillName(body.skill_name || ''), urgent: body.urgent,
      });
      return sendJson(res, 200, {
        ok: true,
        id,
        due_at: dueIso,
        due_pkt: formatPktDateTime(dueIso),
      });
    }

    if (req.method === 'POST' && pathname.startsWith('/assistant/reminders/') && pathname.endsWith('/ack')) {
      const rawId = pathname.slice('/assistant/reminders/'.length, -'/ack'.length);
      const remId = Number.parseInt(rawId, 10);
      const rem = stmtGetReminderById.get(remId);
      if (!rem) {
        return sendJson(res, 404, { ok: false, error: 'Reminder not found' });
      }
      const ts = nowIso();
      if (rem.recurrence && rem.recurrence !== 'once') {
        const nextDue = computeNextRecurrence(rem.due_at, rem.recurrence, rem.month_day);
        stmtAdvanceReminder.run(nextDue, ts, remId);
        return sendJson(res, 200, { ok: true, id: remId, status: 'active', next_due_at: nextDue });
      }
      stmtUpdateReminderStatus.run('done', ts, remId);
      return sendJson(res, 200, { ok: true, id: remId, status: 'done' });
    }

    if (req.method === 'GET' && pathname.startsWith('/emails/')) {
      const emailId = decodeURIComponent(pathname.slice('/emails/'.length));
      if (!emailId || emailId.includes('/')) {
        return sendJson(res, 400, { ok: false, error: 'Invalid email id' });
      }
      const row = stmtGetEmail.get(emailId);
      return sendJson(res, 200, {
        seen: Boolean(row),
        status: row ? row.status : null,
      });
    }

    if (req.method === 'POST' && pathname.startsWith('/emails/') && pathname.endsWith('/mark')) {
      const rawId = pathname.slice('/emails/'.length, -'/mark'.length);
      const emailId = decodeURIComponent(rawId);
      if (!emailId || emailId.includes('/')) {
        return sendJson(res, 400, { ok: false, error: 'Invalid email id' });
      }
      const body = await readJsonBody(req);
      const status = body.status || 'processed';
      if (status !== 'processed' && status !== 'ignored') {
        return sendJson(res, 400, { ok: false, error: "status must be 'processed' or 'ignored'" });
      }
      const { entry, ...metadata } = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};
      const before = stmtGetEmail.get(emailId);
      // WF3 says what it wrote. Entries from a card or from Toad are told by /discord/resolve instead.
      const told = Boolean(status === 'processed' && entry && metadata.wrote === true && before?.status !== 'processed' && !emailId.startsWith('manual-')
        && !db.prepare('SELECT 1 FROM pending_clarifications WHERE email_message_id = ?').get(emailId));
      stmtUpsertEmail.run(emailId, status, body.metadata !== undefined ? JSON.stringify({ ...metadata, ...(told || parseJsonSafe(before?.metadata_json).told ? { told: true } : {}) }) : null, nowIso());
      if (told) announceEntry(emailId, entry);
      return sendJson(res, 200, { ok: true, email_id: emailId, status });
    }

    if (req.method === 'POST' && pathname === '/discord/notify') {
      const body = await readJsonBody(req);
      const role = String(body.channel_role || '').trim().toLowerCase();
      const isBudgetRole = !role || role === 'budget';
      const botRole = ['ops', 'uni', 'assistant'].includes(role) ? role : 'budget';
      const targetChannelId = body.channel_id || resolveChannelIdByRole(role);
      const priority = String(body.priority || 'info').toLowerCase();
      const autoLevel =
        body.level ||
        (body.action_required || priority === 'high'
          ? 'error'
          : priority === 'medium'
            ? 'warning'
            : 'success');
      const autoFields = Array.isArray(body.fields)
        ? body.fields
        : [
            body.sender ? { name: 'Sender', value: body.sender, inline: true } : null,
            body.category ? { name: 'Category', value: body.category, inline: true } : null,
            body.account ? { name: 'Account', value: body.account, inline: true } : null,
            body.amount ? { name: 'Amount', value: body.amount, inline: true } : null,
            body.date ? { name: 'Date', value: body.date, inline: true } : null,
            body.notes ? { name: 'Notes', value: body.notes, inline: false } : null,
            isBudgetRole && BUDGET_SHEET_URL
              ? { name: 'Google Sheet', value: `[Open Budget Sheet](${BUDGET_SHEET_URL})`, inline: false }
              : null,
          ].filter(Boolean);
      // Already told when it went into the sheet.
      if (isBudgetRole && body.message_id && parseJsonSafe(stmtGetEmail.get(String(body.message_id))?.metadata_json).told) return sendJson(res, 200, { ok: true, repeated: true });
      if (isBudgetRole && !isAssistantChannel(targetChannelId)) {
        logAppMessageOnce({ kind: 'notice', title: 'An email that needs you', via: 'quiet', delivered: true, text: [quoted(body.description || body.summary, 600), body.sender ? `From ${quoted(body.sender)}` : '', quoted(body.notes, 300)].filter(Boolean).join('\n') });
        inApp = true;
      }
      if (role === 'ops') logAppMessageOnce({ kind: 'notice', title: quoted(body.title, 100), text: quoted(body.summary || body.description, 400), via: 'quiet', delivered: true });
      const logged = isAssistantChannel(targetChannelId)
        ? logAppMessageOnce({
            kind: 'notice',
            channelId: targetChannelId,
            title: body.title || '',
            text: [body.description || body.summary || '', ...autoFields.map((f) => `**${f.name}**\n${f.value}`)]
              .filter(Boolean)
              .join('\n\n'),
            files: body.files,
          })
        : null;
      inApp = Boolean(logged);
      const channel = await fetchTextChannel(targetChannelId, botRole);
      const embed = buildEmbed({
        title:
          body.title ||
          (body.action_required || priority === 'high'
            ? `Action Required — ${body.category || 'Email Alert'}`
            : `✅ Logged to Budget — ${body.category || 'Expense'}`),
        url: body.url || (isBudgetRole ? BUDGET_SHEET_URL : undefined) || undefined,
        description: body.description || body.summary || 'New email processed.',
        fields: autoFields,
        footer: body.footer || (body.message_id ? `Email ID: ${String(body.message_id).slice(0, 48)}` : undefined),
        color: body.color,
        level: autoLevel,
      });
      const files = buildDiscordFileAttachments(body.files);
      const sent = await channel.send({ ...tagged(targetChannelId), embeds: [embed], ...(files.length > 0 ? { files } : {}) });
      if (logged) stmtMarkAppMessageDelivered.run(logged.id);
      return sendJson(res, 200, {
        ok: true,
        discord_message_id: sent.id,
        channel_id: channel.id,
      });
    }

    if (req.method === 'POST' && pathname === '/monitor/report') {
      const body = await readJsonBody(req);
      const ok = Boolean(body.ok);
      const issues = Array.isArray(body.issues) ? body.issues : [];
      const metrics = body.metrics && typeof body.metrics === 'object' ? body.metrics : {};
      const issuesKey = issues
        .map((i) => String(i.code || i.message || ''))
        .filter(Boolean)
        .sort()
        .join('|');
      const nowMs = Date.now();
      const prev = stmtGetMonitorState.get();
      const prevOk = prev ? prev.last_ok : null;
      const prevKey = prev ? prev.last_issues_key || '' : '';
      const prevAlertedAt = prev ? Number(prev.last_alerted_at || 0) : 0;
      const sixtyMinMs = 60 * 60 * 1000;

      const botRole = String(body.channel_role || 'ops').trim().toLowerCase() || 'ops';
      const targetChannelId = body.channel_id || resolveChannelIdByRole(botRole);

      if (!ok) {
        const shouldAlert = issuesKey !== prevKey || nowMs - prevAlertedAt >= sixtyMinMs;
        if (shouldAlert) {
          const channel = await fetchTextChannel(targetChannelId, botRole);
          const hasCritical = issues.some((i) => String(i.severity || '').toLowerCase() === 'critical');
          const bat = metrics.battery || {};
          const batStr = bat.available
            ? `${bat.percentage}% (${bat.status || 'UNKNOWN'}, ${bat.temperature ?? '?'}°C)`
            : 'N/A';
          const embed = buildEmbed({
            title: hasCritical ? '🚨 Homelab Alert — Critical Issue' : '⚠️ Homelab Warning',
            description: issues.map((i) => `• **${i.severity || 'warn'}**: ${i.message || i.code}`).join('\n') || 'Health check failed.',
            fields: [
              {
                name: 'Services',
                value: `n8n: ${metrics.n8n_ok ? '🟢' : '🔴'} | Bridge: ${metrics.bridge_ok ? '🟢' : '🔴'} | Net: ${metrics.internet_ok ? '🟢' : '🔴'}`,
                inline: false,
              },
              { name: 'Battery', value: batStr, inline: true },
              { name: 'RAM Free', value: `${metrics.ram_avail_mb ?? '?'} MB`, inline: true },
              { name: 'Disk Used', value: `${metrics.disk_use_pct ?? '?'}%`, inline: true },
            ],
            footer: body.checked_at ? `Checked at ${body.checked_at}` : undefined,
            color: hasCritical ? LEVEL_COLORS.error : LEVEL_COLORS.warning,
          });
          await channel.send({ embeds: [embed] });
          stmtUpsertMonitorState.run(0, issuesKey, nowMs);
          return sendJson(res, 200, { ok: true, alerted: true });
        }
        stmtUpsertMonitorState.run(0, issuesKey, prevAlertedAt);
        return sendJson(res, 200, { ok: true, alerted: false });
      }

      if (prevOk === 0) {
        const channel = await fetchTextChannel(targetChannelId, botRole);
        const bat = metrics.battery || {};
        const batStr = bat.available ? `${bat.percentage}% (${bat.status || 'UNKNOWN'})` : 'N/A';
        const embed = buildEmbed({
          title: '✅ Homelab Monitor — Recovered',
          description: 'All monitored services and thresholds are back to normal.',
          fields: [
            { name: 'Uptime', value: String(metrics.uptime_str || 'unknown'), inline: true },
            { name: 'Battery', value: batStr, inline: true },
            { name: 'RAM Free', value: `${metrics.ram_avail_mb ?? '?'} MB`, inline: true },
          ],
          footer: body.checked_at ? `Checked at ${body.checked_at}` : undefined,
          color: LEVEL_COLORS.success,
        });
        await channel.send({ embeds: [embed] });
        stmtUpsertMonitorState.run(1, '', prevAlertedAt);
        return sendJson(res, 200, { ok: true, alerted: true });
      }

      stmtUpsertMonitorState.run(1, '', prevAlertedAt);
      return sendJson(res, 200, { ok: true, alerted: false });
    }

    if (req.method === 'POST' && pathname === '/discord/uni-task') {
      const body = await readJsonBody(req);
      const targetChannelId = body.channel_id || resolveChannelIdByRole('uni');
      // Kept first, and once per email: with Discord down the card follows later, and nothing is added to Google twice.
      const known = stmtGetUniTaskByEmail.get(String(body.email_id || ''));
      if (known) return sendJson(res, 200, { ok: true, discord_message_id: known.discord_message_id, repeated: true });
      const id = `uni-${crypto.randomUUID()}`;
      const ts = nowIso();
      const googleId = String(body.google_task_id || '');
      stmtInsertUniTask.run(id, String(body.email_id || ''), googleId, String(body.tasklist_id || '@default'), targetChannelId,
        JSON.stringify({ ...body, no_card: true, ...(googleId ? {} : { google_missing: true }) }), ts, ts);
      sync.invalidate();
      await postUniCard(stmtGetUniTaskById.get(id)).catch((err) => console.warn('[discord-bridge] The uni-task card follows later:', err.message));
      return sendJson(res, 200, { ok: true, discord_message_id: id });
    }

    // The to-do list, read once for everyone. `age`: how many seconds old it may be.
    if (req.method === 'GET' && pathname === '/tasks') {
      const reading = sync.read(Math.min(Math.max(Number(url.searchParams.get('age')) || 0, 0), 3600) * 1000);
      const { at, items } = await orLast(reading, url.searchParams.get('wait'), () => sync.last().items && sync.last());
      return sendJson(res, 200, { ok: true, at, tasks: items });
    }

    // Ticks one off in Google, or puts it back.
    if (req.method === 'POST' && pathname === '/tasks/tick') {
      const body = await readJsonBody(req);
      const id = String(body.id || '');
      if (!id || typeof body.done !== 'boolean') return sendJson(res, 400, { ok: false, error: 'id and done are required' });
      const list = plainText(body.list, 200) || sync.last().items?.find((t) => t.id === id)?.list || '@default';
      await agentTool(body.done ? 'complete_task' : 'reopen_task', { id, list });
      sync.told({ id, done: body.done });
      return sendJson(res, 200, { ok: true });
    }

    // Outlook and Google Calendar together.
    if (req.method === 'POST' && pathname === '/calendar') {
      const { start, end } = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, events: await readCalendars({ start, end }) });
    }

    if (req.method === 'POST' && pathname === '/tasks/changed') {
      const body = await readJsonBody(req);
      sync.told({ id: String(body.id || ''), done: typeof body.done === 'boolean' ? body.done : undefined });
      return sendJson(res, 200, { ok: true });
    }

    // What is tracked now, so a new email can be recognised as a change to one of them.
    if (req.method === 'GET' && pathname === '/uni/open') {
      // What was changed in Google Tasks counts, but a slow Google doesn't hold this up for long.
      await Promise.race([sync.read(60000).then(() => sync.settled()).catch(() => {}), new Promise((r) => setTimeout(r, 12000))]);
      return sendJson(res, 200, { ok: true, tasks: getAppUni().map((u) => ({ id: u.id, google_id: u.google_id, title: u.title, course: u.course, type: u.type, due: u.due, time: u.time, summary: u.summary.slice(0, 300), from: u.from })) });
    }

    if (req.method === 'POST' && pathname === '/discord/uni-task-changed') {
      return sendJson(res, 200, { ok: true, ...(await changeUniTask(await readJsonBody(req))) });
    }

    if (req.method === 'POST' && pathname === '/discord/uni-action-done') {
      const body = await readJsonBody(req);
      if (!body.discord_message_id) {
        return sendJson(res, 400, { ok: false, error: 'discord_message_id is required' });
      }
      const row = stmtGetUniTaskById.get(String(body.discord_message_id));
      if (!row) {
        return sendJson(res, 404, { ok: false, error: 'Uni task not found' });
      }
      const payload = parseJsonSafe(row.payload_json);
      const action = String(body.action || '');
      const ok = body.ok !== false;
      const detail = String(body.detail || '');
      // The app reads this, so it can't depend on Discord being up.
      if (action === 'complete_task' && ok) setUniStatus(row.discord_message_id, 'completed', detail);
      if (action === 'draft_reply') uniDrafts.set(`${row.discord_message_id}:draft`, { ok });

      if (getClientForRole('uni').connected && row.channel_id) {
        try {
          const channel = await fetchTextChannel(row.channel_id, 'uni');
          const origMsg = uniCardId(row) ? await channel.messages.fetch(uniCardId(row)).catch(() => null) : null;
          if (action === 'draft_reply') {
            const msgText = ok
              ? detail || '✉️ Draft saved in Gmail Drafts'
              : `⚠️ Draft failed: ${detail || 'Unknown error'}`;
            if (origMsg) {
              await origMsg.reply(msgText).catch(() => {});
            } else {
              await channel.send(msgText).catch(() => {});
            }
          } else if (!ok && origMsg) {
            await origMsg.reply(`⚠️ Action failed: ${detail || 'Unknown error'}`).catch(() => {});
          }
        } catch (err) {
          console.warn('[discord-bridge] Failed to update uni-task card:', err.message);
        }
      }

      return sendJson(res, 200, {
        ok: true,
        discord_message_id: row.discord_message_id,
        action,
      });
    }

    if (req.method === 'POST' && pathname === '/discord/assistant-reply') {
      const body = await readJsonBody(req);
      const botRole = body.channel_role === 'uni' && !channels.isTopic(body.channel_id) ? 'uni' : 'assistant';
      const targetChannelId = body.channel_id || resolveChannelIdByRole(botRole);
      const replyText = String(body.reply || 'Done.');
      const files = buildDiscordFileAttachments(body.files);
      let logged = null;
      if (files.some((f) => /study-plan/.test(f.name))) for (const k of uniWork.keys()) if (k.endsWith(':plan')) uniWork.delete(k);

      if (botRole === 'assistant') {
        // Saved before Discord is contacted, so the app gets the reply even when Discord is down.
        if (isAssistantChannel(targetChannelId)) {
          logged = logAppMessageOnce({ channelId: targetChannelId, text: replyText, files: body.files });
          inApp = true;
        }
        if (!logged || logged.fresh) {
          // The [Attachments: ...] tag also tells WF11 that file text may be in history.
          const sources = files.map((f) => f.name);
          if (body.from_files) sources.push('email, calendar or file text');
          const fileNote = sources.length > 0 ? `\n[Attachments: ${sources.join(', ')}]` : '';
          remember(targetChannelId, 'assistant', replyText + fileNote);
        }
      }
      // Study material is in the app too, wherever it was asked for.
      if (!isAssistantChannel(targetChannelId)) {
        takeUniWork(String(body.reply_to_message_id || ''));
        logAppMessageOnce({ kind: 'notice', title: 'University', text: replyText, files: body.files });
        inApp = true;
      }
      const channel = await fetchTextChannel(targetChannelId, botRole);

      const replyToId = await discordMessageId(String(body.reply_to_message_id || ''));
      if (replyToId) await swapPendingReaction(channel.id, replyToId, '✨', botRole);

      const chunks = chunkText(`${channels.tag(targetChannelId)}${replyText}`, 1900);
      let refMsg = null;
      if (replyToId) {
        refMsg = await channel.messages.fetch(replyToId).catch(() => null);
      }

      for (let i = 0; i < chunks.length; i += 1) {
        const isLast = i === chunks.length - 1;
        const msgPayload = {
          content: chunks[i],
          ...(isLast && files.length > 0 ? { files } : {}),
        };
        if (i === 0 && refMsg) {
          await refMsg.reply(msgPayload).catch(async () => {
            await channel.send(msgPayload);
          });
        } else {
          await channel.send(msgPayload);
        }
      }
      if (logged) stmtMarkAppMessageDelivered.run(logged.id);

      return sendJson(res, 200, {
        ok: true,
        channel_id: channel.id,
      });
    }

    if (req.method === 'POST' && pathname === '/discord/clarify') {
      const body = await readJsonBody(req);
      const emailMessageId = body.email_message_id || body.message_id;
      if (!emailMessageId) {
        return sendJson(res, 400, { ok: false, error: 'email_message_id (or message_id) is required' });
      }
      const rawExtracted = body.extracted !== undefined ? body.extracted : body.extracted_json;
      const extractedObj = parseJsonSafe(rawExtracted);
      const question =
        body.description ||
        body.question ||
        extractedObj.clarification_question ||
        'What was this transaction for?';
      const channel = await fetchTextChannel(body.channel_id);
      const sent = await createClarificationMessage(
        channel,
        String(emailMessageId),
        extractedObj,
        question,
        Boolean(body.is_manual)
      );
      return sendJson(res, 200, {
        ok: true,
        discord_message_id: sent.id,
      });
    }

    if (req.method === 'POST' && pathname === '/discord/resolve') {
      const body = await readJsonBody(req);
      if (!body.discord_message_id) {
        return sendJson(res, 400, { ok: false, error: 'discord_message_id is required' });
      }
      const status = body.status || 'resolved';
      if (!['resolved', 'ignored', 'failed'].includes(status)) {
        return sendJson(res, 400, { ok: false, error: "status must be 'resolved', 'ignored' or 'failed'" });
      }
      const pending = stmtGetPendingById.get(String(body.discord_message_id));
      if (!pending) {
        return sendJson(res, 404, { ok: false, error: 'Pending clarification not found' });
      }

      const ts = nowIso();
      if (status === 'failed') { // WF3 looked at the row and did not touch it
        budgetErrors.set(pending.discord_message_id, plainText(body.error, 200) || 'the sheet refused it');
        if (isAppEntry(pending.discord_message_id)) stmtResolvePending.run('failed', ts, pending.discord_message_id);
        else reopenPending(pending.discord_message_id, { unsure: true, why: NOT_CONFIRMED });
        budgetRev += 1;
        return sendJson(res, 200, { ok: true, discord_message_id: pending.discord_message_id, status });
      }
      stmtResolvePending.run(status, ts, pending.discord_message_id);
      uiDrafts.delete(pending.discord_message_id);
      const emailStatus = status === 'ignored' ? 'ignored' : 'processed';
      stmtUpsertEmail.run(pending.email_message_id, emailStatus, null, ts);

      const targetChannelId = body.channel_id || pending.channel_id;
      const targetReplyId = body.reply_message_id || pending.reply_message_id;
      const emoji = status === 'ignored' ? '🗑️' : '✅';
      await swapPendingReaction(targetChannelId, targetReplyId, emoji);

      invalidateBudgetCache();
      if (discordConnected && targetChannelId) {
        try {
          const channel = await fetchTextChannel(targetChannelId);
          const fin = body.finalized_json && typeof body.finalized_json === 'object' ? body.finalized_json : null;
          const freshSummary = status === 'resolved' ? await budgetOrNull() : null;
          const confirmEmbed = buildResolvedEmbed(status, body.summary, fin, freshSummary);

          // Always clear buttons on the original interactive clarification card & show final status
          // An entry made in Toad has no card yet. One that is part of a change you approved is in the message about that change.
          const id = pending.discord_message_id;
          if (isAppEntry(id)) {
            if (status === 'resolved' && !id.startsWith('toad-apr-')) await channel.send({ content: 'Added in Toad', embeds: [confirmEmbed] }).catch(() => {});
          } else {
            const origMsg = await channel.messages.fetch(id).catch(() => null);
            if (origMsg) await origMsg.edit({ embeds: [confirmEmbed], components: [] }).catch(() => {});
          }

          // If user replied via text message, also reply directly to their text message
          if (targetReplyId) {
            const replyMsg = await channel.messages.fetch(targetReplyId).catch(() => null);
            if (replyMsg) {
              await replyMsg.reply({ embeds: [confirmEmbed] }).catch(() => {});
            }
          }
        } catch (err) {
          console.warn('[discord-bridge] Failed to update confirmation embed:', err.message);
        }
      }

      return sendJson(res, 200, {
        ok: true,
        discord_message_id: pending.discord_message_id,
        status,
      });
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    const code = err.statusCode || 500;
    if (code >= 500) {
      console.error('[discord-bridge] HTTP handler error:', err);
    }
    return sendJson(res, code, { ok: false, error: err.message || 'Internal server error', ...(inApp ? { logged: true } : {}) });
  }
});

// Tells the owner when something stops working: in the app, which also sends a notification, and in #homelab-ops.
const answers = (url) => fetch(url, { signal: AbortSignal.timeout(8000) }).then((r) => { r.body?.cancel(); return r.ok; }, () => false);
const watch = createWatch({
  db,
  openRuns: () => new DatabaseSync(N8N_DB_PATH, { readOnly: true }),
  online: () => fetch('https://www.google.com/generate_204', { signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false),
  alive: (part) => answers({ n8n: `${new URL(N8N_ASSISTANT_WEBHOOK_URL).origin}/healthz/readiness`, agent: `${AGENT_URL}/healthz`, voice: `${VOICE_URL}/healthz`, app: `${TOAD_APP_URL}/` }[part]),
  listTasks: () => sync.read(60000),
  aiFailing: () => fetch(`${AGENT_URL}/healthz`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then((d) => d.ai_failing === true, () => false),
  discordUp: () => !(DISCORD_ASSISTANT_BOT_TOKEN || DISCORD_BOT_TOKEN) || getClientForRole('ops').connected,
  lastBackup: () => {
    try {
      return Math.max(0, ...fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.enc')).map((f) => fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs));
    } catch {
      return 0;
    }
  },
  quiet: () => isInQuietHoursPkt(getSettingValue('quiet_hours', '23:00-07:00')),
  async announce(title, text) {
    logAppMessageOnce({ kind: 'notice', title, text, via: 'discord', delivered: true });
    if (!getClientForRole('ops').connected) return;
    const channel = await fetchTextChannel(resolveChannelIdByRole('ops'), 'ops');
    await channel.send({ content: `**${title}**\n${text}`.slice(0, 1900), allowedMentions: { parse: [] } });
  },
});
setInterval(reopenStuckPending, 60 * 1000).unref();
if (process.env.SYNC !== '0') setInterval(() => sync.read(0).catch((err) => console.warn('[sync] Google Tasks not read:', err.message)), 5 * 60 * 1000).unref();
if (process.env.WATCH !== '0') setInterval(watch.tick, 5 * 60 * 1000).unref();

seedAppMessages();
// A restart in the middle of a budget change: say so, because it may be half done.
if (db.prepare("UPDATE pending_approvals SET status = 'failed' WHERE action_type = 'budget_change' AND status = 'executing'").run().changes > 0) {
  logAppMessage({ role: 'assistant', text: 'I was restarted while changing your budget, so it may be only partly done. Please check the sheet, or ask me what is in it.' });
}
// The same for something that was being done without asking. If n8n still says how it went, that is told too.
for (const a of db.prepare("SELECT id FROM pending_approvals WHERE status = 'executing'").all()) tellAllowed(a.id);
server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
  console.log(`[discord-bridge] Listening on http://${BRIDGE_HOST}:${BRIDGE_PORT}`);
  startDiscord();
});

function shutdown(signal) {
  console.log(`[discord-bridge] Received ${signal}, shutting down...`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    if (discordClient) {
      discordClient.destroy();
    }
    if (assistantClient) {
      assistantClient.destroy();
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
