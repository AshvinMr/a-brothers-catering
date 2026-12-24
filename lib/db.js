'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  pw_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','admin')),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  id_hash TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest INTEGER NOT NULL DEFAULT 0,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  idle_ms INTEGER NOT NULL,
  remember INTEGER NOT NULL DEFAULT 0,
  ip TEXT, ua TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS reset_tokens(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  owner_sid TEXT,
  name TEXT NOT NULL, phone TEXT NOT NULL,
  event_type TEXT NOT NULL, event_date TEXT NOT NULL, venue TEXT NOT NULL,
  guests INTEGER, mo INTEGER NOT NULL, af INTEGER NOT NULL, ni INTEGER NOT NULL,
  msg TEXT,
  total INTEGER NOT NULL,       -- rupees, calculated by the server
  advance INTEGER NOT NULL,     -- rupees, calculated by the server
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','confirmed','cancelled')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS bookings_sid ON bookings(owner_sid);
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK(method IN ('razorpay','upi','cash','whatsapp')),
  amount INTEGER NOT NULL,      -- rupees
  status TEXT NOT NULL CHECK(status IN ('created','awaiting_verification','paid','cash_due','whatsapp_pending','rejected')),
  rz_order_id TEXT UNIQUE,
  rz_payment_id TEXT UNIQUE,
  utr TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_booking ON payments(booking_id);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, detail TEXT, ip TEXT
);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  return db;
}
module.exports = { open };
