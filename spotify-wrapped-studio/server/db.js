import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

fs.mkdirSync("data", { recursive: true });
const db = new Database(path.resolve("data/wrapped-studio.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS wrapped (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    year INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS wrapped_tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    wrapped_id INTEGER NOT NULL REFERENCES wrapped(id) ON DELETE CASCADE,
    spotify_id TEXT NOT NULL,
    uri TEXT NOT NULL,
    title TEXT NOT NULL,
    artists TEXT NOT NULL,
    album TEXT,
    image TEXT,
    source_playlists TEXT NOT NULL DEFAULT '[]',
    rating REAL,
    tie_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(wrapped_id, spotify_id)
  );
  CREATE TABLE IF NOT EXISTS wrapped_playlists (
    wrapped_id INTEGER NOT NULL REFERENCES wrapped(id) ON DELETE CASCADE,
    playlist_id TEXT NOT NULL,
    playlist_name TEXT NOT NULL,
    PRIMARY KEY(wrapped_id, playlist_id)
  );
`);
export default db;