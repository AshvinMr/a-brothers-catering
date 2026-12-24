'use strict';
// End-to-end security and payment tests. Starts the real server plus a fake Razorpay API.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = 3900 + Math.floor(Math.random() * 90), MOCK = PORT + 100;
const BASE = `http://localhost:${PORT}`;
const KEY = 'rzp_test_KEYID', SECRET = 'test_secret_value', WHSEC = 'webhook_secret_value';
const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'abc-')), 'test.db');
const ROOT = path.join(__dirname, '..');
let server, mock, log = '';

const sign = (s, d) => crypto.createHmac('sha256', s).update(d).digest('hex');
const todayPlus = n => new Date(Date.now() + 5.5 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

class Client {
  constructor() { this.cookie = ''; this.csrf = ''; this.ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; }
  async req(method, url, body, extra = {}) {
    const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...(this.csrf && !extra.noCsrf ? { 'X-CSRF-Token': this.csrf } : {}), 'X-Forwarded-For': this.ip, ...(extra.headers || {}) };
    const r = await fetch(BASE + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = r.headers.getSetCookie();
    for (const c of sc) { const kv = c.split(';')[0]; if (kv.endsWith('=')) this.cookie = ''; else this.cookie = kv; }
    let j = null; try { j = await r.json(); } catch { /* not json */ }
    if (j && j.csrf && r.ok) this.csrf = j.csrf; // the page does the same after login/signup
    return { status: r.status, json: j, headers: r.headers, setCookie: sc };
  }
  async start() { const r = await this.req('GET', '/api/session'); this.csrf = r.json.csrf; return r; }
}
const newClient = async () => { const c = new Client(); await c.start(); return c; };
const booking = (o = {}) => ({ name: 'Test Customer', phone: '9876543210', type: 'Wedding', date: todayPlus(30), venue: 'Vallioor Hall', guests: 200, mo: 2, af: 0, ni: 0, msg: 'hi', ...o });

before(async () => {
  mock = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const j = JSON.parse(b || '{}');
      assert.ok(String(req.headers.authorization).startsWith('Basic '));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'order_' + crypto.randomBytes(6).toString('hex'), amount: j.amount, currency: j.currency, receipt: j.receipt }));
    });
  }).listen(MOCK);
  spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'create-admin.js', 'owner@example.com', 'Owner'], { cwd: ROOT, env: { ...process.env, DB_PATH: DB, ADMIN_PASSWORD: 'Admin-Strong-Pass-99' } });
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), BASE_URL: BASE, SIGNUP_OTP: '0', DB_PATH: DB, UPI_ID: 'ashla1401@okaxis', UPI_NAME: 'A Brothers Catering Service', RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WHSEC, RAZORPAY_API_BASE: `http://localhost:${MOCK}`, SMTP_HOST: '', TRUST_PROXY: '1' },
  });
  server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
  for (let i = 0; i < 50; i++) { try { const r = await fetch(BASE + '/healthz'); if (r.ok) return; } catch { /* wait */ } await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start: ' + log);
});
after(() => { server && server.kill(); mock && mock.close(); });

test('security headers and static file safety', async () => {
  const r = await fetch(BASE + '/');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self' https:\/\/checkout\.razorpay\.com/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  for (const p of ['/.env', '/server.js', '/../server.js', '/%2e%2e/server.js', '/data/app.db', '/lib/security.js']) assert.equal((await fetch(BASE + p)).status, 404, p);
});

test('CSRF, origin and content-type protection', async () => {
  const c = await newClient();
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'a@b.co', password: 'x' }, { noCsrf: true })).status, 403);
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'a@b.co', password: 'x' }, { headers: { 'X-CSRF-Token': 'wrong' } })).status, 403);
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'a@b.co', password: 'x' }, { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'a@b.co', password: 'x' }, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  const raw = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain', Cookie: c.cookie, 'X-CSRF-Token': c.csrf }, body: '{}' });
  assert.equal(raw.status, 415);
  const noSession = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noSession.status, 403);
});

