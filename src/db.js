import Database from 'better-sqlite3';

const db = new Database(process.env.DB_FILE || 'manga.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS manga (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ongoing',
  genres TEXT NOT NULL DEFAULT '[]',
  cover_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chapters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  manga_id INTEGER NOT NULL REFERENCES manga(id) ON DELETE CASCADE,
  number REAL NOT NULL,
  title TEXT DEFAULT '',
  pages TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(manga_id, number)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manga_id INTEGER NOT NULL REFERENCES manga(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, manga_id)
);
`);

// Migrasi: tambah kolom baru pada tabel manga yang sudah ada
const cols = db.prepare('PRAGMA table_info(manga)').all().map((c) => c.name);
const addCol = (name, def) => {
  if (!cols.includes(name)) db.exec(`ALTER TABLE manga ADD COLUMN ${name} ${def}`);
};
addCol('type', "TEXT NOT NULL DEFAULT 'Manga'");
addCol('released', 'INTEGER');
addCol('artist', "TEXT NOT NULL DEFAULT ''");
addCol('is_color', 'INTEGER NOT NULL DEFAULT 0');
addCol('rating', 'REAL');
addCol('followers', 'INTEGER NOT NULL DEFAULT 0');
addCol('views', 'INTEGER NOT NULL DEFAULT 0');
addCol('posted_by', "TEXT NOT NULL DEFAULT 'indo__manga'");
addCol('updated_at', 'TEXT');
addCol('banner_url', 'TEXT');
addCol('view_day', 'TEXT');
addCol('daily_views', 'INTEGER NOT NULL DEFAULT 0');

export default db;
