// Generate a bcrypt hash for an admin password.
// Usage:
//   node scripts/hash-password.js "MyStrongPassword!"
//
// Then paste the printed hash into .env as ADMIN_PASSWORD_HASH=...

import bcrypt from 'bcryptjs';

const pw = process.argv[2];
if (!pw) {
  console.error('Usage: node scripts/hash-password.js "your password here"');
  process.exit(1);
}
if (pw.length < 10) {
  console.error('Password must be at least 10 characters.');
  process.exit(1);
}

const hash = bcrypt.hashSync(pw, 12);
console.log('\nADMIN_PASSWORD_HASH=' + hash + '\n');
