'use strict';
// A Brothers Catering Service: secure web server. Zero npm dependencies (Node 22.13+).
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cfg = require('./lib/config');
const dbm = require('./lib/db');
const sec = require('./lib/security');
const { sendMail } = require('./lib/mail');

const db = dbm.open(cfg.DB_PATH);
const limiter = new sec.Limiter();
const COOKIE = cfg.HTTPS ? '__Host-sid' : 'sid';
const EVENT_TYPES = ['Wedding', 'Reception', 'Birthday', 'Family function', 'Other'];
const RAZORPAY_ON = !!(cfg.RAZORPAY_KEY_ID && cfg.RAZORPAY_KEY_SECRET);
const UPI_ON = !!cfg.UPI_ID;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const q = (sql, ...p) => db.prepare(sql).get(...p);
const qa = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const isUnique = e => e && /UNIQUE constraint/.test(e.message || '');

// ---------------------------------------------------------------- static files (loaded into memory once)
const crypto = require('node:crypto');
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
const STATIC = new Map();
for (const f of fs.readdirSync(PUBLIC)) {
  const ext = path.extname(f).toLowerCase();
  if (!MIME[ext] || !fs.statSync(path.join(PUBLIC, f)).isFile()) continue;
  const raw = fs.readFileSync(path.join(PUBLIC, f));
  STATIC.set('/' + f, { type: MIME[ext], raw, gz: /html|javascript|css|svg|text/.test(MIME[ext]) ? zlib.gzipSync(raw, { level: 9 }) : null, cache: f === 'index.html' ? 'no-cache' : 'public, max-age=300' });
}

// ---------------------------------------------------------------- security headers
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: https://*.razorpay.com",
  "connect-src 'self' https://*.razorpay.com",
  'frame-src https://api.razorpay.com https://checkout.razorpay.com',
  "form-action 'self'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
  ...(cfg.HTTPS ? ['upgrade-insecure-requests'] : []),
].join('; ');
function baseHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (cfg.HTTPS) res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
}

