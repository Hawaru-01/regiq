const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/regiq_local.db');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(path.resolve(__dirname, '../..'), process.env.DB_PATH)
  : DEFAULT_DB_PATH;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const DEFAULT_WINDOWS = [
  { window_id: 1, window_name: 'Counter 1', label: 'Counter 1 - College', is_priority: 0 },
  { window_id: 2, window_name: 'Counter 2', label: 'Counter 2', is_priority: 0 },
  { window_id: 3, window_name: 'Counter 3', label: 'Counter 3', is_priority: 0 },
  { window_id: 4, window_name: 'Counter 4', label: 'Counter 4 - Priority Documents', is_priority: 1 },
];

const DEFAULT_SETTINGS = {
  timeout_sec: '60',
  max_recalls: '2',
  return_window_min: '15',
  sms_enabled: '1',
  tts_enabled: '1',
};

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      user_type TEXT NOT NULL CHECK (user_type IN ('student', 'visitor', 'registrar', 'admin')),
      student_number TEXT UNIQUE,
      email TEXT UNIQUE,
      password_hash TEXT,
      mobile_number TEXT,
      consent_accepted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS service_windows (
      window_id INTEGER PRIMARY KEY,
      window_name TEXT NOT NULL,
      label TEXT NOT NULL,
      is_priority INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      current_ticket_id TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS queue_tickets (
      ticket_id TEXT PRIMARY KEY,
      queue_number TEXT NOT NULL,
      user_id TEXT,
      client_type TEXT NOT NULL DEFAULT 'student',
      priority_category TEXT NOT NULL DEFAULT 'regular',
      transaction_type TEXT NOT NULL,
      assigned_window INTEGER,
      status TEXT NOT NULL DEFAULT 'waiting',
      recall_count INTEGER NOT NULL DEFAULT 0,
      estimated_wait_sec INTEGER NOT NULL DEFAULT 0,
      valid_date TEXT NOT NULL,
      called_at TEXT,
      completed_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL,
      FOREIGN KEY (assigned_window) REFERENCES service_windows(window_id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_queue_tickets_valid_date_status
      ON queue_tickets (valid_date, status);

    CREATE INDEX IF NOT EXISTS idx_queue_tickets_window
      ON queue_tickets (assigned_window, status);
  `);

  const seedWindow = db.prepare(`
    INSERT OR IGNORE INTO service_windows (window_id, window_name, label, is_priority, is_active)
    VALUES (@window_id, @window_name, @label, @is_priority, 1)
  `);

  const seedSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value)
    VALUES (?, ?)
  `);

  const seedAll = db.transaction(() => {
    for (const win of DEFAULT_WINDOWS) {
      seedWindow.run(win);
    }
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      seedSetting.run(key, value);
    }
  });

  seedAll();
  return db;
}

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM system_settings').all();
  return rows.reduce((acc, row) => {
    acc[row.key] = row.value;
    return acc;
  }, {});
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

initDb();

module.exports = {
  db,
  DB_PATH,
  initDb,
  getSettings,
  getSetting,
};