test('signup validation, hashed password, cookie flags, session rotation, logout', async () => {
  const c = await newClient();
  const before = c.cookie;
  assert.equal((await c.req('POST', '/api/auth/signup', { name: 'Ravi K', email: 'ravi@example.com', password: 'short1!' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/signup', { name: 'Ravi K', email: 'ravi@example.com', password: 'password123' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/signup', { name: 'Ravi K', email: 'not-an-email', password: 'Strong-Pass-123' })).status, 400);
  const ok = await c.req('POST', '/api/auth/signup', { name: 'Ravi K', email: 'Ravi@Example.com', phone: '98765 43210', password: 'Strong-Pass-123' });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.user.email, 'ravi@example.com');
  assert.notEqual(c.cookie, before, 'session id must change at signup');
  const sc = ok.setCookie[0];
  assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /Path=\//);
  const d = new DatabaseSync(DB); const u = d.prepare("SELECT pw_hash FROM users WHERE email='ravi@example.com'").get();
  assert.match(u.pw_hash, /^scrypt\$32768\$8\$1\$/); assert.ok(!u.pw_hash.includes('Strong-Pass-123'));
  const sid = c.cookie.split('=')[1];
  assert.equal(d.prepare('SELECT COUNT(*) n FROM sessions WHERE id_hash=?').get(sid).n, 0, 'raw session id must not be stored');
  d.close();
  assert.equal((await c.req('POST', '/api/auth/signup', { name: 'Dup', email: 'ravi@example.com', password: 'Strong-Pass-123' })).status, 409);
  const me = await c.req('GET', '/api/session'); assert.equal(me.json.user.name, 'Ravi K');
  const oldCookie = c.cookie;
  assert.equal((await c.req('POST', '/api/auth/logout', {})).status, 200);
  const stale = new Client(); stale.cookie = oldCookie;
  const after = await stale.req('GET', '/api/session'); assert.equal(after.json.user, null, 'logged-out session must be dead');
});