// ---------------------------------------------------------------- helpers
function clientIp(req) {
  if (cfg.TRUST_PROXY) {
    const parts = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1]; // the address our own proxy saw
  }
  return req.socket.remoteAddress || '?';
}
function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function cookieStr(value, maxAgeSec) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${cfg.HTTPS ? '; Secure' : ''}${maxAgeSec != null ? `; Max-Age=${Math.floor(maxAgeSec)}` : ''}`;
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0, over = false; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) over = true; else chunks.push(c); });
    req.on('end', () => over ? reject(new HttpError(413, 'Request too large.')) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function send(ctx, status, obj) {
  const body = JSON.stringify(obj);
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) };
  if (ctx.cookies.length) h['Set-Cookie'] = ctx.cookies;
  ctx.res.writeHead(status, h);
  ctx.res.end(body);
}
function audit(ctx, action, detail) {
  try { run('INSERT INTO audit_log(ts,user_id,action,detail,ip) VALUES(?,?,?,?,?)', Date.now(), ctx.user ? ctx.user.id : null, action, detail ? String(detail).slice(0, 300) : null, ctx.ip); } catch { /* never block a request on logging */ }
}
const publicUser = u => ({ name: u.name, email: u.email, phone: u.phone || '', role: u.role });

// ---------------------------------------------------------------- sessions
const HOUR = 3600e3, DAY = 24 * HOUR;
function newSession(ctx, { userId = null, guest = 0, remember = 0 } = {}) {
  const sid = sec.token(32), csrf = sec.token(24), now = Date.now();
  const abs = remember ? 30 * DAY : 12 * HOUR, idle = remember ? 14 * DAY : 2 * HOUR;
  const row = { id_hash: sec.sha256(sid), user_id: userId, guest, csrf, created_at: now, last_seen: now, expires_at: now + abs, idle_ms: idle, remember };
  run('INSERT INTO sessions(id_hash,user_id,guest,csrf,created_at,last_seen,expires_at,idle_ms,remember,ip,ua) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    row.id_hash, userId, guest, csrf, now, now, row.expires_at, idle, remember, ctx.ip, String(ctx.req.headers['user-agent'] || '').slice(0, 200));
  ctx.cookies.push(cookieStr(sid, remember ? abs / 1000 : null));
  ctx.session = row;
  ctx.user = userId ? q('SELECT * FROM users WHERE id=?', userId) : null;
  return row;
}
function loadSession(ctx) {
  const sid = parseCookies(ctx.req.headers.cookie)[COOKIE];
  if (!sid || sid.length > 100) return;
  const s = q('SELECT * FROM sessions WHERE id_hash=?', sec.sha256(sid));
  if (!s) return;
  const now = Date.now();
  if (s.expires_at < now || s.last_seen + s.idle_ms < now) { run('DELETE FROM sessions WHERE id_hash=?', s.id_hash); return; }
  if (now - s.last_seen > 60e3) run('UPDATE sessions SET last_seen=? WHERE id_hash=?', now, s.id_hash);
  ctx.session = s;
  ctx.user = s.user_id ? q('SELECT * FROM users WHERE id=?', s.user_id) : null;
}
// New session on every privilege change (login/signup) defeats session fixation.
function rotateSession(ctx, userId, remember) {
  const old = ctx.session;
  if (old) {
    if (old.guest) run('UPDATE bookings SET user_id=?, owner_sid=NULL WHERE owner_sid=?', userId, old.id_hash);
    run('DELETE FROM sessions WHERE id_hash=?', old.id_hash);
  }
  return newSession(ctx, { userId, remember: remember ? 1 : 0 });
}

// ---------------------------------------------------------------- routing
const routes = [];
function route(method, pattern, opts, fn) {
  const names = [];
  const re = new RegExp('^' + pattern.replace(/:([a-z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; }) + '$');
  routes.push({ method, re, names, opts, fn });
}
function originOk(req) {
  const origin = req.headers.origin;
  if (origin) {
    let host; try { host = new URL(origin).host; } catch { return false; }
    const base = new URL(cfg.BASE_URL).host;
    if (host !== base && host !== req.headers.host) return false;
  }
  const sfs = req.headers['sec-fetch-site'];
  if (sfs && !['same-origin', 'none'].includes(sfs)) return false;
  return true;
}

async function handleApi(req, res, url) {
  const ctx = { req, res, url, ip: clientIp(req), cookies: [], session: null, user: null, body: {}, params: {} };
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!limiter.hit('g:' + ctx.ip, 600, 5 * 60e3)) throw new HttpError(429, 'Too many requests. Please slow down.');
    let match = null, pathOk = false;
    for (const r of routes) {
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      pathOk = true;
      if (r.method !== req.method) continue;
      match = { r, m };
      break;
    }
    if (!match) throw new HttpError(pathOk ? 405 : 404, pathOk ? 'Method not allowed.' : 'Not found.');
    const { r, m } = match;
    r.names.forEach((n, i) => { try { ctx.params[n] = decodeURIComponent(m[i + 1]); } catch { throw new HttpError(400, 'Bad request.'); } });

    const mutating = req.method !== 'GET' && req.method !== 'HEAD';
    if (r.opts.raw) {
      ctx.raw = await readBody(req, 256 * 1024);
    } else {
      loadSession(ctx);
      if (mutating) {
        if (!originOk(req)) throw new HttpError(403, 'Cross-site request blocked.');
        const buf = await readBody(req, 32 * 1024);
        if (buf.length) {
          if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON.');
          try { ctx.body = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON.'); }
          if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) throw new HttpError(400, 'Invalid JSON.');
        }
        if (!ctx.session) throw new HttpError(403, 'Your session has expired. Please reload the page.');
        if (!sec.safeEqual(req.headers['x-csrf-token'] || '', ctx.session.csrf)) throw new HttpError(403, 'Security check failed. Please reload the page.');
      }
      const a = r.opts.auth;
      if (a === 'user' && !ctx.user) throw new HttpError(401, 'Please log in.');
      if (a === 'actor' && !ctx.user && !(ctx.session && ctx.session.guest)) throw new HttpError(401, 'Please log in or continue as a guest.');
      if (a === 'admin' && !(ctx.user && ctx.user.role === 'admin')) throw new HttpError(ctx.user ? 403 : 401, ctx.user ? 'Not allowed.' : 'Please log in.');
    }
    await r.fn(ctx);
  } catch (e) {
    if (e instanceof HttpError) {
      const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      if (ctx.cookies.length) h['Set-Cookie'] = ctx.cookies;
      if (!res.headersSent) { res.writeHead(e.status, h); res.end(JSON.stringify({ error: e.message })); }
    } else {
      console.error('[error]', req.method, url.pathname, e);
      if (!res.headersSent) { res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"error":"Something went wrong. Please try again."}'); }
    }
  }
}

// ---------------------------------------------------------------- domain helpers
const rupees = n => Math.round(n);
function bookingRow(ref) { return q('SELECT * FROM bookings WHERE ref=?', ref); }
function latestPayment(bookingId) {
  return q("SELECT * FROM payments WHERE booking_id=? AND status!='rejected' ORDER BY (status='paid') DESC, id DESC LIMIT 1", bookingId);
}
function bookingView(b, withOwner) {
  const p = latestPayment(b.id);
  const v = {
    ref: b.ref, name: b.name, phone: b.phone, type: b.event_type, date: b.event_date, venue: b.venue, guests: b.guests,
    mo: b.mo, af: b.af, ni: b.ni, msg: b.msg || '', total: b.total, advance: b.advance, status: b.status, created: b.created_at,
    payment: p ? { id: p.id, method: p.method, status: p.status, amount: p.amount, utr: p.utr || null } : null,
  };
  if (withOwner) { const u = b.user_id ? q('SELECT name,email FROM users WHERE id=?', b.user_id) : null; v.account = u ? `${u.name} <${u.email}>` : 'guest'; }
  return v;
}
function ownBooking(ctx, ref) {
  if (!/^ABC-[A-Z2-9]{8}$/.test(ref)) throw new HttpError(404, 'Booking not found.');
  const b = bookingRow(ref);
  const ok = b && ((ctx.user && (ctx.user.role === 'admin' || b.user_id === ctx.user.id)) || (!ctx.user && ctx.session && ctx.session.guest && b.owner_sid === ctx.session.id_hash));
  if (!ok) throw new HttpError(404, 'Booking not found.');
  return b;
}
function assertPayable(b) {
  if (b.status === 'cancelled') throw new HttpError(409, 'This booking was cancelled.');
  if (q("SELECT 1 x FROM payments WHERE booking_id=? AND status='paid'", b.id)) throw new HttpError(409, 'The advance for this booking is already paid.');
}
function payLimit(ctx) { if (!limiter.hit('pay:' + ctx.ip, 40, HOUR)) throw new HttpError(429, 'Too many payment attempts. Try again later.'); }
function waText(b) {
  return ['Hello A Brothers Catering Service, I would like to enquire about serving staff.', 'Name: ' + b.name, 'Phone: ' + b.phone, 'Event: ' + b.event_type, 'Date: ' + b.event_date,
    'Venue / location: ' + b.venue, 'Approx. guests: ' + (b.guests || 'Not specified'), `Morning staff: ${b.mo}`, `Afternoon staff: ${b.af}`, `Night staff: ${b.ni}`,
    'Details: ' + (b.msg || 'Not specified'), `Estimated total: Rs ${b.total}`, `Advance to pay: Rs ${b.advance}`, 'Booking ref: ' + b.ref].join('\n');
}
function markPaid(paymentId, extra = {}) {
  return tx(() => {
    const p = q('SELECT * FROM payments WHERE id=?', paymentId);
    if (!p) return false;
    if (p.status === 'paid') return true; // idempotent (verify call + webhook can both arrive)
    run("UPDATE payments SET status='paid', rz_payment_id=COALESCE(?,rz_payment_id), updated_at=? WHERE id=?", extra.rzPaymentId || null, Date.now(), paymentId);
    run("UPDATE payments SET status='rejected', updated_at=? WHERE booking_id=? AND id!=? AND status!='paid'", Date.now(), p.booking_id, paymentId);
    return true;
  });
}

// ---------------------------------------------------------------- routes: session + auth
route('GET', '/api/session', { auth: 'none' }, ctx => {
  if (!ctx.session) {
    if (!limiter.hit('sess:' + ctx.ip, 60, HOUR)) throw new HttpError(429, 'Too many requests. Please try again later.');
    newSession(ctx);
  }
  send(ctx, 200, {
    csrf: ctx.session.csrf,
    user: ctx.user ? publicUser(ctx.user) : null,
    guest: !!ctx.session.guest,
    config: { razorpay: RAZORPAY_ON, upi: UPI_ON, wa: cfg.WA_NUMBER, rate: cfg.RATE_PER_STAFF, advPct: cfg.ADVANCE_PERCENT, events: EVENT_TYPES },
  });
});

// ---------- e-mail OTP (kept in memory: single instance; a restart just means asking for a new code)
const otps = new Map();
function otpOk(key, code) {
  const o = otps.get(key);
  if (!o || o.expires < Date.now() || o.tries >= 5) return false;
  o.tries++;
  if (!sec.safeEqual(sec.sha256(String(code || '')), o.hash)) return false;
  otps.delete(key);
  return true;
}
route('POST', '/api/auth/otp', { auth: 'none' }, async ctx => {
  const email = sec.normEmail(ctx.body.email), purpose = ctx.body.purpose === 'reset' ? 'reset' : 'signup';
  if (!sec.EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid e-mail address.');
  if (!limiter.hit('otp-ip:' + ctx.ip, 10, HOUR) || !limiter.hit('otp-em:' + email, 5, HOUR)) throw new HttpError(429, 'Too many codes requested. Try again later.');
  if (cfg.PROD && !cfg.SMTP_HOST) throw new HttpError(503, 'E-mail is not set up yet. Please contact us on WhatsApp.');
  if (purpose === 'signup' || q('SELECT 1 x FROM users WHERE email=?', email)) {
    const code = String(crypto.randomInt(100000, 1000000));
    otps.set(purpose + ':' + email, { hash: sec.sha256(code), expires: Date.now() + 10 * 60e3, tries: 0 });
    const mail = sendMail({ to: email, subject: `${cfg.BUSINESS_NAME}: your OTP`, text: `Your OTP is ${code}. It is valid for 10 minutes. Do not share it.` });
    // Reset requests are not awaited, so timing does not reveal whether an account exists.
    if (purpose === 'signup' && !(await mail) && cfg.PROD) throw new HttpError(503, 'Could not send the e-mail. Please try again.');
  }
  send(ctx, 200, { ok: true });
});
route('POST', '/api/auth/reset-otp', { auth: 'none' }, async ctx => {
  if (!limiter.hit('rs-ip:' + ctx.ip, 10, HOUR)) throw new HttpError(429, 'Too many attempts. Try again later.');
  const email = sec.normEmail(ctx.body.email), pwErr = sec.passwordProblem(ctx.body.password, email);
  if (pwErr) throw new HttpError(400, pwErr);
  const u = q('SELECT * FROM users WHERE email=?', email);
  if (!u || !otpOk('reset:' + email, ctx.body.otp)) throw new HttpError(400, 'Wrong or expired OTP.');
  const hash = await sec.hashPassword(ctx.body.password);
  tx(() => {
    run('UPDATE users SET pw_hash=? WHERE id=?', hash, u.id);
    run('DELETE FROM sessions WHERE user_id=?', u.id);
  });
  limiter.reset('lf-em:' + email);
  audit(ctx, 'password_reset', email);
  send(ctx, 200, { ok: true });
});

// ---------- automatic order alert to the owner (WhatsApp Cloud API template, plus e-mail backup)
route('POST', '/api/order', { auth: 'user' }, async ctx => {
  if (!limiter.hit('order:' + ctx.user.id, 10, HOUR)) throw new HttpError(429, 'Too many orders. Please message us on WhatsApp.');
  const clean = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 200) || '-';
  const b = ctx.body, staff = ['morning', 'afternoon', 'night'].map(k => Math.min(500, Math.max(0, parseInt(b[k], 10) || 0)));
  const count = staff[0] + staff[1] + staff[2];
  if (!count) throw new HttpError(400, 'Add staff for at least one shift.');
  const fields = [b.name, b.phone, b.date, b.fn, b.area, `Morning ${staff[0]}, Afternoon ${staff[1]}, Night ${staff[2]}`, count * 400, b.payment].map(clean);
  const labels = ['Name', 'Mobile', 'Date', 'Function', 'Place', 'Staff', 'Total Rs', 'Payment'];
  const env = process.env;
  let whatsapp = false, email = false;
  if (env.WA_TOKEN && env.WA_PHONE_ID) {
    try {
      const r = await fetch(`https://graph.facebook.com/${env.WA_API_VERSION || 'v25.0'}/${env.WA_PHONE_ID}/messages`, {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: env.OWNER_WHATSAPP || '917904427452', type: 'template',
          template: { name: env.WA_TEMPLATE || 'new_order', language: { code: env.WA_LANG || 'en' },
            components: [{ type: 'body', parameters: fields.map(text => ({ type: 'text', text })) }] } })
      });
      whatsapp = r.ok;
      if (!r.ok) console.error('WhatsApp send failed', r.status, await r.text());
    } catch (e) { console.error('WhatsApp send failed', e.message); }
  }
  const ownerEmail = env.OWNER_EMAIL || env.SMTP_USER;
  if (ownerEmail) {
    email = !!(await sendMail({ to: ownerEmail, subject: 'New order: A Brothers Catering', text: labels.map((l, i) => `${l}: ${fields[i]}`).join('\n') }));
  }
  audit(ctx, 'order_alert', `whatsapp=${whatsapp} email=${email}`);
  send(ctx, 200, { whatsapp, email });
});

