 'use strict';
// Minimal SMTP sender (TLS only: implicit TLS on port 465, or STARTTLS on 587). No dependencies.
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const cfg = require('./config');

const noCRLF = s => String(s).replace(/[\r\n]+/g, ' ').trim();

function lineReader(socket) {
  let buf = '';
  const waiters = [];
  const lines = [];
  const pump = () => { while (waiters.length && lines.length) waiters.shift().resolve(lines.shift()); };
  const onData = d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\r\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 2); } pump(); };
  const onEnd = () => { while (waiters.length) waiters.shift().reject(new Error('SMTP connection closed')); };
  socket.on('data', onData); socket.on('error', e => { while (waiters.length) waiters.shift().reject(e); }); socket.on('close', onEnd);
  const next = () => new Promise((resolve, reject) => { waiters.push({ resolve, reject }); pump(); });
  // read a full (possibly multi-line) reply
  async function reply() {
    const out = [];
    for (;;) { const l = await next(); out.push(l); if (/^\d{3} /.test(l) || l.length < 4) break; }
    return { code: parseInt(out[out.length - 1].slice(0, 3), 10), lines: out };
  }
  return { reply, detach: () => { socket.off('data', onData); } };
}

async function smtpSend({ to, subject, text }) {
  const ca = cfg.SMTP_CA_FILE ? fs.readFileSync(cfg.SMTP_CA_FILE) : undefined;
  const opts = { host: cfg.SMTP_HOST, port: cfg.SMTP_PORT, servername: cfg.SMTP_HOST, ca, minVersion: 'TLSv1.2', timeout: 15000 };
  let socket = cfg.SMTP_SECURE ? tls.connect(opts) : net.connect({ host: opts.host, port: opts.port, timeout: 15000 });
  socket.setTimeout(20000, () => socket.destroy(new Error('SMTP timeout')));
  let rd = lineReader(socket);
  const expect = async (codes, what) => { const r = await rd.reply(); if (!codes.includes(r.code)) throw new Error(`SMTP ${what} failed: ${r.lines.join(' | ')}`); return r; };
  const cmd = async (line, codes, what) => { socket.write(line + '\r\n'); return expect(codes, what); };
  try {
    await expect([220], 'greeting');
    let ehlo = await cmd('EHLO abrothers.local', [250], 'EHLO');
    if (!cfg.SMTP_SECURE) {
      if (!ehlo.lines.some(l => /STARTTLS/i.test(l))) throw new Error('SMTP server does not offer STARTTLS; refusing to send credentials in clear text');
      await cmd('STARTTLS', [220], 'STARTTLS');
      rd.detach();
      socket = tls.connect({ socket, servername: cfg.SMTP_HOST, ca, minVersion: 'TLSv1.2' });
      await new Promise((res, rej) => { socket.once('secureConnect', res); socket.once('error', rej); });
      rd = lineReader(socket);
      ehlo = await cmd('EHLO abrothers.local', [250], 'EHLO');
    }
    if (cfg.SMTP_USER) {
      const plain = Buffer.from(`\0${cfg.SMTP_USER}\0${cfg.SMTP_PASS}`).toString('base64');
      await cmd('AUTH PLAIN ' + plain, [235], 'AUTH');
    }
    await cmd(`MAIL FROM:<${noCRLF(cfg.SMTP_FROM)}>`, [250], 'MAIL FROM');
    await cmd(`RCPT TO:<${noCRLF(to)}>`, [250, 251], 'RCPT TO');
    await cmd('DATA', [354], 'DATA');
    const body = String(text).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const msg = [
      `From: ${cfg.BUSINESS_NAME} <${noCRLF(cfg.SMTP_FROM)}>`, `To: <${noCRLF(to)}>`,
      `Subject: ${noCRLF(subject)}`, `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', body, '.',
    ].join('\r\n');
    await cmd(msg, [250], 'message');
    socket.write('QUIT\r\n');
  } finally { socket.end(); }
}
// Never throws: callers fire-and-forget so response timing does not reveal whether an e-mail exists.
async function sendMail(mail) {
  const apiKey = process.env.BREVO_API_KEY;

  if (!apiKey) {
    console.error('[mail] BREVO_API_KEY is missing');
    return false;
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: {
          name: 'A Brothers Catering Service',
          email: cfg.SMTP_FROM
        },
        to: [{ email: mail.to }],
        subject: mail.subject,
        textContent: mail.text
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('[mail] Brevo error:', response.status, error);
      return false;
    }

    console.log('[mail] Email sent through Brevo');
    return true;
  } catch (e) {
    console.error('[mail] Brevo request failed:', e.message);
    return false;
  }
}

module.exports = { sendMail };