test('login: generic errors, same for unknown e-mail, lockout after repeated failures', async () => {
  const c = await newClient();
  const a = await c.req('POST', '/api/auth/login', { email: 'ravi@example.com', password: 'Wrong-Pass-123' });
  const b = await c.req('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'Wrong-Pass-123' });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.error, b.json.error);
  const good = await c.req('POST', '/api/auth/login', { email: 'ravi@example.com', password: 'Strong-Pass-123', remember: true });
  assert.equal(good.status, 200); assert.match(good.setCookie[0], /Max-Age=\d+/);
  const t = await newClient(); let last;
  for (let i = 0; i < 6; i++) last = await t.req('POST', '/api/auth/login', { email: 'victim@example.com', password: 'Wrong-Pass-' + i });
  assert.equal(last.status, 429, 'locked after 5 failures even for an unknown e-mail');
  const t2 = await newClient(); // correct password for a locked e-mail is refused too, until the window passes
  for (let i = 0; i < 5; i++) await t2.req('POST', '/api/auth/login', { email: 'ravi@example.com', password: 'bad-guess-' + i });
  assert.equal((await t2.req('POST', '/api/auth/login', { email: 'ravi@example.com', password: 'Strong-Pass-123' })).status, 429);
});

test('bookings: server-side pricing, validation and ownership', async () => {
  const a = await newClient();
  assert.equal((await a.req('POST', '/api/bookings', booking())).status, 401, 'anonymous cannot book');
  await a.req('POST', '/api/auth/signup', { name: 'Anita B', email: 'anita@example.com', password: 'Another-Pass-456' });
  const r = await a.req('POST', '/api/bookings', { ...booking({ mo: 3, af: 2, ni: 0 }), total: 1, advance: 1, price: 0 });
  assert.equal(r.status, 201);
  assert.equal(r.json.booking.total, 2000); assert.equal(r.json.booking.advance, 200);
  for (const bad of [{ mo: -1 }, { mo: 1.5 }, { mo: 0, af: 0, ni: 0 }, { type: 'Hacked' }, { date: '2001-01-01' }, { date: '2026-02-30' }, { phone: '12345' }, { name: 'A' }, { mo: 99999 }])
    assert.equal((await a.req('POST', '/api/bookings', booking(bad))).status, 400, JSON.stringify(bad));
  const ref = r.json.booking.ref;
  const other = await newClient();
  await other.req('POST', '/api/auth/signup', { name: 'Other P', email: 'other@example.com', password: 'Zebra-Quartz-456' });
  assert.equal((await other.req('GET', '/api/bookings/' + ref)).status, 404, 'other users cannot read it');
  assert.equal((await other.req('POST', `/api/bookings/${ref}/pay/cash`, {})).status, 404, 'or pay for it');
  const guest = await newClient(); await guest.req('POST', '/api/guest', {});
  assert.equal((await guest.req('GET', '/api/bookings/' + ref)).status, 404);
  const xss = await a.req('POST', '/api/bookings', booking({ venue: '<img src=x onerror=alert(1)>' }));
  assert.equal(xss.status, 201); // stored as text; the UI escapes it on output
  assert.equal((await a.req('GET', '/api/bookings')).json.bookings.length, 2);
});

test('guest flow and guest bookings move to the account on login', async () => {
  const g = await newClient();
  assert.equal((await g.req('POST', '/api/guest', {})).status, 200);
  const r = await g.req('POST', '/api/bookings', booking({ mo: 1 }));
  assert.equal(r.status, 201); assert.equal(r.json.booking.advance, 40);
  const ref = r.json.booking.ref;
  assert.equal((await g.req('GET', '/api/bookings/' + ref)).status, 200);
  await g.req('POST', '/api/auth/login', { email: 'anita@example.com', password: 'Another-Pass-456' });
  assert.equal((await g.req('GET', '/api/bookings/' + ref)).status, 200, 'now owned by the logged-in account');
});

test('Scan & Pay (UPI QR): real UPI link, UTR, duplicate rejection, owner verification', async () => {
  const c = await newClient(); await c.req('POST', '/api/guest', {});
  const b1 = (await c.req('POST', '/api/bookings', booking({ mo: 3 }))).json.booking; // total 1200, advance 120
  const u = await c.req('POST', `/api/bookings/${b1.ref}/pay/upi`, {});
  assert.equal(u.status, 200);
  const url = new URL(u.json.uri.replace('upi://pay', 'http://x/pay'));
  assert.equal(url.searchParams.get('pa'), 'ashla1401@okaxis'); assert.equal(url.searchParams.get('am'), '120.00');
  assert.equal(url.searchParams.get('cu'), 'INR'); assert.equal(url.searchParams.get('tr'), b1.ref);
  assert.equal((await c.req('POST', `/api/bookings/${b1.ref}/pay/upi/utr`, { utr: '123' })).status, 400);
  const s = await c.req('POST', `/api/bookings/${b1.ref}/pay/upi/utr`, { utr: '412345678901' });
  assert.equal(s.status, 200); assert.equal(s.json.booking.payment.status, 'awaiting_verification');
  const c2 = await newClient(); await c2.req('POST', '/api/guest', {});
  const b2 = (await c2.req('POST', '/api/bookings', booking())).json.booking;
  await c2.req('POST', `/api/bookings/${b2.ref}/pay/upi`, {});
  assert.equal((await c2.req('POST', `/api/bookings/${b2.ref}/pay/upi/utr`, { utr: '412345678901' })).status, 409, 'same UTR cannot pay two bookings');
  // customer cannot mark it paid; the owner can
  assert.equal((await c.req('POST', `/api/admin/payments/${s.json.booking.payment.id}/mark`, { status: 'paid' })).status, 401);
  const admin = await newClient();
  assert.equal((await admin.req('POST', '/api/auth/login', { email: 'owner@example.com', password: 'Admin-Strong-Pass-99' })).status, 200);
  const list = await admin.req('GET', '/api/admin/bookings');
  assert.ok(list.json.bookings.some(x => x.ref === b1.ref && x.payment.utr === '412345678901'));
  const m = await admin.req('POST', `/api/admin/payments/${s.json.booking.payment.id}/mark`, { status: 'paid' });
  assert.equal(m.json.booking.payment.status, 'paid');
  assert.equal((await c.req('POST', `/api/bookings/${b1.ref}/pay/cash`, {})).status, 409, 'cannot pay twice');
  assert.equal((await admin.req('POST', `/api/admin/bookings/${b1.ref}/status`, { status: 'confirmed' })).json.booking.status, 'confirmed');
});

test('Razorpay: server order, signature verification, webhook, idempotency', async () => {
  const c = await newClient(); await c.req('POST', '/api/guest', {});
  const b = (await c.req('POST', '/api/bookings', booking({ mo: 5 }))).json.booking; // advance 200
  const o = await c.req('POST', `/api/bookings/${b.ref}/pay/razorpay`, {});
  assert.equal(o.status, 200); assert.equal(o.json.amount, 20000); assert.equal(o.json.key, KEY); assert.ok(!JSON.stringify(o.json).includes(SECRET));
  const o2 = await c.req('POST', `/api/bookings/${b.ref}/pay/razorpay`, {});
  assert.equal(o2.json.order_id, o.json.order_id, 'order is reused, not duplicated');
  const pid = 'pay_TEST123';
  const bad = await c.req('POST', `/api/bookings/${b.ref}/pay/razorpay/verify`, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: 'f'.repeat(64) });
  assert.equal(bad.status, 400);
  assert.notEqual((await c.req('GET', '/api/bookings/' + b.ref)).json.booking.payment.status, 'paid');
  const wrongOrder = await c.req('POST', `/api/bookings/${b.ref}/pay/razorpay/verify`, { razorpay_order_id: 'order_other', razorpay_payment_id: pid, razorpay_signature: sign(SECRET, `order_other|${pid}`) });
  assert.equal(wrongOrder.status, 400);
  const good = await c.req('POST', `/api/bookings/${b.ref}/pay/razorpay/verify`, { razorpay_order_id: o.json.order_id, razorpay_payment_id: pid, razorpay_signature: sign(SECRET, `${o.json.order_id}|${pid}`) });
  assert.equal(good.status, 200); assert.equal(good.json.booking.payment.status, 'paid');

  // webhook (independent confirmation) for another booking, paid without the browser callback
  const b2 = (await c.req('POST', '/api/bookings', booking({ mo: 1 }))).json.booking; // advance 40
  const o3 = await c.req('POST', `/api/bookings/${b2.ref}/pay/razorpay`, {});
  const ev = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_WH1', order_id: o3.json.order_id, amount: 4000, currency: 'INR', status: 'captured' } } } });
  const post = (body, sig) => fetch(BASE + '/api/webhooks/razorpay', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig }, body });
  assert.equal((await post(ev, 'bad')).status, 400);
  assert.equal((await post(ev, sign('wrong', ev))).status, 400);
  assert.equal((await post(ev, sign(WHSEC, ev))).status, 200);
  assert.equal((await post(ev, sign(WHSEC, ev))).status, 200, 'replayed webhook is harmless');
  assert.equal((await c.req('GET', '/api/bookings/' + b2.ref)).json.booking.payment.status, 'paid');
  // wrong amount in a validly signed webhook must not mark paid
  const b3 = (await c.req('POST', '/api/bookings', booking({ mo: 2 }))).json.booking;
  const o4 = await c.req('POST', `/api/bookings/${b3.ref}/pay/razorpay`, {});
  const ev2 = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_WH2', order_id: o4.json.order_id, amount: 100, currency: 'INR' } } } });
  await post(ev2, sign(WHSEC, ev2));
  assert.equal((await c.req('GET', '/api/bookings/' + b3.ref)).json.booking.payment.status, 'created');
});