route('POST', '/api/auth/signup', { auth: 'none' }, async ctx => {
  if (!limiter.hit('signup:' + ctx.ip, 6, HOUR)) throw new HttpError(429, 'Too many sign-ups from this network. Try again later.');
  const b = ctx.body, email = sec.normEmail(b.email), name = sec.clean(b.name, 80);
  if (name.length < 2) throw new HttpError(400, 'Enter your full name.');
  if (!sec.EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid e-mail address.');
  let phone = null;
  if (String(b.phone ?? '').trim()) { phone = sec.normPhone(b.phone); if (!phone) throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number.'); }
  const pwErr = sec.passwordProblem(b.password, email);
  if (pwErr) throw new HttpError(400, pwErr);
  if (q('SELECT 1 x FROM users WHERE email=?', email)) throw new HttpError(409, 'An account with this e-mail already exists. Please log in.');
  if (cfg.SIGNUP_OTP && !otpOk('signup:' + email, b.otp)) throw new HttpError(400, 'Wrong or expired OTP. Tap "Get OTP" and enter the code from your e-mail.');
  const hash = await sec.hashPassword(b.password);
  let id;
  try { id = run('INSERT INTO users(email,name,phone,pw_hash,created_at) VALUES(?,?,?,?,?)', email, name, phone, hash, Date.now()).lastInsertRowid; }
  catch (e) { if (isUnique(e)) throw new HttpError(409, 'An account with this e-mail already exists. Please log in.'); throw e; }
  rotateSession(ctx, Number(id), !!b.remember);
  audit(ctx, 'signup', email);
  send(ctx, 201, { csrf: ctx.session.csrf, user: publicUser(ctx.user) });
});

route('POST', '/api/auth/login', { auth: 'none' }, async ctx => {
  const b = ctx.body;
  let email = sec.normEmail(b.email);
  const phone = sec.normPhone(b.email);if (phone) { const m = db.prepare('SELECT email FROM users WHERE phone=? LIMIT 2').all(phone); if (m.length === 1) email = m[0].email; }
  const pw = typeof b.password === 'string' ? b.password : '';
  if (!sec.EMAIL_RE.test(email) || !pw || pw.length > 128) throw new HttpError(400, 'Enter your e-mail and password.');
  const ipKey = 'lf-ip:' + ctx.ip, emKey = 'lf-em:' + email;
  // Failures are counted per IP and per e-mail (including e-mails that do not exist, so lockout does not reveal accounts).
  if (!limiter.check(ipKey, 20, 15 * 60e3) || !limiter.check(emKey, 5, 15 * 60e3))
    throw new HttpError(429, 'Too many failed attempts. Wait 15 minutes, or use "Forgot password".');
  const u = q('SELECT * FROM users WHERE email=?', email);
  const ok = u ? await sec.verifyPassword(pw, u.pw_hash) : await sec.dummyVerify(pw);
  if (!ok) { limiter.add(ipKey); limiter.add(emKey); audit(ctx, 'login_failed', email); throw new HttpError(401, 'Incorrect e-mail or password.'); }
  limiter.reset(emKey);
  rotateSession(ctx, u.id, !!b.remember);
  audit(ctx, 'login', email);
  send(ctx, 200, { csrf: ctx.session.csrf, user: publicUser(ctx.user) });
});

route('POST', '/api/auth/logout', { auth: 'none' }, ctx => {
  if (ctx.session) run('DELETE FROM sessions WHERE id_hash=?', ctx.session.id_hash);
  audit(ctx, 'logout', null);
  ctx.cookies.push(cookieStr('', 0));
  send(ctx, 200, { ok: true });
});

route('POST', '/api/auth/forgot', { auth: 'none' }, ctx => {
  const email = sec.normEmail(ctx.body.email);
  if (!limiter.hit('fp-ip:' + ctx.ip, 8, HOUR)) throw new HttpError(429, 'Too many requests. Try again later.');
  const generic = { ok: true, message: 'If an account exists for that e-mail, a reset link has been sent. It is valid for 30 minutes.' };
  if (sec.EMAIL_RE.test(email) && limiter.hit('fp-em:' + email, 3, HOUR)) {
    const u = q('SELECT * FROM users WHERE email=?', email);
    if (u) {
      const tok = sec.token(32);
      run('DELETE FROM reset_tokens WHERE user_id=?', u.id);
      run('INSERT INTO reset_tokens(token_hash,user_id,expires_at) VALUES(?,?,?)', sec.sha256(tok), u.id, Date.now() + 30 * 60e3);
      audit(ctx, 'reset_requested', email);
      // Not awaited: response time must not reveal whether the e-mail exists. Token is in the URL fragment, so it never reaches server logs or Referer headers.
      sendMail({ to: email, subject: `${cfg.BUSINESS_NAME}: reset your password`, text: `Hello ${u.name},\n\nUse this link to choose a new password (valid for 30 minutes):\n${cfg.BASE_URL}/#reset=${tok}\n\nIf you did not ask for this, ignore this e-mail; your password has not changed.\n` });
    }
  }
  send(ctx, 200, generic);
});

route('POST', '/api/auth/reset', { auth: 'none' }, async ctx => {
  if (!limiter.hit('rs-ip:' + ctx.ip, 10, HOUR)) throw new HttpError(429, 'Too many attempts. Try again later.');
  const tok = typeof ctx.body.token === 'string' ? ctx.body.token.slice(0, 100) : '';
  const row = q('SELECT * FROM reset_tokens WHERE token_hash=? AND used=0 AND expires_at>?', sec.sha256(tok), Date.now());
  if (!row) throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.');
  const u = q('SELECT * FROM users WHERE id=?', row.user_id);
  const pwErr = sec.passwordProblem(ctx.body.password, u.email);
  if (pwErr) throw new HttpError(400, pwErr);
  const hash = await sec.hashPassword(ctx.body.password);
  tx(() => {
    run('UPDATE users SET pw_hash=? WHERE id=?', hash, u.id);
    run('UPDATE reset_tokens SET used=1 WHERE token_hash=?', row.token_hash);
    run('DELETE FROM sessions WHERE user_id=?', u.id); // sign out everywhere
  });
  limiter.reset('lf-em:' + u.email); // proving mailbox ownership lifts a failed-login lockout
  audit(ctx, 'password_reset', u.email);
  send(ctx, 200, { ok: true });
});

route('POST', '/api/auth/change-password', { auth: 'user' }, async ctx => {
  const { current, password } = ctx.body;
  if (!limiter.hit('cp:' + ctx.user.id, 10, HOUR)) throw new HttpError(429, 'Too many attempts. Try again later.');
  if (typeof current !== 'string' || !(await sec.verifyPassword(current, ctx.user.pw_hash))) throw new HttpError(403, 'Your current password is incorrect.');
  const pwErr = sec.passwordProblem(password, ctx.user.email);
  if (pwErr) throw new HttpError(400, pwErr);
  const hash = await sec.hashPassword(password);
  run('UPDATE users SET pw_hash=? WHERE id=?', hash, ctx.user.id);
  run('DELETE FROM sessions WHERE user_id=? AND id_hash!=?', ctx.user.id, ctx.session.id_hash);
  audit(ctx, 'password_changed', null);
  send(ctx, 200, { ok: true });
});

// "Scan & Pay / WhatsApp / Cash" buttons on the login page: continue without an account.
route('POST', '/api/guest', { auth: 'none' }, ctx => {
  if (ctx.user) return send(ctx, 200, { ok: true });
  run('UPDATE sessions SET guest=1 WHERE id_hash=?', ctx.session.id_hash);
  send(ctx, 200, { ok: true });
});

// ---------------------------------------------------------------- routes: bookings
function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return false;
  const todayIST = new Date(Date.now() + 5.5 * HOUR).toISOString().slice(0, 10);
  return s >= todayIST && s <= new Date(Date.now() + 5.5 * HOUR + 730 * DAY).toISOString().slice(0, 10);
}
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };

