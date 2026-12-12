'use strict';

require('./load-env');

const crypto = require('crypto');
const readline = require('readline');
const { pool } = require('../lib/storage');
const {
  hashPassword,
  isValidEmail
} = require('../lib/admin-auth');

function promptLine(label) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(label, (answer) => {
    rl.close();
    resolve(answer.trim());
  }));
}

function promptSecret(label) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    if (!input.isTTY || typeof input.setRawMode !== 'function') {
      reject(new Error('Jalankan perintah ini langsung di terminal interaktif.'));
      return;
    }
    let value = '';
    process.stdout.write(label);
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    const restore = () => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\u0003') {
          restore();
          reject(new Error('Dibatalkan.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          restore();
          resolve(value);
          return;
        }
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
        } else if (char >= ' ') {
          value += char;
        }
      }
    };
    input.on('data', onData);
  });
}

async function main() {
  const [action, rawUsername, rawEmailArg] = process.argv.slice(2);
  if (action === 'list') {
    const [rows] = await pool.query(
      'SELECT username, email, is_active, failed_login_count, locked_until, updated_at FROM admin_users ORDER BY username'
    );
    if (!rows.length) {
      process.stdout.write('Belum ada akun admin terdaftar.\n');
      return;
    }
    for (const row of rows) {
      process.stdout.write(
        `- ${row.username} | email: ${row.email || '(belum diatur)'} | status: ${row.is_active ? 'aktif' : 'nonaktif'}\n`
      );
    }
    return;
  }

  const username = String(rawUsername || '').trim();
  if (!['create', 'disable', 'enable', 'reset', 'set-email'].includes(action) || !/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    throw new Error(
      'Gunakan:\n' +
      '  npm run admin:manage -- list\n' +
      '  npm run admin:manage -- create <username> [email_tujuan_otp]\n' +
      '  npm run admin:manage -- reset <username> [email_tujuan_otp]\n' +
      '  npm run admin:manage -- set-email <username> <email_tujuan_otp>\n' +
      '  npm run admin:manage -- disable|enable <username>'
    );
  }

  if (action === 'disable' || action === 'enable') {
    const [result] = await pool.query(
      'UPDATE admin_users SET is_active = ?, failed_login_count = 0, locked_until = NULL, auth_version = auth_version + 1 WHERE username = ?',
      [action === 'enable', username]
    );
    if (!result.affectedRows) throw new Error('Akun admin tidak ditemukan.');
    process.stdout.write(`Akun ${username} ${action === 'enable' ? 'diaktifkan' : 'dinonaktifkan'}. Sesi sebelumnya akan ditolak.\n`);
    return;
  }

  if (action === 'set-email') {
    const nextEmail = String(rawEmailArg || (await promptLine('Email penerima OTP (mis. nama@gmail.com): '))).trim().toLowerCase();
    if (!isValidEmail(nextEmail)) throw new Error('Format email penerima OTP tidak valid.');
    const [result] = await pool.query(
      'UPDATE admin_users SET email = ?, auth_version = auth_version + 1 WHERE username = ?',
      [nextEmail, username]
    );
    if (!result.affectedRows) throw new Error('Akun admin tidak ditemukan.');
    process.stdout.write(`Email penerima OTP untuk akun ${username} diperbarui ke ${nextEmail}.\n`);
    return;
  }

  const [existing] = await pool.query('SELECT id, email FROM admin_users WHERE username = ? LIMIT 1', [username]);
  if (action === 'reset' && !existing.length) throw new Error('Akun admin tidak ditemukan.');
  if (action === 'create' && existing.length) throw new Error('Username sudah digunakan.');

  const defaultEmail = existing[0]?.email || '';
  const emailPrompt = defaultEmail
    ? `Email penerima OTP [${defaultEmail}]: `
    : 'Email penerima OTP (mis. nama@gmail.com): ';
  const enteredEmail = String(rawEmailArg || (await promptLine(emailPrompt))).trim().toLowerCase();
  const email = enteredEmail || defaultEmail;
  if (!isValidEmail(email)) throw new Error('Alamat email penerima OTP wajib diisi dengan format yang valid.');

  const password = await promptSecret('Password baru (min. 16 karakter): ');
  if (password.length < 16 || password.length > 256) throw new Error('Password harus terdiri dari 16 sampai 256 karakter.');
  const confirm = await promptSecret('Ulangi password: ');
  if (password !== confirm) throw new Error('Konfirmasi password tidak cocok.');

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  if (action === 'reset') {
    await pool.query(
      'UPDATE admin_users SET email = ?, password_hash = ?, is_active = TRUE, failed_login_count = 0, locked_until = NULL, auth_version = auth_version + 1 WHERE username = ?',
      [email, passwordHash, username]
    );
    process.stdout.write(`Password dan email OTP (${email}) akun ${username} berhasil diperbarui; sesi sebelumnya sudah dicabut.\n`);
  } else {
    await pool.query(
      'INSERT INTO admin_users (id, username, email, password_hash) VALUES (?, ?, ?, ?)',
      [id, username, email, passwordHash]
    );
    process.stdout.write(`Akun admin ${username} berhasil dibuat. Kode OTP login akan dikirim ke ${email}.\n`);
  }
}

main()
  .catch((error) => {
    process.stderr.write(`[Admin] ${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => {}));
