// Tiny storage layer: Postgres when DATABASE_URL is set (recommended in production,
// e.g. a free Supabase database), otherwise a local SQLite file. Queries are written
// with `?` placeholders and portable SQL so both backends run the same statements.

import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    seats INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    lang TEXT NOT NULL DEFAULT 'pt',
    gift_mode TEXT NOT NULL DEFAULT 'items',
    confirmed_count INTEGER NOT NULL DEFAULT 0,
    guest_names TEXT,
    dietary TEXT,
    message TEXT,
    opened_at TEXT,
    responded_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gifts (
    id TEXT PRIMARY KEY,
    invite_id TEXT,
    guest_name TEXT,
    message TEXT,
    method TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    items TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reference TEXT UNIQUE,
    created_at TEXT NOT NULL,
    paid_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS gifts_invite_idx ON gifts (invite_id)`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  // The gift list, editable in the admin (seeded from data/gifts.json). title and
  // description hold JSON: { "pt": "...", "en": "...", "es": "..." }.
  `CREATE TABLE IF NOT EXISTS catalog_items (
    id TEXT PRIMARY KEY,
    position INTEGER NOT NULL DEFAULT 0,
    emoji TEXT,
    price_cents INTEGER NOT NULL,
    repeatable INTEGER NOT NULL DEFAULT 0,
    tag TEXT,
    title TEXT NOT NULL,
    description TEXT,
    image TEXT,
    created_at TEXT NOT NULL
  )`,
  // Photos uploaded in the admin, kept in the database (Render's disk is wiped on deploy).
  `CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  // A price that one invite pays instead of the item's normal price.
  `CREATE TABLE IF NOT EXISTS invite_prices (
    invite_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    PRIMARY KEY (invite_id, item_id)
  )`,
];

const TABLES = SCHEMA.map((stmt) => stmt.match(/^CREATE TABLE IF NOT EXISTS (\w+)/)?.[1]).filter(Boolean);

// Columns added after the first release; older databases get them on startup.
const COLUMN_MIGRATIONS = [
  `ALTER TABLE invites ADD COLUMN lang TEXT NOT NULL DEFAULT 'pt'`,
  `ALTER TABLE invites ADD COLUMN gift_mode TEXT NOT NULL DEFAULT 'items'`,
  // NULL = follow the couple's default opening (settings.opening)
  `ALTER TABLE invites ADD COLUMN opening TEXT`,
  // BRL, USD or MXN: what this invite sees and pays. NULL = follow its language (lib/catalog.js)
  `ALTER TABLE invites ADD COLUMN currency TEXT`,
  // The invite's own link preview (WhatsApp card). NULL = the general one from Site › Prévia do link
  `ALTER TABLE invites ADD COLUMN share_title TEXT`,
  `ALTER TABLE invites ADD COLUMN share_text TEXT`,
  `ALTER TABLE invites ADD COLUMN share_image TEXT`,
  // A letter written only for this invite (blank lines split paragraphs). NULL = the site's letter
  `ALTER TABLE invites ADD COLUMN letter_title TEXT`,
  `ALTER TABLE invites ADD COLUMN letter_text TEXT`,
  // The people in guest_names: each one's own WhatsApp (JSON, same order) and who receives the link (lib/people.js)
  `ALTER TABLE invites ADD COLUMN guest_phones TEXT`,
  `ALTER TABLE invites ADD COLUMN guest_lead INTEGER`,
  // The invite's own way of playing the songs, { start, then } as JSON (parsePlay in lib/site.js). NULL = the site's
  `ALTER TABLE invites ADD COLUMN music TEXT`,
  // The language a gift was written in; the other two are translations (public/gift-translate.js)
  `ALTER TABLE catalog_items ADD COLUMN lang TEXT NOT NULL DEFAULT 'pt'`,
  // The part of the photo that shows, { x, y, z } as JSON (parseFocus in lib/catalog.js). NULL = its middle
  `ALTER TABLE catalog_items ADD COLUMN image_focus TEXT`,
  // The currency an invite's own price was typed in; it only applies while the invite uses that currency.
  `ALTER TABLE invite_prices ADD COLUMN currency TEXT NOT NULL DEFAULT 'BRL'`,
  // gifts.amount_cents is always in reais (so totals add up); these keep what was really charged.
  `ALTER TABLE gifts ADD COLUMN paid_currency TEXT`,
  `ALTER TABLE gifts ADD COLUMN paid_cents INTEGER`,
];
function ignoreDuplicateColumn(err) {
  if (!/duplicate column|already exists/i.test(String(err?.message))) throw err;
}

async function createPostgres(url) {
  const { default: pg } = await import('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5, connectionTimeoutMillis: 15_000 });
  // A connection the database closed while it sat idle must not take the whole site down.
  pool.on('error', (err) => console.error('Postgres idle connection error:', err.message));
  const toPg = (sql) => {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
  };
  const query = (sql, params = []) => pool.query(toPg(sql), params);
  return {
    kind: 'postgres',
    all: async (sql, params) => (await query(sql, params)).rows,
    get: async (sql, params) => (await query(sql, params)).rows[0],
    run: async (sql, params) => ({ changes: (await query(sql, params)).rowCount }),
    async migrate() {
      for (const stmt of SCHEMA) await pool.query(stmt);
      for (const stmt of COLUMN_MIGRATIONS) await pool.query(stmt).catch(ignoreDuplicateColumn);
      // Supabase also serves the public schema over its own web API: with row level security on and
      // no policies, only this server (which owns the tables) can read the guests' data.
      for (const table of TABLES) await pool.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    },
  };
}

async function createSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  const plain = (row) => (row ? { ...row } : row);
  return {
    kind: 'sqlite',
    all: async (sql, params = []) => db.prepare(sql).all(...params).map(plain),
    get: async (sql, params = []) => plain(db.prepare(sql).get(...params)),
    run: async (sql, params = []) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
    async migrate() {
      for (const stmt of SCHEMA) db.exec(stmt);
      for (const stmt of COLUMN_MIGRATIONS) {
        try { db.exec(stmt); } catch (err) { ignoreDuplicateColumn(err); }
      }
    },
  };
}

export async function openDb({ databaseUrl, sqliteFile }) {
  const db = databaseUrl ? await createPostgres(databaseUrl) : await createSqlite(sqliteFile);
  await db.migrate();
  return db;
}