test('Cash and WhatsApp are recorded; Hand Cash is removed', async () => {
  const c = await newClient(); await c.req('POST', '/api/guest', {});
  const b = (await c.req('POST', '/api/bookings', booking({ mo: 2 }))).json.booking;
  const cash = await c.req('POST', `/api/bookings/${b.ref}/pay/cash`, {});
  assert.equal(cash.json.booking.payment.method, 'cash'); assert.equal(cash.json.booking.payment.status, 'cash_due');
  const hand = await c.req('POST', `/api/bookings/${b.ref}/pay/handcash`, {});
  assert.equal(hand.status, 404);
  const w = await c.req('POST', `/api/bookings/${b.ref}/pay/whatsapp`, {});
  assert.equal(w.json.booking.payment.status, 'whatsapp_pending');
  assert.match(w.json.wa_url, /^https:\/\/wa\.me\/917904427452\?text=/); assert.ok(decodeURIComponent(w.json.wa_url).includes(b.ref));
});

test('admin routes need an admin account', async () => {
  const anon = await newClient();
  assert.equal((await anon.req('GET', '/api/admin/bookings')).status, 401);
  const user = await newClient(); await user.req('POST', '/api/auth/login', { email: 'anita@example.com', password: 'Another-Pass-456' });
  assert.equal((await user.req('GET', '/api/admin/bookings')).status, 403);
  assert.equal((await user.req('POST', '/api/admin/bookings/ABC-AAAAAAAA/status', { status: 'confirmed' })).status, 403);
});

test('password reset: generic reply, single-use token, signs out other sessions', async () => {
  const c = await newClient();
  const gen = await c.req('POST', '/api/auth/forgot', { email: 'nobody-here@example.com' });
  const real = await c.req('POST', '/api/auth/forgot', { email: 'other@example.com' });
  assert.equal(gen.status, 200); assert.deepEqual(gen.json, real.json);
  await new Promise(r => setTimeout(r, 300));
  const m = /\/#reset=([A-Za-z0-9_-]+)/.exec(log); assert.ok(m, 'reset link was produced');
  const tok = m[1];
  const dev = await newClient(); await dev.req('POST', '/api/auth/login', { email: 'other@example.com', password: 'Zebra-Quartz-456' });
  assert.equal((await c.req('POST', '/api/auth/reset', { token: 'wrong' + tok, password: 'Brand-New-Pass-789' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/reset', { token: tok, password: 'weak' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/reset', { token: tok, password: 'Brand-New-Pass-789' })).status, 200);
  assert.equal((await c.req('POST', '/api/auth/reset', { token: tok, password: 'Another-New-Pass-1' })).status, 400, 'token is single-use');
  assert.equal((await dev.req('GET', '/api/session')).json.user, null, 'old sessions are signed out');
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'other@example.com', password: 'Brand-New-Pass-789' })).status, 200);
});

