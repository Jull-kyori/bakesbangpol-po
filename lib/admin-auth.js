'use strict';

const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;

const DUMMY_PASSWORD_HASH = (() => {
  const salt = Buffer.from('7db38ec2efc016715aa47db83f0a126a', 'hex');
  const key = crypto.scryptSync('not-a-real-admin-password', salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
})();

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

async function verifyPassword(password, encoded) {
  const parts = String(encoded || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nText, rText, pText, saltText, keyText] = parts;
  const n = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  const expected = Buffer.from(keyText, 'base64url');
  const salt = Buffer.from(saltText, 'base64url');
  if (n !== SCRYPT_N || r !== SCRYPT_R || p !== SCRYPT_P || expected.length !== SCRYPT_KEY_LENGTH || salt.length !== 16) {
    return false;
  }
  const actual = Buffer.from(await scrypt(password, salt, expected.length, {
    N: n, r, p, maxmem: 64 * 1024 * 1024
  }));
  return crypto.timingSafeEqual(actual, expected);
}

function generateEmailOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function hashOtpCode(challengeId, code) {
  return crypto
    .createHash('sha256')
    .update(`${challengeId}:${String(code || '').trim()}`)
    .digest('hex');
}

function verifyOtpHash(challengeId, suppliedCode, expectedHexHash) {
  if (!/^\d{6}$/.test(String(suppliedCode || '').trim())) return false;
  if (!/^[a-f0-9]{64}$/i.test(String(expectedHexHash || ''))) return false;
  const actual = Buffer.from(hashOtpCode(challengeId, suppliedCode), 'hex');
  const expected = Buffer.from(expectedHexHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function isValidEmail(email) {
  const value = String(email || '').trim();
  return value.length >= 5 && value.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function maskEmail(email) {
  const value = String(email || '').trim();
  const atIndex = value.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = value.slice(0, atIndex);
  const domain = value.slice(atIndex + 1);
  const visibleLocal = local.length <= 2
    ? local[0] + '*'
    : local.slice(0, 2) + '*'.repeat(Math.min(5, local.length - 2));
  return `${visibleLocal}@${domain}`;
}

function getMailConfig() {
  const user = String(process.env.GMAIL_USER || process.env.SMTP_USER || '').trim();
  const rawPass = String(process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  return { user, pass: rawPass, host, port, secure };
}

function isMailConfigured() {
  const { user, pass } = getMailConfig();
  return isValidEmail(user) && pass.length >= 8 && !pass.startsWith('ganti_');
}

let cachedTransporter = null;
let cachedConfigKey = '';

function getTransporter() {
  const cfg = getMailConfig();
  if (!isMailConfigured()) {
    throw new Error('Pengiriman OTP Gmail belum dikonfigurasi (atur GMAIL_USER dan GMAIL_APP_PASSWORD di .env).');
  }
  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass}`;
  if (!cachedTransporter || cachedConfigKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
    cachedConfigKey = key;
  }
  return { transporter: cachedTransporter, fromUser: cfg.user };
}

async function sendLoginOtpEmail({ to, username, code, expiresMinutes = 5 }) {
  const { transporter, fromUser } = getTransporter();
  const safeUser = String(username || '').replace(/[&<>"']/g, '');
  const safeCode = String(code || '').replace(/\D/g, '');
  await transporter.sendMail({
    from: `"Panel Admin Bakesbangpol Ponorogo" <${fromUser}>`,
    to,
    subject: `[${safeCode}] Kode OTP Login Admin Bakesbangpol Ponorogo`,
    text:
      `Halo ${safeUser},\n\n` +
      `Kode OTP sekali pakai untuk masuk ke Panel Admin Bakesbangpol Kabupaten Ponorogo adalah:\n\n` +
      `${safeCode}\n\n` +
      `Kode ini berlaku selama ${expiresMinutes} menit dan hanya dapat digunakan satu kali.\n` +
      `Jika Anda tidak merasa melakukan percobaan login ini, segera abaikan pesan ini dan ganti password akun admin Anda.\n`,
    html: `
      <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:480px;margin:0 auto;border:1px solid #cbd5e1;border-radius:16px;overflow:hidden;background:#ffffff;color:#0f172a">
        <div style="height:4px;background:linear-gradient(90deg,#075985 0% 44%,#0ea5e9 44% 72%,#15803d 72% 92%,#d97706 92% 100%)"></div>
        <div style="background:#123047;padding:20px 24px;color:#ffffff">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#bae6fd">Panel Administrasi</div>
          <div style="font-size:18px;font-weight:700;margin-top:4px">Bakesbangpol Kabupaten Ponorogo</div>
        </div>
        <div style="padding:24px">
          <p style="margin:0 0 12px;font-size:14px;line-height:1.6">Halo <strong>${safeUser}</strong>,</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155">Gunakan kode OTP sekali pakai berikut untuk menyelesaikan proses masuk ke panel admin:</p>
          <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:16px;text-align:center;margin:16px 0">
            <span style="font-family:monospace;font-size:30px;font-weight:800;letter-spacing:0.28em;color:#075985">${safeCode}</span>
          </div>
          <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#64748b">Kode berlaku selama <strong>${expiresMinutes} menit</strong> dan otomatis hangus setelah dipakai. Jangan bagikan kode ini kepada siapa pun.</p>
        </div>
      </div>`
  });
}

module.exports = {
  DUMMY_PASSWORD_HASH,
  generateEmailOtp,
  hashOtpCode,
  hashPassword,
  isMailConfigured,
  isValidEmail,
  maskEmail,
  sendLoginOtpEmail,
  verifyOtpHash,
  verifyPassword
};
