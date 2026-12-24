# A Brothers Catering Service: secure website

A real Node.js website (no demo code): accounts with hashed passwords, protected sessions, and real payments.
It needs **Node 22.13 or newer** and has **no npm packages to install**.

## Run it on your computer
```
npm start            # then open http://localhost:3000
npm test             # 12 automatic security and payment tests
```

## Make the owner (admin) account
The admin page (`#admin`) is where you confirm UPI, cash and WhatsApp payments and confirm bookings.
```
npm run admin -- you@example.com "Your Name"
```
It asks for a password (at least 12 characters, typed hidden). There is no default password.

## Payment methods
| Button | What really happens |
|---|---|
| **Card / UPI / NetBanking** (Razorpay) | Real online payment. The server creates the order, the amount cannot be changed by the customer, and the result is checked with Razorpay's signature plus a webhook. **Needs your Razorpay keys** (below). |
| **Scan & Pay (UPI QR)** | A real QR built for that booking and amount that pays **ashla1401@okaxis**. The customer then types the 12-digit UTR. You check it in your bank/GPay app and press "Mark paid" in the admin page. Works today, but is checked by you by hand. |
| **Cash Payment** | Recorded as "cash due". You press "Mark paid" after you receive the money. |
| **Continue with WhatsApp** | Records the booking and opens WhatsApp to 7904427452 with the full details and reference. |

### Turn on Razorpay
1. Create an account at razorpay.com and complete KYC (needed for live money).
2. Dashboard > Account & Settings > API keys: copy Key ID and Key Secret into `.env`.
3. Dashboard > Webhooks: add `https://YOUR-DOMAIN/api/webhooks/razorpay`, event **payment.captured** (and **order.paid**), set a secret, put it in `RAZORPAY_WEBHOOK_SECRET`.
4. Settings > Payment capture: keep **automatic capture** on.
Test first with Razorpay "Test mode" keys (`rzp_test_...`), then switch to live keys.

## Put it online
GitHub Pages / plain file hosting will NOT work: this site has a server. Use any Node host (Render, Railway, a VPS).
1. Copy `.env.example` to `.env` (or set the same values in your host's dashboard). Set `NODE_ENV=production`, `BASE_URL=https://your-domain`, `TRUST_PROXY=1`.
2. HTTPS is required in production (the server refuses to start without an https BASE_URL). Hosts above give HTTPS automatically.
3. Keep the `data/` folder on a persistent disk and back up `data/app.db`.
4. Fill the `SMTP_*` values (for example a Gmail app password, or Brevo/Zoho) so "Forgot password" e-mails are really sent. Without them the reset link is only printed in the server log.
5. Never share or commit `.env`.

## Security built in
- Passwords: scrypt (memory-hard) with a unique salt; 10+ characters; common passwords refused; max 128.
- Login: same error for wrong password and unknown e-mail; equal timing; 5 failures per e-mail or 20 per network locks for 15 minutes; every login/sign-up creates a brand new session (stops session fixation).
- Sessions: random 256-bit id stored only as a hash, cookie is `HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` in production; 2 hour idle / 12 hour limit (30 days if "Keep me signed in"); logout and password change end sessions.
- CSRF: per-session token on every change, plus Origin and Sec-Fetch-Site checks, JSON-only API.
- Password reset: single-use token valid 30 minutes, stored hashed, link kept in the URL fragment, signs out all devices.
- Payments: prices are always calculated on the server; cards are entered only in Razorpay's window (your server never sees card numbers); signatures compared in constant time; webhook amount checked; payment cannot be marked paid twice; one UTR cannot pay two bookings.
- Access control: customers only see their own bookings (404 otherwise); admin routes need an admin account.
- Hardening: strict Content-Security-Policy, HSTS, no-sniff, no framing, request size limits, rate limits on every sensitive action, parameterised SQL only, all user text escaped on output, audit log of logins and payments.

## Honest limits
- The UPI QR cannot confirm money by itself: UPI gives the website no automatic confirmation. For automatic confirmation use Razorpay.
- "Continue with WhatsApp" is a booking chat, not a WhatsApp sign-in (real WhatsApp OTP login needs a Meta WhatsApp Business API account).
- Rate-limit counters live in memory, so run one server process. Admin sign-in has no 2-step code yet.
- Signing up with an already-used e-mail says so (a normal trade-off without e-mail verification).
