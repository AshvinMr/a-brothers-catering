'use strict';
// Central configuration. Everything secret comes from environment variables (or a .env file).
const fs = require('fs');
const path = require('path');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
loadEnvFile(path.join(__dirname, '..', '.env'));

const env = process.env;
const PORT = parseInt(env.PORT || '3000', 10);
const PROD = env.NODE_ENV === 'production';
const BASE_URL = (env.BASE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const HTTPS = BASE_URL.startsWith('https://');

if (PROD && !HTTPS) {
  console.error('FATAL: NODE_ENV=production requires BASE_URL to start with https:// (login cookies must be Secure).');
  process.exit(1);
}

module.exports = {
  PORT, PROD, BASE_URL, HTTPS,
  SIGNUP_OTP: env.SIGNUP_OTP !== '0',
  HOST: env.HOST || (PROD ? '0.0.0.0' : '127.0.0.1'),
  // Set TRUST_PROXY=1 only when running behind ONE reverse proxy (Caddy, nginx, Render, Railway...).
  TRUST_PROXY: env.TRUST_PROXY === '1',
  DB_PATH: env.DB_PATH || path.join(__dirname, '..', 'data', 'app.db'),

  // Business settings
  WA_NUMBER: (env.WA_NUMBER || '917904427452').replace(/\D/g, ''),
  RATE_PER_STAFF: parseInt(env.RATE_PER_STAFF || '400', 10), // rupees per staff member per shift
  ADVANCE_PERCENT: parseInt(env.ADVANCE_PERCENT || '10', 10),
  BUSINESS_NAME: env.BUSINESS_NAME || 'A Brothers Catering Service',

  // Direct UPI (QR) payments: money goes straight to this UPI ID, owner verifies by UTR.
  UPI_ID: (env.UPI_ID || '').trim(),
  UPI_NAME: (env.UPI_NAME || 'A Brothers Catering Service').trim(),

  // Razorpay (cards, UPI, netbanking, wallets, with automatic server-side verification)
  RAZORPAY_KEY_ID: (env.RAZORPAY_KEY_ID || '').trim(),
  RAZORPAY_KEY_SECRET: (env.RAZORPAY_KEY_SECRET || '').trim(),
  RAZORPAY_WEBHOOK_SECRET: (env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
  RAZORPAY_API_BASE: (env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1').replace(/\/+$/, ''),

  // E-mail (password reset). Without SMTP_HOST the reset link is only printed in the server log.
  SMTP_HOST: env.SMTP_HOST || '',
  SMTP_PORT: parseInt(env.SMTP_PORT || '465', 10),
  // Implicit TLS (port 465) when true; otherwise STARTTLS is required (port 587). Default: true only for port 465.
  SMTP_SECURE: env.SMTP_SECURE ? env.SMTP_SECURE === '1' || env.SMTP_SECURE === 'true' : parseInt(env.SMTP_PORT || '465', 10) === 465,
  SMTP_USER: env.SMTP_USER || '',
  SMTP_PASS: env.SMTP_PASS || '',
  SMTP_FROM: env.SMTP_FROM || env.SMTP_USER || '',
  SMTP_CA_FILE: env.SMTP_CA_FILE || '',
};
