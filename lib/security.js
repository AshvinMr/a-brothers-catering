'use strict';
const crypto = require('crypto');

// ---------- Password hashing: scrypt (memory-hard), per-user random salt ----------
const SCRYPT = { N: 1 << 15, r: 8, p: 1, keylen: 64, maxmem: 128 * 1024 * 1024 };

function scrypt(password, salt, opts) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password.normalize('NFKC'), salt, opts.keylen, { N: opts.N, r: opts.r, p: opts.p, maxmem: SCRYPT.maxmem },
      (err, key) => (err ? reject(err) : resolve(key))));
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}
async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, key] = parts;
  const expected = Buffer.from(key, 'base64');
  const got = await scrypt(password, Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p, keylen: expected.length });
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}
// Used when the e-mail does not exist so response time does not reveal which e-mails are registered.
let DUMMY = null;
async function dummyVerify(password) {
  if (!DUMMY) DUMMY = await hashPassword('not-a-real-password-' + crypto.randomBytes(8).toString('hex'));
  await verifyPassword(password, DUMMY);
  return false;
}

const COMMON = new Set(['password', 'password1', 'password123', '1234567890', '12345678', '123456789', 'qwertyuiop', 'qwerty123',
  'iloveyou', 'admin123', 'welcome1', 'welcome123', 'letmein123', 'abcd1234', 'abc12345', 'india123', 'india@123',
  'password@123', 'passw0rd', 'abrothers', 'catering123']);
function passwordProblem(pw, email = '') {
  if (typeof pw !== 'string') return 'Enter a password.';
  if (pw.length < 10) return 'Password must be at least 10 characters.';
  if (pw.length > 128) return 'Password is too long (maximum 128 characters).';
  const low = pw.toLowerCase();
  if (COMMON.has(low) || /^(.)\1+$/.test(pw)) return 'That password is too easy to guess. Choose something less common.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && low.includes(local)) return 'Password must not contain your e-mail name.';
  if (!/[a-z]/i.test(pw) || !/[0-9\W_]/.test(pw)) return 'Use letters plus at least one number or symbol.';
  return null;
}

// ---------- Random tokens ----------
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const hmacHex = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
// Booking reference: unambiguous characters only (no 0/O/1/I)
function bookingRef() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += A[b[i] % A.length];
  return 'ABC-' + s;
}

// ---------- Rate limiter (sliding window, in memory: fine for one server process) ----------
class Limiter {
  constructor() {
    this.m = new Map();
    this.timer = setInterval(() => {
      const cut = Date.now() - 3600e3 * 2;
      for (const [k, v] of this.m) if (!v.length || v[v.length - 1] < cut) this.m.delete(k);
    }, 60e3);
    this.timer.unref();
  }
  _prune(key, win) {
    const cut = Date.now() - win;
    const a = (this.m.get(key) || []).filter(t => t > cut);
    this.m.set(key, a);
    return a;
  }
  // true = allowed
  check(key, max, win) { return this._prune(key, win).length < max; }
  add(key) { (this.m.get(key) || this.m.set(key, []).get(key)).push(Date.now()); }
  hit(key, max, win) { if (!this.check(key, max, win)) return false; this.add(key); return true; }
  reset(key) { this.m.delete(key); }
}

// ---------- Validation helpers ----------
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const normEmail = e => clean(e, 254).toLowerCase();
function normPhone(p) {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

module.exports = { hashPassword, verifyPassword, dummyVerify, passwordProblem, token, sha256, safeEqual, hmacHex, bookingRef, Limiter, clean, EMAIL_RE, normEmail, normPhone };