test('change password requires current password', async () => {
  const c = await newClient(); await c.req('POST', '/api/auth/login', { email: 'anita@example.com', password: 'Another-Pass-456' });
  assert.equal((await c.req('POST', '/api/auth/change-password', { current: 'nope-nope-nope', password: 'Fresh-Pass-12345' })).status, 403);
  assert.equal((await c.req('POST', '/api/auth/change-password', { current: 'Another-Pass-456', password: 'Fresh-Pass-12345' })).status, 200);
});

test('regression: blank phone signup and null JSON webhook payload', async () => {
  const c = await newClient();
  const s = await c.req('POST', '/api/auth/signup', { name: 'Blank Phone', email: 'blankphone@example.com', phone: '   ', password: 'Strong-Pass-123' });
  assert.equal(s.status, 201);
  const w = await fetch(BASE + '/api/webhooks/razorpay', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sign(WHSEC, 'null') }, body: 'null' });
  assert.equal(w.status, 200);
});

test('regression: frontend payment fallback, cancelled booking card, and signed-in routing', () => {
  const vm = require('node:vm');
  const els = new Map();
  const mkEl = () => ({ src: '', textContent: '', innerHTML: '', hidden: false, style: { setProperty() {} }, classList: { toggle() {}, remove() {}, add() {} }, setAttribute() {}, removeAttribute() {} });
  const doc = {
    body: mkEl(),
    documentElement: { scrollHeight: 100 },
    querySelector: s => (els.has(s) ? els.get(s) : els.set(s, mkEl()).get(s)),
    querySelectorAll: () => [],
  };
  const ctx = {
    LOGO: '', LBG: '', CREST: '', HERO: '', OWNER: '',
    QR: { toSvg: () => '<svg></svg>' },
    document: doc,
    location: { hash: '' },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: true }),
    addEventListener() {},
    scrollTo() {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ csrf: 't', user: null, guest: false, config: { razorpay: false, upi: true, wa: '917904427452', rate: 400, advPct: 10 } }) }),
    window: {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8'), ctx);

  // Payment falls back to UPI when Razorpay is disabled, without duplicate id="e"
  vm.runInContext("S.cfg={razorpay:false,upi:true,wa:'917904427452',rate:400,advPct:10};S.pay='online';S.booking={ref:'ABC-23456789',type:'Wedding',date:'2026-12-20',mo:2,af:0,ni:0,total:800,advance:80};", ctx);
  const payHtml = vm.runInContext('R.payment()', ctx);
  assert.equal(vm.runInContext('S.pay', ctx), 'upi');
  assert.ok(!payHtml.includes('Pay ₹80 securely'));
  assert.equal((payHtml.match(/id="e"/g) || []).length, 0);

  // Cancelled booking does not show Pay advance button
  const cancelledHtml = vm.runInContext("bookingCard({ref:'ABC-23456789',type:'Wedding',date:'2026-12-20',venue:'Hall',mo:1,af:0,ni:0,total:400,advance:40,status:'cancelled',payment:null}, false)", ctx);
  assert.ok(!cancelledHtml.includes('data-pay'));

  // Signed-in user visiting root / empty hash goes to home instead of login
  vm.runInContext("S.user={name:'Ravi',email:'r@example.com',role:'customer'};location.hash='';route();", ctx);
  assert.ok(!doc.querySelector('#app').innerHTML.includes('Welcome Back!'));
  assert.ok(doc.querySelector('#app').innerHTML.includes('Book our serving staff'));

  // Hand cash is removed and petrol distance notification is rendered on booking
  const loginHtml = vm.runInContext('R.login()', ctx);
  assert.ok(!loginHtml.includes('handcash') && !loginHtml.includes('Hand'));
  const bookingHtml = vm.runInContext('R.booking()', ctx);
  assert.ok(bookingHtml.includes('Petrol charge notice:') && bookingHtml.includes('function location'));
});
