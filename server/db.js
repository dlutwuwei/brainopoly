const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'brainopoly.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '🦊',
  grade INTEGER NOT NULL DEFAULT 3,
  role TEXT NOT NULL DEFAULT 'player',
  games_played INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  best_score INTEGER NOT NULL DEFAULT 0,
  total_score INTEGER NOT NULL DEFAULT 0,
  correct_answers INTEGER NOT NULL DEFAULT 0,
  total_answers INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grade INTEGER NOT NULL,
  subject TEXT NOT NULL,
  difficulty INTEGER NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  answer INTEGER NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'choice',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_questions_filter ON questions(grade, subject, difficulty, active);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  grade INTEGER NOT NULL,
  rounds INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'playing',
  state TEXT NOT NULL,
  summary TEXT,
  final_score INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  finished_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_games_user ON games(user_id, status);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  player_key TEXT NOT NULL,
  user_id INTEGER,
  question_id INTEGER,
  subject TEXT NOT NULL,
  difficulty INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_answers_game ON answers(game_id);

CREATE TABLE IF NOT EXISTS maps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  theme TEXT NOT NULL,
  size INTEGER NOT NULL,
  tiles TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_maps_active ON maps(active, size);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'positive',
  theme TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '✨',
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_events_pick ON events(type, theme, active);
`);

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('games', 'map_id', 'INTEGER');
ensureColumn('games', 'map_name', 'TEXT');
ensureColumn('games', 'map_theme', 'TEXT');
ensureColumn('maps', 'layout_version', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('games', 'map_size', 'INTEGER');
ensureColumn('questions', 'category', "TEXT NOT NULL DEFAULT ''");
ensureColumn('questions', 'type', "TEXT NOT NULL DEFAULT 'choice'");

const DEFAULT_SETTINGS = {
  siteName: '知识大富翁',
  announcement: '每天答对一道题，知识银行就多一枚金币！',
  startingPoints: 200,
  rewardEasy: 20,
  rewardMedium: 30,
  rewardHard: 45,
  rentRate: 0.3,
  startBonus: 20,
  defaultRounds: 8,
  defaultBots: 2,
  questionTime: 30,
  enableEvents: true,
  eventRiskRate: 0.1,
  streakEnabled: true,
  streakLength: 3,
  streakBonus: 20,
  botSkill: 0.7,
};

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key.startsWith('_')) continue;
    try {
      out[row.key] = JSON.parse(row.value);
    } catch {
      out[row.key] = row.value;
    }
  }
  return out;
}

function setSetting(key, value) {
  const raw = JSON.stringify(value);
  db.prepare(
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, raw);
}

function getSecret() {
  const row = db.prepare("SELECT value FROM settings WHERE key = '_secret'").get();
  if (row) {
    try {
      return JSON.parse(row.value);
    } catch {
      return row.value;
    }
  }
  const secret = crypto.randomBytes(32).toString('hex');
  setSetting('_secret', secret);
  return secret;
}

function initSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const row = db.prepare('SELECT key FROM settings WHERE key = ?').get(key);
    if (!row) setSetting(key, value);
  }
  getSecret();
}

module.exports = { db, getSettings, setSetting, initSettings, getSecret, DEFAULT_SETTINGS };