route('POST', '/api/bookings', { auth: 'actor' }, ctx => {
  if (!limiter.hit('book:' + ctx.ip, 20, HOUR)) throw new HttpError(429, 'Too many booking requests. Try again later.');
  const b = ctx.body;
  const name = sec.clean(b.name, 80), phone = sec.normPhone(b.phone), type = String(b.type || ''), date = String(b.date || ''), venue = sec.clean(b.venue, 200), msg = sec.clean(b.msg, 500);
  if (name.length < 2) throw new HttpError(400, 'Enter your name.');
  if (!phone) throw new HttpError(400, 'Enter a valid 10-digit mobile number.');
  if (!EVENT_TYPES.includes(type)) throw new HttpError(400, 'Choose the event type.');
  if (!validDate(date)) throw new HttpError(400, 'Choose a valid event date (today or later).');
  if (venue.length < 3) throw new HttpError(400, 'Enter the event venue and area.');
  const mo = intIn(b.mo ?? 0, 0, 500), af = intIn(b.af ?? 0, 0, 500), ni = intIn(b.ni ?? 0, 0, 500);
  if (mo === null || af === null || ni === null) throw new HttpError(400, 'Staff numbers must be whole numbers (0 to 500).');
  const shifts = mo + af + ni;
  if (shifts < 1) throw new HttpError(400, 'Enter at least one serving staff member.');
  let guests = null;
  if (b.guests !== '' && b.guests != null) { guests = intIn(b.guests, 1, 100000); if (guests === null) throw new HttpError(400, 'Guests must be a whole number.'); }
  // Prices are always calculated here. The browser's numbers are never trusted.
  const total = shifts * cfg.RATE_PER_STAFF, advance = Math.max(1, rupees(total * cfg.ADVANCE_PERCENT / 100));
  const ref = sec.bookingRef();
  run('INSERT INTO bookings(ref,user_id,owner_sid,name,phone,event_type,event_date,venue,guests,mo,af,ni,msg,total,advance,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ref, ctx.user ? ctx.user.id : null, ctx.user ? null : ctx.session.id_hash, name, phone, type, date, venue, guests, mo, af, ni, msg, total, advance, Date.now());
  audit(ctx, 'booking_created', ref);
  send(ctx, 201, { booking: bookingView(bookingRow(ref)) });
});

route('GET', '/api/bookings', { auth: 'actor' }, ctx => {
  const rows = ctx.user
    ? qa('SELECT * FROM bookings WHERE user_id=? ORDER BY id DESC LIMIT 100', ctx.user.id)
    : qa('SELECT * FROM bookings WHERE owner_sid=? ORDER BY id DESC LIMIT 100', ctx.session.id_hash);
  send(ctx, 200, { bookings: rows.map(r => bookingView(r)) });
});
route('GET', '/api/bookings/:ref', { auth: 'actor' }, ctx => send(ctx, 200, { booking: bookingView(ownBooking(ctx, ctx.params.ref)) }));

// ---------------------------------------------------------------- routes: payments
// --- Razorpay: cards / UPI / netbanking / wallets. Amount is fixed by the server-created order; the
// --- browser callback is verified with an HMAC, and the webhook is a second, independent confirmation.
async function razorpayCreateOrder(amountRupees, ref) {
  const r = await fetch(cfg.RAZORPAY_API_BASE + '/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${cfg.RAZORPAY_KEY_ID}:${cfg.RAZORPAY_KEY_SECRET}`).toString('base64') },
    body: JSON.stringify({ amount: amountRupees * 100, currency: 'INR', receipt: ref, notes: { booking: ref } }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) { console.error('[razorpay] order failed', r.status, JSON.stringify(j).slice(0, 300)); throw new HttpError(502, 'Online payment is temporarily unavailable. Please try UPI or cash.'); }
  if (j.amount !== amountRupees * 100 || j.currency !== 'INR') throw new HttpError(502, 'Payment provider returned an unexpected amount.');
  return j;
}
route('POST', '/api/bookings/:ref/pay/razorpay', { auth: 'actor' }, async ctx => {
  if (!RAZORPAY_ON) throw new HttpError(503, 'Online payment is not enabled on this site yet.');
  payLimit(ctx);
  const b = ownBooking(ctx, ctx.params.ref);
  assertPayable(b);
  let p = q("SELECT * FROM payments WHERE booking_id=? AND method='razorpay' AND status='created' AND amount=? ORDER BY id DESC LIMIT 1", b.id, b.advance);
  if (!p) {
    const order = await razorpayCreateOrder(b.advance, b.ref);
    const now = Date.now();
    const id = run("INSERT INTO payments(booking_id,method,amount,status,rz_order_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", b.id, 'razorpay', b.advance, 'created', order.id, now, now).lastInsertRowid;
    p = q('SELECT * FROM payments WHERE id=?', id);
  }
  send(ctx, 200, { key: cfg.RAZORPAY_KEY_ID, order_id: p.rz_order_id, amount: p.amount * 100, currency: 'INR', name: cfg.BUSINESS_NAME, description: `Advance for booking ${b.ref}`, prefill: { name: b.name, contact: '+91' + b.phone, email: ctx.user ? ctx.user.email : undefined } });
});
route('POST', '/api/bookings/:ref/pay/razorpay/verify', { auth: 'actor' }, ctx => {
  if (!RAZORPAY_ON) throw new HttpError(503, 'Online payment is not enabled.');
  payLimit(ctx);
  const b = ownBooking(ctx, ctx.params.ref);
  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = ctx.body;
  if ([oid, pid, sig].some(v => typeof v !== 'string' || v.length > 100)) throw new HttpError(400, 'Invalid payment response.');
  const p = q("SELECT * FROM payments WHERE booking_id=? AND method='razorpay' AND rz_order_id=?", b.id, oid);
  if (!p) throw new HttpError(400, 'This payment does not belong to this booking.');
  if (!sec.safeEqual(sec.hmacHex(cfg.RAZORPAY_KEY_SECRET, `${oid}|${pid}`), sig)) { audit(ctx, 'razorpay_bad_signature', b.ref); throw new HttpError(400, 'Payment could not be verified. If money was deducted, it will be refunded or confirmed by our team. Contact us on WhatsApp with your reference ' + b.ref + '.'); }
  markPaid(p.id, { rzPaymentId: pid });
  audit(ctx, 'payment_paid', `${b.ref} razorpay ${pid}`);
  send(ctx, 200, { booking: bookingView(bookingRow(b.ref)) });
});
route('POST', '/api/webhooks/razorpay', { raw: true }, ctx => {
  if (!cfg.RAZORPAY_WEBHOOK_SECRET) throw new HttpError(503, 'Webhook not configured.');
  const sig = String(ctx.req.headers['x-razorpay-signature'] || '');
  if (!sec.safeEqual(sec.hmacHex(cfg.RAZORPAY_WEBHOOK_SECRET, ctx.raw), sig)) throw new HttpError(400, 'Bad signature.');
  let ev; try { ev = JSON.parse(ctx.raw.toString('utf8')); } catch { throw new HttpError(400, 'Bad JSON.'); }
  const pay = ev && ev.payload && ev.payload.payment && ev.payload.payment.entity;
  if (ev && (ev.event === 'payment.captured' || ev.event === 'order.paid') && pay && pay.order_id) {
    const p = q("SELECT * FROM payments WHERE rz_order_id=? AND method='razorpay'", pay.order_id);
    if (p && pay.amount === p.amount * 100 && pay.currency === 'INR') { markPaid(p.id, { rzPaymentId: pay.id }); audit(ctx, 'webhook_paid', `${pay.order_id} ${pay.id}`); }
    else audit(ctx, 'webhook_ignored', `${pay.order_id} amount=${pay.amount}`);
  }
  send(ctx, 200, { ok: true });
});

// --- Direct UPI QR. Money goes straight to the owner's UPI ID; the owner confirms it from the bank app/statement.
route('POST', '/api/bookings/:ref/pay/upi', { auth: 'actor' }, ctx => {
  if (!UPI_ON) throw new HttpError(503, 'UPI QR payment is not set up yet.');
  payLimit(ctx);
  const b = ownBooking(ctx, ctx.params.ref);
  assertPayable(b);
  let p = q("SELECT * FROM payments WHERE booking_id=? AND method='upi' AND status IN ('created','awaiting_verification') ORDER BY id DESC LIMIT 1", b.id);
  if (!p) {
    const now = Date.now();
    const id = run("INSERT INTO payments(booking_id,method,amount,status,created_at,updated_at) VALUES(?,?,?,?,?,?)", b.id, 'upi', b.advance, 'created', now, now).lastInsertRowid;
    p = q('SELECT * FROM payments WHERE id=?', id);
  }
  const enc = encodeURIComponent;
  const uri = `upi://pay?pa=${enc(cfg.UPI_ID)}&pn=${enc(cfg.UPI_NAME)}&am=${p.amount.toFixed(2)}&cu=INR&tn=${enc('Advance ' + b.ref)}&tr=${enc(b.ref)}`;
  send(ctx, 200, { uri, upi_id: cfg.UPI_ID, payee: cfg.UPI_NAME, amount: p.amount, status: p.status });
});
route('POST', '/api/bookings/:ref/pay/upi/utr', { auth: 'actor' }, ctx => {
  payLimit(ctx);
  const b = ownBooking(ctx, ctx.params.ref);
  assertPayable(b);
  const utr = String(ctx.body.utr || '').replace(/\s/g, '');
  if (!/^\d{12}$/.test(utr)) throw new HttpError(400, 'Enter the 12-digit UPI reference number (UTR) shown in your payment app.');
  const p = q("SELECT * FROM payments WHERE booking_id=? AND method='upi' AND status IN ('created','awaiting_verification') ORDER BY id DESC LIMIT 1", b.id);
  if (!p) throw new HttpError(400, 'Open the UPI QR first, then submit the reference number after paying.');
  try { run("UPDATE payments SET utr=?, status='awaiting_verification', updated_at=? WHERE id=?", utr, Date.now(), p.id); }
  catch (e) { if (isUnique(e)) throw new HttpError(409, 'That reference number has already been submitted.'); throw e; }
  audit(ctx, 'upi_utr_submitted', `${b.ref} ${utr}`);
  send(ctx, 200, { booking: bookingView(bookingRow(b.ref)) });
});

// --- Cash and WhatsApp: recorded so the owner sees them in the admin list.
function simplePay(method, status) {
  return ctx => {
    payLimit(ctx);
    const b = ownBooking(ctx, ctx.params.ref);
    assertPayable(b);
    const now = Date.now();
    const cur = q("SELECT * FROM payments WHERE booking_id=? AND method=? AND status=?", b.id, method, status);
    if (!cur) {
      run("UPDATE payments SET status='rejected', updated_at=? WHERE booking_id=? AND status IN ('created','awaiting_verification','cash_due','whatsapp_pending')", now, b.id);
      run('INSERT INTO payments(booking_id,method,amount,status,created_at,updated_at) VALUES(?,?,?,?,?,?)', b.id, method, b.advance, status, now, now);
    }
    audit(ctx, 'pay_' + method, b.ref);
    const out = { booking: bookingView(bookingRow(b.ref)) };
    if (method === 'whatsapp') out.wa_url = `https://wa.me/${cfg.WA_NUMBER}?text=${encodeURIComponent(waText(b))}`;
    send(ctx, 200, out);
  };
}
route('POST', '/api/bookings/:ref/pay/cash', { auth: 'actor' }, simplePay('cash', 'cash_due'));
route('POST', '/api/bookings/:ref/pay/whatsapp', { auth: 'actor' }, simplePay('whatsapp', 'whatsapp_pending'));

// ---------------------------------------------------------------- routes: admin
route('GET', '/api/admin/bookings', { auth: 'admin' }, ctx => {
  const rows = qa('SELECT * FROM bookings ORDER BY id DESC LIMIT 300');
  send(ctx, 200, { bookings: rows.map(r => bookingView(r, true)) });
});
route('POST', '/api/admin/bookings/:ref/status', { auth: 'admin' }, ctx => {
  const st = ctx.body.status;
  if (!['requested', 'confirmed', 'cancelled'].includes(st)) throw new HttpError(400, 'Invalid status.');
  if (!/^ABC-[A-Z2-9]{8}$/.test(ctx.params.ref) || !bookingRow(ctx.params.ref)) throw new HttpError(404, 'Booking not found.');
  run('UPDATE bookings SET status=? WHERE ref=?', st, ctx.params.ref);
  audit(ctx, 'admin_booking_status', `${ctx.params.ref} -> ${st}`);
  send(ctx, 200, { booking: bookingView(bookingRow(ctx.params.ref), true) });
});
route('POST', '/api/admin/payments/:id/mark', { auth: 'admin' }, ctx => {
  const st = ctx.body.status, id = intIn(ctx.params.id, 1, 2 ** 31);
  if (!['paid', 'rejected'].includes(st) || !id) throw new HttpError(400, 'Invalid request.');
  const p = q('SELECT * FROM payments WHERE id=?', id);
  if (!p) throw new HttpError(404, 'Payment not found.');
  if (st === 'paid') markPaid(id); else run("UPDATE payments SET status='rejected', updated_at=? WHERE id=? AND status!='paid'", Date.now(), id);
  audit(ctx, 'admin_payment_' + st, `payment ${id}`);
  const b = q('SELECT * FROM bookings WHERE id=?', p.booking_id);
  send(ctx, 200, { booking: bookingView(b, true) });
});

// ---------------------------------------------------------------- HTTP server
function serveStatic(req, res, url) {
  baseHeaders(res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  const key = url.pathname === '/' ? '/index.html' : url.pathname;
  const f = STATIC.get(key);
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
  const useGz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = useGz ? f.gz : f.raw;
  const h = { 'Content-Type': f.type, 'Content-Length': body.length, 'Cache-Control': f.cache, Vary: 'Accept-Encoding' };
  if (useGz) h['Content-Encoding'] = 'gzip';
  res.writeHead(200, h);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  baseHeaders(res);
  if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (url.pathname.startsWith('/api/')) return void handleApi(req, res, url);
  serveStatic(req, res, url);
});
server.headersTimeout = 15e3; server.requestTimeout = 30e3; server.keepAliveTimeout = 5e3;

setInterval(() => {
  const now = Date.now();
  try {
    run('DELETE FROM sessions WHERE expires_at<? OR last_seen+idle_ms<?', now, now);
    run('DELETE FROM reset_tokens WHERE expires_at<? OR used=1', now - DAY);
    run('DELETE FROM audit_log WHERE ts<?', now - 180 * DAY);
  } catch (e) { console.error('[cleanup]', e.message); }
}, 10 * 60e3).unref();

process.on('unhandledRejection', e => console.error('[unhandledRejection]', e));
if (require.main === module) {
  server.listen(cfg.PORT, cfg.HOST, () => {
    console.log(`A Brothers Catering Service running at ${cfg.BASE_URL} (listening on ${cfg.HOST}:${cfg.PORT})`);
    console.log(`Online payments (Razorpay): ${RAZORPAY_ON ? 'ON' : 'OFF'} | UPI QR: ${UPI_ON ? 'ON' : 'OFF'} | Webhook: ${cfg.RAZORPAY_WEBHOOK_SECRET ? 'ON' : 'OFF'} | E-mail: ${cfg.SMTP_HOST ? 'ON' : 'OFF (reset links print to this log)'}`);
  });
}
module.exports = { server };
