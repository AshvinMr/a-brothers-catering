'use strict';
// Usage: npm run admin -- owner@example.com "Owner Name"
// Creates (or promotes) an admin account. The password is typed here, hidden, and is never stored in plain text.
const readline = require('readline');
const cfg = require('./lib/config');
const db = require('./lib/db').open(cfg.DB_PATH);
const sec = require('./lib/security');

const email = sec.normEmail(process.argv[2] || ''), name = sec.clean(process.argv[3] || 'Owner', 80);
if (!sec.EMAIL_RE.test(email)) { console.error('Usage: npm run admin -- owner@example.com "Owner Name"'); process.exit(1); }

function askHidden(prompt) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.includes(prompt)) process.stdout.write(s); };
    rl.question(prompt, a => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}
(async () => {
  const pw = process.env.ADMIN_PASSWORD || await askHidden('New admin password (min 12 chars): ');
  if (pw.length < 12) { console.error('Admin password must be at least 12 characters.'); process.exit(1); }
  const problem = sec.passwordProblem(pw, email);
  if (problem) { console.error(problem); process.exit(1); }
  const hash = await sec.hashPassword(pw);
  const ex = db.prepare('SELECT id FROM users WHERE email=?').get(email);
  if (ex) { db.prepare("UPDATE users SET pw_hash=?, role='admin' WHERE id=?").run(hash, ex.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(ex.id); console.log('Existing account promoted to admin and password updated.'); }
  else { db.prepare("INSERT INTO users(email,name,pw_hash,role,created_at) VALUES(?,?,?,'admin',?)").run(email, name, hash, Date.now()); console.log('Admin account created.'); }
})();
