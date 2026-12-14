'use strict';
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  DUMMY_PASSWORD_HASH, generateEmailOtp, hashOtpCode, isMailConfigured, maskEmail,
  sendLoginOtpEmail, verifyOtpHash, verifyPassword
} = require('./lib/admin-auth');

// --- Baca file .env sederhana (tanpa library tambahan) ---
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const PORT = process.env.PORT || 3000;
const SESSION_MS = 8 * 60 * 60 * 1000; // 8 jam
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_PER_WINDOW = 5;
const DELETED_COMMENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');
const MAX_GALERI = 10;
const MAX_DOKUMENTASI_PHOTOS = 10;
const COMMENT_IP_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const { pool, readState, updateState, verifyState } = require('./lib/storage');
const DEFAULT_SITE_SETTINGS = Object.freeze({
  brandName: 'BAKESBANGPOL',
  organizationName: 'Badan Kesatuan Bangsa dan Politik',
  district: 'Kabupaten Ponorogo',
  address: 'Kabupaten Ponorogo, Jawa Timur',
  phone: '',
  email: '',
  serviceHours: '',
  announcementEnabled: false,
  announcement: ''
});

if (IS_PRODUCTION) {
  if (process.env.COOKIE_SECURE !== 'true') {
    throw new Error('Production requires COOKIE_SECURE=true behind HTTPS.');
  }
  if (!/^https:\/\/[^\s/]+/i.test(process.env.SITE_URL || '')) {
    throw new Error('Production requires SITE_URL berupa alamat https:// publik.');
  }
  if (!isMailConfigured()) {
    throw new Error('Production requires GMAIL_USER dan GMAIL_APP_PASSWORD untuk OTP login admin.');
  }
}
if (!isMailConfigured()) {
  console.warn('[PERINGATAN] GMAIL_USER / GMAIL_APP_PASSWORD belum diatur. Login admin (OTP email) tidak dapat digunakan.');
}

const KATEGORI = [
  'Sekretariat',
  'Ideologi & Wawasan Kebangsaan',
  'Politik Dalam Negeri & Ormas',
  'Kewaspadaan Nasional'
];

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readSiteSettings(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('Pengaturan situs harus berupa object JSON.');
  }
  const settings = { ...DEFAULT_SITE_SETTINGS };
  for (const field of ['brandName', 'organizationName', 'district', 'address', 'phone', 'email', 'serviceHours', 'announcement']) {
    if (saved[field] !== undefined && typeof saved[field] !== 'string') {
      throw new Error(`Pengaturan ${field} harus berupa teks.`);
    }
    if (saved[field] !== undefined) settings[field] = saved[field];
  }
  for (const field of ['announcementEnabled']) {
    if (saved[field] !== undefined && typeof saved[field] !== 'boolean') {
      throw new Error(`Pengaturan ${field} harus berupa pilihan aktif/nonaktif.`);
    }
    if (saved[field] !== undefined) settings[field] = saved[field];
  }
  return settings;
}

function publicSiteSettings(saved) {
  const { brandName, organizationName, district, address, phone, email, serviceHours,
    announcementEnabled, announcement } = readSiteSettings(saved);
  return {
    brandName, organizationName, district, address, phone, email, serviceHours,
    announcementEnabled, announcement
  };
}
function validateSiteSettings(body) {
  const errors = [];
  const stringField = (name, label, maxLength) => {
    if (typeof body[name] !== 'string') {
      errors.push(`${label} harus berupa teks.`);
      return '';
    }
    const value = body[name].trim();
    if (value.length > maxLength) errors.push(`${label} maksimal ${maxLength} karakter.`);
    return value.slice(0, maxLength);
  };
  const settings = {
    brandName: stringField('brandName', 'Nama singkat situs', 80),
    organizationName: stringField('organizationName', 'Nama instansi', 120),
    district: stringField('district', 'Nama wilayah', 80),
    address: stringField('address', 'Alamat', 240),
    phone: stringField('phone', 'Telepon', 40),
    email: stringField('email', 'Email', 120),
    serviceHours: stringField('serviceHours', 'Jam layanan', 120),
    announcement: stringField('announcement', 'Pengumuman', 300)
  };
  for (const [field, label] of [['brandName', 'Nama singkat situs'], ['organizationName', 'Nama instansi'], ['district', 'Nama wilayah']]) {
    if (!settings[field]) errors.push(`${label} wajib diisi.`);
  }
  if (settings.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email)) {
    errors.push('Format email tidak valid.');
  }
  if (typeof body.announcementEnabled !== 'boolean') {
    errors.push('Status pengumuman harus berupa pilihan aktif/nonaktif.');
  }
  if (body.announcementEnabled === true && !settings.announcement) {
    errors.push('Isi pengumuman wajib diisi jika pengumuman diaktifkan.');
  }
  return { settings: { ...settings, announcementEnabled: body.announcementEnabled }, errors };
}
function removeUpload(gambar) {
  if (typeof gambar === 'string' && gambar.startsWith('/uploads/')) {
    fs.unlink(path.join(UPLOAD_DIR, path.basename(gambar)), (error) => {
      if (error && error.code !== 'ENOENT') console.error(`[Upload] Gagal menghapus file: ${error.message}`);
    });
  }
}

// --- Komentar, reaksi, dan laporan ---
function visitorKey(req, res) {
  let token = getCookie(req, 'visitor');
  if (!/^[a-f0-9]{64}$/.test(token || '')) {
    token = crypto.randomBytes(32).toString('hex');
    let value = `visitor=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`;
    if (process.env.COOKIE_SECURE === 'true') value += '; Secure';
    res.append('Set-Cookie', value);
  }
  return crypto.createHash('sha256').update(token).digest('hex');
}
function consumeLimit(limits, key, max, windowMs) {
  const now = Date.now();
  if (limits.size > 10000) {
    for (const [entryKey, entry] of limits) {
      if (entry.resetAt <= now) limits.delete(entryKey);
    }
  }
  let entry = limits.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    limits.set(key, entry);
  }
  if (entry.count >= max) return false;
  entry.count++;
  return true;
}
const commentLimits = new Map();
const reportLimits = new Map();
const reactionLimits = new Map();
function findComment(data, id) {
  return data.comments.find((item) => item.id === id && !item.deletedAt);
}
function isPublishedComment(data, item) {
  const seen = new Set();
  let current = item;
  while (current) {
    if (current.deletedAt || current.status === 'pending' || current.status === 'rejected' || seen.has(current.id)) {
      return false;
    }
    seen.add(current.id);
    if (!current.parentId) return true;
    current = findComment(data, current.parentId);
  }
  return false;
}

// --- Sesi & login ---
const sessions = new Map();
const SESSION_IDLE_MS = 30 * 60 * 1000;

function getCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const p = part.trim();
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i) === name) return decodeURIComponent(p.slice(i + 1));
  }
  return null;
}
function getAdminSession(req) {
  const token = getCookie(req, 'sid');
  const session = token && sessions.get(token);
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt <= now || session.lastActivityAt + SESSION_IDLE_MS <= now) {
    sessions.delete(token);
    return null;
  }
  session.lastActivityAt = now;
  return session;
}
function requireAdmin(req, res, next) {
  const session = getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Sesi berakhir. Silakan masuk lagi.' });
  }
  pool.query('SELECT is_active, auth_version FROM admin_users WHERE id = ? LIMIT 1', [session.userId])
    .then(([rows]) => {
      if (!rows.length || !rows[0].is_active || Number(rows[0].auth_version) !== session.authVersion) {
        const token = getCookie(req, 'sid');
        sessions.delete(token);
        res.setHeader('Set-Cookie', cookie('', 0));
        return res.status(401).json({ error: 'Akun admin tidak aktif. Silakan hubungi pengelola.' });
      }
      req.adminAuthenticated = true;
      req.adminUser = { id: session.userId, username: session.username };
      next();
    })
    .catch(next);
}
function cookie(value, maxAgeSec) {
  let c = `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
  if (process.env.COOKIE_SECURE === 'true') c += '; Secure';
  return c;
}

// --- Upload gambar ---
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
function hasExpectedFileSignature(file) {
  const descriptor = fs.openSync(file.path, 'r');
  const header = Buffer.alloc(12);
  let bytesRead;
  try {
    bytesRead = fs.readSync(descriptor, header, 0, header.length, 0);
  } finally {
    fs.closeSync(descriptor);
  }
  if (file.mimetype === 'image/jpeg') return bytesRead >= 3 && header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (file.mimetype === 'image/png') return bytesRead >= 8 && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (file.mimetype === 'image/webp') return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP';
  return false;
}
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + EXT[file.mimetype])
  }),
 limits: { fileSize: 3 * 1024 * 1024, files: MAX_GALERI + 1 },
  fileFilter: (req, file, cb) =>
    EXT[file.mimetype] ? cb(null, true) : cb(new Error('Gambar harus berformat JPG, PNG, atau WebP.'))
});
function uploadImage(req, res, next) {
  upload.fields([
    { name: 'gambar', maxCount: 1 },
    { name: 'galeri', maxCount: MAX_GALERI }
  ])(req, res, (err) => {
    if (!err) {
      try {
        const files = [coverFile(req), ...galleryFiles(req)].filter(Boolean);
        if (!files.some((file) => !hasExpectedFileSignature(file))) return next();
        discardUploads(req);
        return res.status(400).json({ error: 'Isi file tidak sesuai dengan format gambar yang dipilih.' });
      } catch (error) {
        discardUploads(req);
        return next(error);
      }
    }
    discardUploads(req);
    let msg = err.message;
    if (err.code === 'LIMIT_FILE_SIZE') msg = 'Ukuran tiap gambar maksimal 3 MB.';
    if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') msg = `Maksimal ${MAX_GALERI} foto galeri dan 1 gambar cover.`;
    res.status(400).json({ error: msg });
  });
}
function discardDocumentationUploads(req) {
  (req.files || []).forEach((file) => removeUpload('/uploads/' + file.filename));
}
function uploadDocumentationImages(req, res, next) {
  upload.array('gambar', MAX_DOKUMENTASI_PHOTOS)(req, res, (error) => {
    if (error) {
      discardDocumentationUploads(req);
      let message = error.message;
      if (error.code === 'LIMIT_FILE_SIZE') message = 'Ukuran setiap foto maksimal 3 MB.';
      if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
        message = `Maksimal ${MAX_DOKUMENTASI_PHOTOS} foto dalam satu postingan.`;
      }
      return res.status(400).json({ error: message });
    }
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'Pilih minimal satu foto dokumentasi.' });
    try {
      if (req.files.some((file) => !hasExpectedFileSignature(file))) {
        discardDocumentationUploads(req);
        return res.status(400).json({ error: 'Isi file tidak sesuai dengan format gambar yang dipilih.' });
      }
    } catch (verificationError) {
      discardDocumentationUploads(req);
      return next(verificationError);
    }
    next();
  });
}
function uploadStructurePhoto(req, res, next) {
  upload.single('foto')(req, res, (error) => {
    if (error) {
      if (req.file) removeUpload('/uploads/' + req.file.filename);
      let message = error.message;
      if (error.code === 'LIMIT_FILE_SIZE') message = 'Ukuran foto maksimal 3 MB.';
      if (error.code === 'LIMIT_UNEXPECTED_FILE' || error.code === 'LIMIT_FILE_COUNT') {
        message = 'Pilih satu foto anggota saja.';
      }
      return res.status(400).json({ error: message });
    }
    if (!req.file) return next();
    try {
      if (hasExpectedFileSignature(req.file)) return next();
      removeUpload('/uploads/' + req.file.filename);
      return res.status(400).json({ error: 'Isi file tidak sesuai dengan format gambar yang dipilih.' });
    } catch (verificationError) {
      removeUpload('/uploads/' + req.file.filename);
      return next(verificationError);
    }
  });
}
const coverFile = (req) => ((req.files || {}).gambar || [])[0];
const galleryFiles = (req) => (req.files || {}).galeri || [];
const discardUploads = (req) =>
  [coverFile(req), ...galleryFiles(req)].filter(Boolean).forEach((f) => removeUpload('/uploads/' + f.filename));

// --- Validasi berita ---
function validate(body) {
  const judul = String(body.judul || '').trim().slice(0, 200);
  const kategori = String(body.kategori || '').trim();
  const isi = String(body.isi || '').trim().slice(0, 30000);
  let tanggal = String(body.tanggal || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || isNaN(Date.parse(tanggal))) {
    tanggal = new Date().toISOString().slice(0, 10);
  }
  const errors = [];
  if (judul.length < 5) errors.push('Judul minimal 5 karakter.');
  if (!KATEGORI.includes(kategori)) errors.push('Pilih kategori berita.');
  if (isi.length < 20) errors.push('Isi berita minimal 20 karakter.');
  return { judul, kategori, isi, tanggal, errors };
}
function validateDocumentation(body) {
  const errors = [];
  const judul = typeof body.judul === 'string' ? body.judul.trim() : '';
  const kategori = typeof body.kategori === 'string' ? body.kategori.trim() : '';
  const tanggal = typeof body.tanggal === 'string' ? body.tanggal.trim() : '';
  const keterangan = typeof body.keterangan === 'string' ? body.keterangan.trim() : '';
  if (judul.length < 5 || judul.length > 200) errors.push('Judul dokumentasi harus terdiri dari 5 sampai 200 karakter.');
  if (!KATEGORI.includes(kategori)) errors.push('Pilih bidang dokumentasi yang tersedia.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) ||
    Number.isNaN(Date.parse(`${tanggal}T00:00:00.000Z`)) ||
    new Date(`${tanggal}T00:00:00.000Z`).toISOString().slice(0, 10) !== tanggal) {
    errors.push('Tanggal dokumentasi tidak valid.');
  }
  if (keterangan.length > 500) errors.push('Keterangan maksimal 500 karakter.');
  return { dokumentasi: { judul, kategori, tanggal, keterangan }, errors };
}
function validateStructureMember(body, sections) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const position = typeof body.position === 'string' ? body.position.trim() : '';
  const sectionId = typeof body.sectionId === 'string' ? body.sectionId.trim() : '';
  const errors = [];
  if (name.length < 2 || name.length > 120) errors.push('Nama harus terdiri dari 2 sampai 120 karakter.');
  if (position.length < 2 || position.length > 160) errors.push('Jabatan harus terdiri dari 2 sampai 160 karakter.');
  if (!sections.some((section) => section.id === sectionId)) errors.push('Pilih bagian struktur yang tersedia.');
  if (body.removePhoto !== undefined && !['true', 'false', true, false].includes(body.removePhoto)) {
    errors.push('Pilihan penghapusan foto tidak valid.');
  }
  return { member: { name, position, sectionId }, errors };
}
function validStructure(data) {
  return data && typeof data === 'object' &&
    Array.isArray(data.sections) && Array.isArray(data.members) &&
    data.sections.every((section) =>
      section && typeof section.id === 'string' && typeof section.title === 'string' &&
      typeof section.description === 'string') &&
    data.members.every((member) =>
      member && typeof member.id === 'string' && typeof member.sectionId === 'string' &&
      typeof member.name === 'string' && typeof member.position === 'string' &&
      typeof member.photo === 'string' && Number.isInteger(member.order) &&
      data.sections.some((section) => section.id === member.sectionId) &&
      (!member.photo || /^\/uploads\/[a-f0-9]{24}\.(?:jpg|png|webp)$/.test(member.photo))) &&
    new Set(data.sections.map((section) => section.id)).size === data.sections.length &&
    new Set(data.members.map((member) => member.id)).size === data.members.length;
}
const toListItem = (b) => ({
  id: b.id, judul: b.judul, kategori: b.kategori, tanggal: b.tanggal, gambar: b.gambar,
  ringkasan: b.isi.replace(/\s+/g, ' ').slice(0, 160)
});
const sortDesc = (a, b) =>
  b.tanggal.localeCompare(a.tanggal) || String(b.createdAt).localeCompare(String(a.createdAt));

// --- Aplikasi ---
function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY_HOPS) {
  const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 1 || trustProxyHops > 5) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 1 and 5.');
  }
  app.set('trust proxy', trustProxyHops);
}
app.use((req, res, next) => {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
  };
  if (process.env.COOKIE_SECURE === 'true') {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  res.set(headers);
  if (req.path === '/api/login' || req.path.startsWith('/api/login/') || req.path === '/api/logout' ||
      req.path.startsWith('/api/admin/') || req.path === '/admin' || req.path.startsWith('/admin/')) {
    res.set({
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
      Expires: '0'
    });
  }
  next();
});
// Perlindungan CSRF: permintaan yang mengubah data harus berasal dari origin yang sama.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('Origin');
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host; } catch { /* asal tidak valid */ }
    if (!originHost || originHost !== req.get('host')) {
      return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
    }
  } else {
    const site = req.get('Sec-Fetch-Site');
    if (site && !['same-origin', 'none'].includes(site)) {
      return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
    }
  }
  next();
});
app.use(express.json({
  limit: '10kb'
}));
const cspReportLimits = new Map();
app.post('/api/csp-report', (req, res) => {
  const now = Date.now();
  const ip = req.ip;
  if (cspReportLimits.size > 10000) {
    for (const [key, value] of cspReportLimits) {
      if (value.resetAt <= now) cspReportLimits.delete(key);
    }
  }
  let limit = cspReportLimits.get(ip);
  if (!limit || limit.resetAt <= now) {
    limit = { count: 0, resetAt: now + 60 * 1000 };
    cspReportLimits.set(ip, limit);
  }
  if (limit.count >= 30) return res.status(204).end();
  limit.count++;
  const report = req.body && (req.body['csp-report'] || req.body);
  const record = Array.isArray(report) ? report[0] : report;
  const body = record && record.body ? record.body : record;
  if (body && typeof body === 'object') {
    const event = {
      documentUri: auditText(body['document-uri'] || body.documentURL || body.documentUri),
      violatedDirective: auditText(body['violated-directive'] || body.effectiveDirective),
      blockedUri: auditText(body['blocked-uri'] || body.blockedURL),
      sourceFile: auditText(body['source-file'] || body.sourceFile),
      lineNumber: Number(body['line-number'] || body.lineNumber || 0) || 0
    };
    console.warn(`[CSP Report] ${JSON.stringify(event)}`);
  }
  res.status(204).end();
});

function auditText(value) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
    : '';
}
async function recordAdminActivity(action, detail, outcome, actor = 'Admin') {
  await pool.query(
    `INSERT INTO admin_activity (actor, action, detail, outcome)
     VALUES (?, ?, ?, ?)`,
    [actor, auditText(action).slice(0, 80), auditText(detail), outcome]
  );
  await pool.query(
    `DELETE FROM admin_activity
     WHERE created_at < NOW() - INTERVAL 180 DAY
        OR id NOT IN (
          SELECT id FROM (
            SELECT id FROM admin_activity ORDER BY id DESC LIMIT 10000
          ) AS keep_rows
        )`
  );
}
function adminActivityForRequest(req, statusCode) {
  const { method, path: requestPath, body = {}, params = {} } = req;
  const failed = statusCode >= 400;
  const outcome = failed ? 'gagal' : 'berhasil';
  const target = auditText(params.id || requestPath.slice(requestPath.lastIndexOf('/') + 1));
  const title = auditText(body.judul || body.name);
  const idDetail = target ? `ID ${target}` : '';
  let action = '';
  let detail = '';

  if (requestPath === '/api/login/request' || requestPath === '/api/login/verify') {
    action = requestPath === '/api/login/request' ? 'Permintaan OTP login' : 'Login admin';
    detail = failed
      ? `${requestPath === '/api/login/request' ? 'Permintaan OTP' : 'Verifikasi OTP'} gagal (HTTP ${statusCode})`
      : (requestPath === '/api/login/request' ? 'OTP dikirim ke email terdaftar' : 'Login berhasil');
  } else if (requestPath === '/api/logout') {
    action = 'Logout admin';
    detail = 'Sesi admin ditutup';
  } else if (requestPath === '/api/admin/site-settings' && method === 'PUT') {
    action = 'Pengaturan situs diperbarui';
  } else if (requestPath === '/api/berita' && method === 'POST') {
    action = 'Berita diterbitkan';
    detail = title;
  } else if (/^\/api\/berita\/[^/]+$/.test(requestPath) && method === 'PUT') {
    action = 'Berita diperbarui';
    detail = title || idDetail;
  } else if (/^\/api\/berita\/[^/]+$/.test(requestPath) && method === 'DELETE') {
    action = 'Berita dihapus';
    detail = idDetail;
  } else if (requestPath === '/api/admin/struktur' && method === 'POST') {
    action = 'Anggota struktur ditambahkan';
    detail = title;
  } else if (/^\/api\/admin\/struktur\/[^/]+$/.test(requestPath) && method === 'PUT') {
    action = 'Anggota struktur diperbarui';
    detail = title || idDetail;
  } else if (/^\/api\/admin\/struktur\/[^/]+$/.test(requestPath) && method === 'DELETE') {
    action = 'Anggota struktur dihapus';
    detail = idDetail;
  } else if (requestPath === '/api/admin/dokumentasi' && method === 'POST') {
    action = 'Dokumentasi ditambahkan';
    detail = title;
  } else if (/^\/api\/admin\/dokumentasi\/[^/]+$/.test(requestPath) && method === 'DELETE') {
    action = 'Dokumentasi dihapus';
    detail = idDetail;
  } else if (/^\/api\/admin\/komentar\/[^/]+$/.test(requestPath) && method === 'PATCH') {
    action = body.status === 'approved' ? 'Komentar disetujui' : 'Komentar ditolak';
    detail = idDetail;
  } else if (/^\/api\/admin\/komentar\/[^/]+$/.test(requestPath) && method === 'DELETE') {
    action = 'Komentar dihapus';
    detail = idDetail;
  } else if (/^\/api\/admin\/laporan-komentar\/[^/]+$/.test(requestPath) && method === 'PATCH') {
    action = 'Laporan komentar ditinjau';
    detail = idDetail;
  } else if (/^\/api\/admin\/laporan-komentar\/[^/]+$/.test(requestPath) && method === 'DELETE') {
    action = 'Laporan komentar dihapus';
    detail = idDetail;
  }

  return action ? { action, detail, outcome } : null;
}
const TRACKED_PUBLIC_PAGES = new Set([
  '/', '/berita.html', '/berita-detail.html', '/aspirasi.html', '/kebijakan.html'
]);
const trafficBuckets = new Map();
async function recordPageView(visitorId, pagePath) {
  await pool.query(
    'INSERT INTO traffic_page_views (visitor_id, page_path) VALUES (?, ?)',
    [visitorId, pagePath]
  );
}
function toSqlUtc(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}
function wibTrafficBounds(days) {
  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const wibNow = new Date(Date.now() + WIB_OFFSET_MS);
  const todayWibUtcMidnight = Date.UTC(
    wibNow.getUTCFullYear(),
    wibNow.getUTCMonth(),
    wibNow.getUTCDate()
  );
  const monthStartWibUtcMidnight = Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), 1);
  const todayStartMs = todayWibUtcMidnight - WIB_OFFSET_MS;
  const yesterdayStartMs = todayStartMs - DAY_MS;
  const monthStartMs = monthStartWibUtcMidnight - WIB_OFFSET_MS;
  const rangeStartMs = todayStartMs - (days - 1) * DAY_MS;
  const calendarDates = Array.from({ length: days }, (_, index) =>
    new Date(todayWibUtcMidnight - (days - 1 - index) * DAY_MS).toISOString().slice(0, 10)
  );
  return {
    localDate: new Date(todayWibUtcMidnight).toISOString().slice(0, 10),
    rangeStart: toSqlUtc(rangeStartMs),
    todayStart: toSqlUtc(todayStartMs),
    yesterdayStart: toSqlUtc(yesterdayStartMs),
    monthStart: toSqlUtc(monthStartMs),
    overviewFloor: toSqlUtc(Math.min(yesterdayStartMs, monthStartMs)),
    calendarDates
  };
}
function trafficDays(value) {
  const days = Number(value || 30);
  if (![7, 14, 30, 90, 180].includes(days)) {
    throw httpError('Pilih rentang 7, 14, 30, 90, atau 180 hari.', 400);
  }
  return days;
}
function csvCell(value) {
  const text = String(value == null ? '' : value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}
app.use((req, res, next) => {
  const logoutSession = req.path === '/api/logout' ? getAdminSession(req) : null;
  req.auditWasAdmin = Boolean(logoutSession);
  if (logoutSession) req.adminUser = { id: logoutSession.userId, username: logoutSession.username };
  res.once('finish', () => {
    const loginRequest = (req.path === '/api/login/request' || req.path === '/api/login/verify') && req.method === 'POST';
    const logoutRequest = req.path === '/api/logout' && req.method === 'POST' && req.auditWasAdmin;
    const adminMutation = req.adminAuthenticated &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const deniedAdminRequest = !req.adminAuthenticated &&
      req.path.startsWith('/api/admin/') && res.statusCode === 401;
    if (deniedAdminRequest) {
      recordAdminActivity('Akses admin ditolak', auditText(req.path), 'gagal', 'Tidak terautentikasi')
        .catch((error) => console.error(`[Admin activity] Gagal mencatat akses ditolak: ${error.message}`));
      return;
    }
    if (!loginRequest && !logoutRequest && !adminMutation) return;

    const entry = adminActivityForRequest(req, res.statusCode);
    if (!entry) return;
    const actor = req.adminUser?.username || (req.path.startsWith('/api/login/') ? (req.loginUsername || 'Tidak terautentikasi') : 'Admin');
    recordAdminActivity(entry.action, entry.detail, entry.outcome, actor)
      .catch((error) => console.error(`[Admin activity] Gagal mencatat aktivitas: ${error.message}`));
  });
  next();
});

// Auth: login dua langkah (password, lalu OTP sekali pakai yang dikirim ke email terdaftar)
const loginIpLimits = new Map();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function registerAccountFailure(userId) {
  await pool.query(
    'UPDATE admin_users SET failed_login_count = failed_login_count + 1 WHERE id = ?',
    [userId]
  );
  const [rows] = await pool.query('SELECT failed_login_count FROM admin_users WHERE id = ? LIMIT 1', [userId]);
  if (rows.length && Number(rows[0].failed_login_count) >= LOGIN_MAX_FAILURES) {
    await pool.query(
      'UPDATE admin_users SET locked_until = ?, failed_login_count = 0 WHERE id = ?',
      [new Date(Date.now() + LOGIN_LOCKOUT_MS), userId]
    );
    return true;
  }
  return false;
}
function lockedMessage(lockedUntil) {
  const minutes = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 60000));
  return `Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit.`;
}
function loginIpAllowed(req, res) {
  if (consumeLimit(loginIpLimits, req.ip, 20, LOGIN_LOCKOUT_MS)) return true;
  res.status(429).json({ error: 'Terlalu banyak percobaan login dari alamat ini. Coba lagi beberapa menit lagi.' });
  return false;
}

app.post('/api/login/request', asyncRoute(async (req, res) => {
  if (!isMailConfigured()) {
    return res.status(503).json({ error: 'Login admin belum dikonfigurasi oleh pengelola (pengiriman OTP email belum aktif).' });
  }
  if (!loginIpAllowed(req, res)) return;
  const username = String((req.body && req.body.username) || '').trim();
  const password = String((req.body && req.body.password) || '');
  req.loginUsername = /^[A-Za-z0-9._-]{3,32}$/.test(username) ? username : '';
  const [rows] = await pool.query(
    'SELECT id, username, email, password_hash, is_active, locked_until FROM admin_users WHERE username = ? LIMIT 1',
    [req.loginUsername]
  );
  const account = rows[0];
  if (account && account.locked_until && new Date(account.locked_until).getTime() > Date.now()) {
    return res.status(429).json({ error: lockedMessage(account.locked_until) });
  }
  const passwordValid = await verifyPassword(
    password.slice(0, 256),
    account ? account.password_hash : DUMMY_PASSWORD_HASH
  );
  if (!account || !account.is_active || !account.email || !passwordValid || password.length > 256) {
    if (account) {
      const locked = await registerAccountFailure(account.id);
      if (locked) return res.status(429).json({ error: 'Terlalu banyak percobaan gagal. Akun dikunci selama 15 menit.' });
    }
    return res.status(401).json({ error: 'Username atau password salah.' });
  }

  const [recent] = await pool.query(
    'SELECT created_at FROM admin_otp_challenges WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC',
    [account.id, new Date(Date.now() - LOGIN_LOCKOUT_MS)]
  );
  if (recent.length >= OTP_MAX_PER_WINDOW) {
    return res.status(429).json({ error: 'Permintaan kode OTP terlalu sering. Coba lagi dalam beberapa menit.' });
  }
  if (recent.length && Date.now() - new Date(recent[0].created_at).getTime() < OTP_RESEND_COOLDOWN_MS) {
    return res.status(429).json({ error: 'Kode OTP baru saja dikirim. Tunggu 1 menit sebelum meminta ulang.' });
  }

  const challengeId = crypto.randomUUID();
  const code = generateEmailOtp();
  await pool.query('UPDATE admin_otp_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL', [new Date(), account.id]);
  await pool.query(
    'INSERT INTO admin_otp_challenges (id, user_id, otp_hash, expires_at) VALUES (?, ?, ?, ?)',
    [challengeId, account.id, hashOtpCode(challengeId, code), new Date(Date.now() + OTP_TTL_MS)]
  );
  try {
    await sendLoginOtpEmail({
      to: account.email,
      username: account.username,
      code,
      expiresMinutes: Math.round(OTP_TTL_MS / 60000)
    });
  } catch (error) {
    console.error(`[OTP] Gagal mengirim email: ${error.message}`);
    await pool.query('DELETE FROM admin_otp_challenges WHERE id = ?', [challengeId]);
    return res.status(502).json({ error: 'Kode OTP gagal dikirim ke email. Periksa konfigurasi Gmail atau coba lagi nanti.' });
  }
  res.json({
    ok: true,
    challengeId,
    emailHint: maskEmail(account.email),
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000)
  });
}));

app.post('/api/login/verify', asyncRoute(async (req, res) => {
  if (!loginIpAllowed(req, res)) return;
  const challengeId = String((req.body && req.body.challengeId) || '');
  const code = String((req.body && req.body.code) || '').trim();
  if (!UUID_PATTERN.test(challengeId) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan kode OTP 6 digit yang valid.' });
  }
  const [rows] = await pool.query(
    `SELECT c.id, c.user_id, c.otp_hash, c.attempts, c.expires_at, c.consumed_at,
            u.username, u.is_active, u.auth_version, u.locked_until
     FROM admin_otp_challenges AS c
     JOIN admin_users AS u ON u.id = c.user_id
     WHERE c.id = ? LIMIT 1`,
    [challengeId]
  );
  const challenge = rows[0];
  const now = Date.now();
  if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= now ||
      Number(challenge.attempts) >= OTP_MAX_ATTEMPTS || !challenge.is_active) {
    return res.status(400).json({ error: 'Kode OTP tidak berlaku atau sudah kedaluwarsa. Silakan minta kode baru.' });
  }
  req.loginUsername = challenge.username;
  if (challenge.locked_until && new Date(challenge.locked_until).getTime() > now) {
    return res.status(429).json({ error: lockedMessage(challenge.locked_until) });
  }
  if (!verifyOtpHash(challenge.id, code, challenge.otp_hash)) {
    await pool.query('UPDATE admin_otp_challenges SET attempts = attempts + 1 WHERE id = ?', [challenge.id]);
    const locked = await registerAccountFailure(challenge.user_id);
    if (locked) {
      await pool.query('UPDATE admin_otp_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL', [new Date(), challenge.user_id]);
      return res.status(429).json({ error: 'Terlalu banyak percobaan gagal. Akun dikunci selama 15 menit.' });
    }
    return res.status(401).json({ error: 'Kode OTP salah.' });
  }
  const [consumed] = await pool.query(
    'UPDATE admin_otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL',
    [new Date(), challenge.id]
  );
  if (!consumed.affectedRows) {
    return res.status(400).json({ error: 'Kode OTP sudah digunakan. Silakan minta kode baru.' });
  }
  await pool.query('UPDATE admin_users SET failed_login_count = 0, locked_until = NULL WHERE id = ?', [challenge.user_id]);
  if (sessions.size > 1000) {
    for (const [session, value] of sessions) {
      if (value.expiresAt <= now || value.lastActivityAt + SESSION_IDLE_MS <= now) sessions.delete(session);
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    userId: challenge.user_id,
    username: challenge.username,
    authVersion: Number(challenge.auth_version),
    expiresAt: now + SESSION_MS,
    lastActivityAt: now
  });
  req.adminUser = { id: challenge.user_id, username: challenge.username };
  res.setHeader('Set-Cookie', cookie(token, SESSION_MS / 1000));
  res.json({ ok: true });
}));
app.post('/api/login', (req, res) => res.status(410).json({ error: 'Gunakan alur login terbaru (password lalu kode OTP email).' }));
app.post('/api/logout', (req, res) => {
  const token = getCookie(req, 'sid');
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', cookie('', 0));
  res.json({ ok: true });
});
app.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true }));
app.get('/api/admin/aktivitas', requireAdmin, asyncRoute(async (req, res) => {
  const requestedLimit = Number(req.query.limit || 50);
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
    throw httpError('Batas log harus berupa angka antara 1 dan 100.', 400);
  }
  const [rows] = await pool.query(
    `SELECT id, actor, action, detail, outcome, created_at AS createdAt
     FROM admin_activity
     ORDER BY created_at DESC, id DESC
     LIMIT ?`,
    [requestedLimit]
  );
  res.json({ items: rows });
}));
app.get('/api/admin/traffic', requireAdmin, asyncRoute(async (req, res) => {
  const days = trafficDays(req.query.days);
  const bounds = wibTrafficBounds(days);
  const [[dailyRows], [totalRows], [pageRows], [overviewRows]] = await Promise.all([
    pool.query(
      `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
              COUNT(*) AS views,
              COUNT(DISTINCT visitor_id) AS visitors
       FROM traffic_page_views
       WHERE created_at >= ?
       GROUP BY date
       ORDER BY date`,
      [bounds.rangeStart]
    ),
    pool.query(
      `SELECT COUNT(*) AS views, COUNT(DISTINCT visitor_id) AS visitors
       FROM traffic_page_views
       WHERE created_at >= ?`,
      [bounds.rangeStart]
    ),
    pool.query(
      `SELECT page_path AS path, COUNT(*) AS views,
              COUNT(DISTINCT visitor_id) AS visitors
       FROM traffic_page_views
       WHERE created_at >= ?
       GROUP BY page_path ORDER BY views DESC, path ASC LIMIT 5`,
      [bounds.rangeStart]
    ),
    pool.query(
      `SELECT
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS today_views,
         COUNT(DISTINCT CASE WHEN created_at >= ? THEN visitor_id END) AS today_visitors,
         COUNT(DISTINCT CASE WHEN created_at >= ? AND created_at < ? THEN visitor_id END) AS yesterday_visitors,
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS month_views
       FROM traffic_page_views
       WHERE created_at >= ?`,
      [
        bounds.todayStart,
        bounds.todayStart,
        bounds.yesterdayStart,
        bounds.todayStart,
        bounds.monthStart,
        bounds.overviewFloor
      ]
    )
  ]);
  const dailyMap = new Map(dailyRows.map((row) => [row.date, row]));
  const daily = bounds.calendarDates.map((date) => {
    const entry = dailyMap.get(date);
    return {
      date,
      views: Number(entry?.views || 0),
      visitors: Number(entry?.visitors || 0)
    };
  });
  const totalRow = totalRows[0] || {};
  const overviewRow = overviewRows[0] || {};
  res.json({
    days,
    daily,
    totals: {
      views: Number(totalRow.views || 0),
      visitors: Number(totalRow.visitors || 0)
    },
    topPages: pageRows.map((row) => ({
      path: row.path,
      views: Number(row.views || 0),
      visitors: Number(row.visitors || 0)
    })),
    overview: {
      local_date: bounds.localDate,
      today_views: Number(overviewRow.today_views || 0),
      today_visitors: Number(overviewRow.today_visitors || 0),
      yesterday_visitors: Number(overviewRow.yesterday_visitors || 0),
      month_views: Number(overviewRow.month_views || 0)
    }
  });
}));
app.get('/api/admin/traffic/export', requireAdmin, asyncRoute(async (req, res) => {
  const days = trafficDays(req.query.days || 180);
  const bounds = wibTrafficBounds(days);
  const [[trafficRows], [activityRows]] = await Promise.all([
    pool.query(
      `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS day,
              page_path AS path, COUNT(*) AS views,
              COUNT(DISTINCT visitor_id) AS visitors
       FROM traffic_page_views
       WHERE created_at >= ?
       GROUP BY day, page_path ORDER BY day DESC, views DESC`,
      [bounds.rangeStart]
    ),
    pool.query(
      `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d %H:%i:%s') AS time,
              actor, action, detail, outcome
       FROM admin_activity
       WHERE created_at >= ?
       ORDER BY created_at DESC, id DESC`,
      [bounds.rangeStart]
    )
  ]);
  const rows = [
    ['Waktu', 'Jenis log', 'Aktivitas/halaman', 'Ringkasan', 'Hasil', 'Pengunjung unik', 'Tampilan halaman'],
    ...trafficRows.map((row) => [row.day, 'Trafik web', row.path, '', '', Number(row.visitors || 0), Number(row.views || 0)]),
    ...activityRows.map((row) => [row.time, row.actor, row.action, row.detail, row.outcome, '', ''])
  ];
  const csv = '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="log-bakesbangpol-${days}-hari.csv"`,
    'Cache-Control': 'no-store'
  }).send(csv);
}));
app.post('/api/traffic', asyncRoute(async (req, res) => {
  const origin = req.get('Origin');
  if (origin) {
    let originHost;
    try { originHost = new URL(origin).host; }
    catch { throw httpError('Asal permintaan tidak diizinkan.', 403); }
    if (originHost !== req.get('host')) throw httpError('Asal permintaan tidak diizinkan.', 403);
  }
  const visitorId = typeof req.body?.visitorId === 'string' ? req.body.visitorId : '';
  const pagePath = typeof req.body?.path === 'string' ? req.body.path : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId) ||
      !TRACKED_PUBLIC_PAGES.has(pagePath)) {
    throw httpError('Data kunjungan tidak valid.', 400);
  }
  const now = Date.now();
  let bucket = trafficBuckets.get(req.ip);
  if (!bucket && trafficBuckets.size >= 10000) {
    for (const [ip, value] of trafficBuckets) {
      if (value.resetAt <= now) trafficBuckets.delete(ip);
    }
    if (trafficBuckets.size >= 10000) {
      return res.status(429).json({ error: 'Batas pencatatan kunjungan tercapai.' });
    }
  }
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + 60 * 1000 };
    trafficBuckets.set(req.ip, bucket);
  }
  if (bucket.count >= 60) return res.status(429).json({ error: 'Batas pencatatan kunjungan tercapai.' });
  bucket.count++;
  if (trafficBuckets.size > 10000) {
    for (const [ip, value] of trafficBuckets) {
      if (value.resetAt <= now) trafficBuckets.delete(ip);
    }
  }
  await recordPageView(visitorId, pagePath);
  res.status(202).json({ ok: true });
}));
app.get('/api/site-settings', asyncRoute(async (req, res) => {
  const { 'site-settings': saved } = await readState(['site-settings']);
  const settings = publicSiteSettings(saved);
  res.set('Cache-Control', 'no-store');
  res.json(settings);
}));
app.get('/api/admin/site-settings', requireAdmin, asyncRoute(async (req, res) => {
  const { 'site-settings': saved } = await readState(['site-settings']);
  res.json(publicSiteSettings(saved));
}));
app.put('/api/admin/site-settings', requireAdmin, asyncRoute(async (req, res) => {
  const { settings, errors } = validateSiteSettings(req.body || {});
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  await updateState(['site-settings'], (state) => {
    state['site-settings'] = settings;
  });
  res.json(settings);
}));

app.get('/api/admin/struktur', requireAdmin, asyncRoute(async (req, res) => {
  const { struktur } = await readState(['struktur']);
  if (!validStructure(struktur)) throw httpError('Data struktur organisasi tidak valid.', 503);
  res.json(struktur);
}));
app.post('/api/admin/struktur', requireAdmin, uploadStructurePhoto, asyncRoute(async (req, res) => {
  const { struktur: current } = await readState(['struktur']);
  if (!validStructure(current)) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    throw httpError('Data struktur organisasi tidak valid.', 503);
  }
  const { member: fields, errors } = validateStructureMember(req.body || {}, current.sections);
  if (errors.length) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    return res.status(400).json({ error: errors.join(' ') });
  }
  const member = {
    id: crypto.randomBytes(12).toString('hex'),
    ...fields,
    photo: req.file ? '/uploads/' + req.file.filename : '',
    order: current.members.filter((person) => person.sectionId === fields.sectionId)
      .reduce((max, person) => Math.max(max, person.order), 0) + 1
  };
  try {
    await updateState(['struktur'], (state) => {
      if (!validStructure(state.struktur)) throw httpError('Data struktur organisasi tidak valid.', 503);
      if (!state.struktur.sections.some((section) => section.id === fields.sectionId)) {
        throw httpError('Bagian struktur tidak ditemukan.', 400);
      }
      state.struktur.members.push(member);
    });
  } catch (error) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    throw error;
  }
  res.status(201).json(member);
}));
app.put('/api/admin/struktur/:id', requireAdmin, uploadStructurePhoto, asyncRoute(async (req, res) => {
  const { struktur: current } = await readState(['struktur']);
  if (!validStructure(current)) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    throw httpError('Data struktur organisasi tidak valid.', 503);
  }
  const { member: fields, errors } = validateStructureMember(req.body || {}, current.sections);
  if (errors.length) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    return res.status(400).json({ error: errors.join(' ') });
  }
  if (req.body.removePhoto === 'true' && req.file) {
    removeUpload('/uploads/' + req.file.filename);
    return res.status(400).json({ error: 'Pilih foto baru atau hapus foto lama, bukan keduanya.' });
  }
  let previousPhoto = '';
  let updated;
  try {
    updated = await updateState(['struktur'], (state) => {
      if (!validStructure(state.struktur)) throw httpError('Data struktur organisasi tidak valid.', 503);
      const person = state.struktur.members.find((item) => item.id === req.params.id);
      if (!person) throw httpError('Anggota struktur tidak ditemukan.', 404);
      previousPhoto = person.photo;
      const nextOrder = person.sectionId === fields.sectionId
        ? person.order
        : state.struktur.members.filter((item) => item.sectionId === fields.sectionId)
          .reduce((max, item) => Math.max(max, item.order), 0) + 1;
      Object.assign(person, fields, {
        photo: req.file ? '/uploads/' + req.file.filename : req.body.removePhoto === 'true' ? '' : person.photo,
        order: nextOrder
      });
      return { ...person };
    });
  } catch (error) {
    if (req.file) removeUpload('/uploads/' + req.file.filename);
    throw error;
  }
  if (previousPhoto && previousPhoto !== updated.photo) {
    const { struktur } = await readState(['struktur']);
    if (!struktur.members.some((person) => person.photo === previousPhoto)) removeUpload(previousPhoto);
  }
  res.json(updated);
}));
app.delete('/api/admin/struktur/:id', requireAdmin, asyncRoute(async (req, res) => {
  const removed = await updateState(['struktur'], (state) => {
    if (!validStructure(state.struktur)) throw httpError('Data struktur organisasi tidak valid.', 503);
    const index = state.struktur.members.findIndex((person) => person.id === req.params.id);
    if (index < 0) throw httpError('Anggota struktur tidak ditemukan.', 404);
    return state.struktur.members.splice(index, 1)[0];
  });
  if (removed.photo) {
    const { struktur } = await readState(['struktur']);
    if (!struktur.members.some((person) => person.photo === removed.photo)) removeUpload(removed.photo);
  }
  res.json({ ok: true });
}));

// Publik: daftar & detail berita
app.get('/api/kategori', (req, res) => res.json(KATEGORI));

app.get('/api/struktur', asyncRoute(async (req, res) => {
  const { struktur } = await readState(['struktur']);
  if (!validStructure(struktur)) throw httpError('Data struktur organisasi tidak valid.', 503);
  res.set('Cache-Control', 'no-store');
  res.json(struktur);
}));

app.get('/api/dokumentasi', asyncRoute(async (req, res) => {
  const kategori = String(req.query.kategori || '');
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  let items = (await readState(['dokumentasi'])).dokumentasi.slice().sort(sortDesc);
  if (kategori) items = items.filter((item) => item.kategori === kategori);
  const total = items.length;
  const pages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
  res.set('Cache-Control', 'no-store');
  res.json({ items: items.slice((page - 1) * limit, page * limit), total, page, pages });
}));

app.get('/api/berita', asyncRoute(async (req, res) => {
  const kategori = String(req.query.kategori || '');
  const q = String(req.query.q || '').trim().toLowerCase();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 9, 1), 50);
  let items = (await readState(['berita'])).berita.sort(sortDesc);
  if (kategori) items = items.filter((b) => b.kategori === kategori);
  if (q) items = items.filter((b) => (b.judul + ' ' + b.isi).toLowerCase().includes(q));
  const total = items.length;
  const pages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
  res.json({ items: items.slice((page - 1) * limit, page * limit).map(toListItem), total, page, pages });
}));

app.get('/api/berita/:id', asyncRoute(async (req, res) => {
  const b = (await readState(['berita'])).berita.find((x) => x.id === req.params.id);
  if (!b) return res.status(404).json({ error: 'Berita tidak ditemukan.' });
  res.json(b);
}));

app.get('/api/berita/:id/komentar', asyncRoute(async (req, res) => {
  const newsId = req.params.id;
  const { berita, komentar: data } = await readState(['berita', 'komentar']);
  if (!berita.some((item) => item.id === newsId)) {
    return res.status(404).json({ error: 'Berita tidak ditemukan.' });
  }
  const visitor = visitorKey(req, res);
  const comments = data.comments
    .filter((item) => item.beritaId === newsId && isPublishedComment(data, item))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((item) => {
      const reactions = data.reactions.filter((reaction) => reaction.commentId === item.id);
      const mine = reactions.find((reaction) => reaction.visitor === visitor);
      return {
        id: item.id, parentId: item.parentId, nama: item.nama, isi: item.isi,
        createdAt: item.createdAt,
        suka: reactions.filter((reaction) => reaction.value === 'suka').length,
        tidakSuka: reactions.filter((reaction) => reaction.value === 'tidak-suka').length,
        reaksiSaya: mine ? mine.value : ''
      };
    });
  res.json({ items: comments, total: comments.length });
}));

app.post('/api/berita/:id/komentar', asyncRoute(async (req, res) => {
  const newsId = req.params.id;
  const { berita } = await readState(['berita']);
  if (!berita.some((news) => news.id === newsId)) {
    return res.status(404).json({ error: 'Berita tidak ditemukan.' });
  }
  if (!consumeLimit(commentLimits, req.ip, 5, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Terlalu banyak komentar. Silakan coba lagi nanti.' });
  }
  const nama = String((req.body && req.body.nama) || '').trim();
  const isi = String((req.body && req.body.isi) || '').trim();
  const parentId = String((req.body && req.body.parentId) || '').trim();
  if (nama.length < 2 || nama.length > 60) {
    return res.status(400).json({ error: 'Nama harus terdiri dari 2 sampai 60 karakter.' });
  }
  if (isi.length < 2 || isi.length > 1000) {
    return res.status(400).json({ error: 'Komentar harus terdiri dari 2 sampai 1.000 karakter.' });
  }
  const submittedAt = new Date().toISOString();
  const item = {
    id: crypto.randomBytes(12).toString('hex'), beritaId: newsId,
    parentId: parentId || null, nama, isi, status: 'pending',
    createdAt: submittedAt, ipAddress: req.ip, ipCapturedAt: submittedAt
  };
  await updateState(['berita', 'komentar'], (state) => {
    if (!state.berita.some((news) => news.id === newsId)) {
      throw httpError('Berita tidak ditemukan.', 404);
    }
    if (parentId) {
      let parent = findComment(state.komentar, parentId);
      if (!parent || parent.beritaId !== newsId || !isPublishedComment(state.komentar, parent)) {
        throw httpError('Komentar yang dibalas tidak ditemukan.', 400);
      }
      let depth = 1;
      while (parent.parentId) {
        depth++;
        parent = findComment(state.komentar, parent.parentId);
        if (!parent || depth > 4) throw httpError('Rangkaian balasan tidak valid.', 400);
      }
      if (depth >= 4) throw httpError('Balasan sudah mencapai batas kedalaman.', 400);
    }
    state.komentar.comments.push(item);
  });
  res.status(201).json({ ok: true, id: item.id });
}));

app.post('/api/komentar/:id/reaksi', asyncRoute(async (req, res) => {
  const initialState = await readState(['berita', 'komentar']);
  const initialItem = findComment(initialState.komentar, req.params.id);
  if (!initialItem || !isPublishedComment(initialState.komentar, initialItem) ||
    !initialState.berita.some((news) => news.id === initialItem.beritaId)) {
    return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
  }
  const value = String((req.body && req.body.reaksi) || '');
  if (!['suka', 'tidak-suka'].includes(value)) {
    return res.status(400).json({ error: 'Reaksi tidak valid.' });
  }
  if (!consumeLimit(reactionLimits, req.ip, 60, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Terlalu banyak reaksi. Silakan coba lagi nanti.' });
  }
  const visitor = visitorKey(req, res);
  await updateState(['berita', 'komentar'], (state) => {
    const item = findComment(state.komentar, req.params.id);
    if (!item || !isPublishedComment(state.komentar, item) ||
      !state.berita.some((news) => news.id === item.beritaId)) {
      throw httpError('Komentar tidak ditemukan.', 404);
    }
    const index = state.komentar.reactions.findIndex((reaction) =>
      reaction.commentId === item.id && reaction.visitor === visitor);
    if (index >= 0 && state.komentar.reactions[index].value === value) {
      state.komentar.reactions.splice(index, 1);
    } else if (index >= 0) {
      state.komentar.reactions[index].value = value;
    } else {
      state.komentar.reactions.push({ commentId: item.id, visitor, value });
    }
  });
  res.json({ ok: true });
}));

app.post('/api/komentar/:id/laporan', asyncRoute(async (req, res) => {
  const initialState = await readState(['berita', 'komentar']);
  const initialItem = findComment(initialState.komentar, req.params.id);
  if (!initialItem || !isPublishedComment(initialState.komentar, initialItem) ||
    !initialState.berita.some((news) => news.id === initialItem.beritaId)) {
    return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
  }
  if (!consumeLimit(reportLimits, req.ip, 10, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Terlalu banyak laporan. Silakan coba lagi nanti.' });
  }
  const reason = String((req.body && req.body.alasan) || '');
  const detail = String((req.body && req.body.detail) || '').trim();
  if (!['Spam', 'Tidak pantas', 'Informasi keliru', 'Lainnya'].includes(reason)) {
    return res.status(400).json({ error: 'Pilih alasan laporan yang tersedia.' });
  }
  if (detail.length > 300) {
    return res.status(400).json({ error: 'Keterangan laporan maksimal 300 karakter.' });
  }
  const visitor = visitorKey(req, res);
  await updateState(['berita', 'komentar'], (state) => {
    const item = findComment(state.komentar, req.params.id);
    if (!item || !isPublishedComment(state.komentar, item) ||
      !state.berita.some((news) => news.id === item.beritaId)) {
      throw httpError('Komentar tidak ditemukan.', 404);
    }
    if (state.komentar.reports.some((report) =>
      report.commentId === item.id && report.visitor === visitor)) {
      throw httpError('Anda sudah melaporkan komentar ini.', 409);
    }
    state.komentar.reports.push({
      id: crypto.randomBytes(12).toString('hex'), commentId: item.id,
      beritaId: item.beritaId, visitor, alasan: reason, detail,
      status: 'baru', createdAt: new Date().toISOString()
    });
  });
  res.status(201).json({ ok: true });
}));

app.get('/api/admin/komentar', requireAdmin, asyncRoute(async (req, res) => {
  const status = String(req.query.status || 'pending');
  if (!['all', 'pending', 'approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Filter status komentar tidak valid.' });
  }
  const { berita, komentar: data } = await readState(['berita', 'komentar']);
  const news = new Map(berita.map((item) => [item.id, item.judul]));
  const reportsByComment = new Map();
  data.reports.filter((report) => report.status === 'baru').forEach((report) => {
    reportsByComment.set(report.commentId, (reportsByComment.get(report.commentId) || 0) + 1);
  });
  const ipCutoff = Date.now() - COMMENT_IP_RETENTION_MS;
  const items = data.comments.filter((item) => !item.deletedAt).map((item) => ({
    id: item.id, beritaId: item.beritaId, judulBerita: news.get(item.beritaId) || 'Berita dihapus',
    parentId: item.parentId, nama: item.nama, isi: item.isi, createdAt: item.createdAt,
    ipAddress: item.ipAddress && Date.parse(item.ipCapturedAt || '') > ipCutoff ? item.ipAddress : '',
    status: item.status || 'approved',
    laporanBaru: reportsByComment.get(item.id) || 0
  })).filter((item) => status === 'all' || item.status === status)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ items });
}));

app.patch('/api/admin/komentar/:id', requireAdmin, asyncRoute(async (req, res) => {
  const { komentar } = await readState(['komentar']);
  if (!findComment(komentar, req.params.id)) {
    return res.status(404).json({ error: 'Komentar tidak ditemukan.' });
  }
  const status = String((req.body && req.body.status) || '');
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status moderasi tidak valid.' });
  }
  const affected = await updateState(['komentar'], (state) => {
    const data = state.komentar;
    const item = findComment(data, req.params.id);
    if (!item) throw httpError('Komentar tidak ditemukan.', 404);
    if (status === 'approved' && item.parentId) {
      const parent = findComment(data, item.parentId);
      if (!parent || !isPublishedComment(data, parent)) {
        throw httpError('Setujui komentar induk sebelum menyetujui balasannya.', 409);
      }
    }
    const ids = new Set([item.id]);
    if (status === 'rejected') {
      let changed = true;
      while (changed) {
        changed = false;
        data.comments.forEach((comment) => {
          if (comment.parentId && ids.has(comment.parentId) && !ids.has(comment.id)) {
            ids.add(comment.id);
            changed = true;
          }
        });
      }
    }
    const reviewedAt = new Date().toISOString();
    data.comments.forEach((comment) => {
      if (ids.has(comment.id)) {
        comment.status = status;
        comment.reviewedAt = reviewedAt;
      }
    });
    return ids.size;
  });
  res.json({ ok: true, affected });
}));

app.get('/api/admin/laporan-komentar', requireAdmin, asyncRoute(async (req, res) => {
  const { berita, komentar: data } = await readState(['berita', 'komentar']);
  const news = new Map(berita.map((item) => [item.id, item.judul]));
  const comments = new Map(data.comments.map((item) => [item.id, item]));
  const items = data.reports.map((report) => {
    const comment = comments.get(report.commentId);
    return {
      ...report, judulBerita: news.get(report.beritaId) || 'Berita dihapus',
      namaKomentar: comment ? comment.nama : '[Komentar tidak tersedia]',
      isiKomentar: comment ? comment.isi : ''
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ items });
}));

app.patch('/api/admin/laporan-komentar/:id', requireAdmin, asyncRoute(async (req, res) => {
  await updateState(['komentar'], (state) => {
    const report = state.komentar.reports.find((item) => item.id === req.params.id);
    if (!report) throw httpError('Laporan tidak ditemukan.', 404);
    report.status = 'ditinjau';
    report.reviewedAt = new Date().toISOString();
  });
  res.json({ ok: true });
}));

app.delete('/api/admin/laporan-komentar/:id', requireAdmin, asyncRoute(async (req, res) => {
  await updateState(['komentar'], (state) => {
    const reports = state.komentar.reports.filter((item) => item.id !== req.params.id);
    if (reports.length === state.komentar.reports.length) throw httpError('Laporan tidak ditemukan.', 404);
    state.komentar.reports = reports;
  });
  res.json({ ok: true });
}));

app.delete('/api/admin/komentar/:id', requireAdmin, asyncRoute(async (req, res) => {
  const deleted = await updateState(['komentar'], (state) => {
    const data = state.komentar;
    const target = findComment(data, req.params.id);
    if (!target) throw httpError('Komentar tidak ditemukan.', 404);
    const deletedAt = new Date().toISOString();
    const ids = new Set([target.id]);
    let changed = true;
    while (changed) {
      changed = false;
      data.comments.forEach((item) => {
        if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
          ids.add(item.id);
          changed = true;
        }
      });
    }
    data.comments.forEach((item) => {
      if (ids.has(item.id)) item.deletedAt = deletedAt;
    });
    data.reactions = data.reactions.filter((reaction) => !ids.has(reaction.commentId));
    return ids.size;
  });
  res.json({ ok: true, deleted });
}));

// Admin: tambah, ubah, hapus berita
app.post('/api/berita', requireAdmin, uploadImage, asyncRoute(async (req, res) => {
  const v = validate(req.body);
  if (v.errors.length) {
    discardUploads(req);
    return res.status(400).json({ error: v.errors.join(' ') });
  }
  const cover = coverFile(req);
  const item = {
    id: Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
    judul: v.judul, kategori: v.kategori, tanggal: v.tanggal, isi: v.isi,
    gambar: cover ? '/uploads/' + cover.filename : '',
    galeri: galleryFiles(req).map((f) => '/uploads/' + f.filename),
    createdAt: new Date().toISOString()
  };
  try {
    await updateState(['berita'], (state) => state.berita.push(item));
  } catch (error) {
    discardUploads(req);
    throw error;
  }
  res.status(201).json(item);
}));

app.put('/api/berita/:id', requireAdmin, uploadImage, asyncRoute(async (req, res) => {
  const { berita } = await readState(['berita']);
  if (!berita.some((item) => item.id === req.params.id)) {
    discardUploads(req);
    return res.status(404).json({ error: 'Berita tidak ditemukan.' });
  }
  const v = validate(req.body);
  if (v.errors.length) {
    discardUploads(req);
    return res.status(400).json({ error: v.errors.join(' ') });
  }
  const oldUploads = [];
  let updated;
  try {
    updated = await updateState(['berita'], (state) => {
      const idx = state.berita.findIndex((item) => item.id === req.params.id);
      if (idx === -1) throw httpError('Berita tidak ditemukan.', 404);
      const old = state.berita[idx];
      const oldGaleri = old.galeri || [];
      const hapus = [].concat(req.body.hapus_galeri || []).filter((item) => oldGaleri.includes(item));
      const sisa = oldGaleri.filter((item) => !hapus.includes(item));
      const baru = galleryFiles(req).map((file) => '/uploads/' + file.filename);
      if (sisa.length + baru.length > MAX_GALERI) {
        throw httpError(`Maksimal ${MAX_GALERI} foto galeri per berita.`, 400);
      }
      const removedGallery = oldGaleri.filter((item) => !sisa.includes(item));
      let gambar = old.gambar;
      const cover = coverFile(req);
      if (cover) {
        if (old.gambar) oldUploads.push(old.gambar);
        gambar = '/uploads/' + cover.filename;
      } else if (req.body.hapus_gambar === 'on') {
        if (old.gambar) oldUploads.push(old.gambar);
        gambar = '';
      }
      oldUploads.push(...removedGallery);
      state.berita[idx] = {
        ...old,
        judul: v.judul,
        kategori: v.kategori,
        tanggal: v.tanggal,
        isi: v.isi,
        gambar,
        galeri: [...sisa, ...baru]
      };
      return state.berita[idx];
    });
  } catch (error) {
    discardUploads(req);
    throw error;
  }
  oldUploads.forEach(removeUpload);
  res.json(updated);
}));

app.delete('/api/berita/:id', requireAdmin, asyncRoute(async (req, res) => {
  const removed = await updateState(['berita', 'komentar'], (state) => {
    const index = state.berita.findIndex((item) => item.id === req.params.id);
    if (index < 0) throw httpError('Berita tidak ditemukan.', 404);
    const [item] = state.berita.splice(index, 1);
    const commentIds = new Set(state.komentar.comments
      .filter((comment) => comment.beritaId === req.params.id).map((comment) => comment.id));
    state.komentar.comments = state.komentar.comments.filter((comment) => comment.beritaId !== req.params.id);
    state.komentar.reactions = state.komentar.reactions.filter((reaction) => !commentIds.has(reaction.commentId));
    state.komentar.reports = state.komentar.reports.filter((report) => report.beritaId !== req.params.id);
    return item;
  });
  removeUpload(removed.gambar);
  (removed.galeri || []).forEach(removeUpload);
  res.json({ ok: true });
}));

app.get('/api/admin/dokumentasi', requireAdmin, asyncRoute(async (req, res) => {
  const items = (await readState(['dokumentasi'])).dokumentasi.slice().sort(sortDesc);
  res.json({ items, total: items.length });
}));

app.post('/api/admin/dokumentasi', requireAdmin, uploadDocumentationImages, asyncRoute(async (req, res) => {
  const { dokumentasi, errors } = validateDocumentation(req.body || {});
  if (errors.length) {
    discardDocumentationUploads(req);
    return res.status(400).json({ error: errors.join(' ') });
  }
  const gambar = req.files.map((file) => '/uploads/' + file.filename);
  const item = {
    id: crypto.randomBytes(12).toString('hex'),
    ...dokumentasi,
    gambar: gambar[0],
    galeri: gambar.slice(1),
    createdAt: new Date().toISOString()
  };
  try {
    await updateState(['dokumentasi'], (state) => state.dokumentasi.push(item));
  } catch (error) {
    gambar.forEach(removeUpload);
    throw error;
  }
  res.status(201).json(item);
}));

app.delete('/api/admin/dokumentasi/:id', requireAdmin, asyncRoute(async (req, res) => {
  const removed = await updateState(['dokumentasi'], (state) => {
    const index = state.dokumentasi.findIndex((item) => item.id === req.params.id);
    if (index < 0) throw httpError('Dokumentasi tidak ditemukan.', 404);
    return state.dokumentasi.splice(index, 1)[0];
  });
  const { berita, dokumentasi } = await readState(['berita', 'dokumentasi']);
  const usedPhotos = new Set(dokumentasi.flatMap((item) => [item.gambar, ...(item.galeri || [])]));
  berita.forEach((item) => {
    if (item.gambar) usedPhotos.add(item.gambar);
    (item.galeri || []).forEach((image) => usedPhotos.add(image));
  });
  [removed.gambar, ...(removed.galeri || [])]
    .filter((image) => image && !usedPhotos.has(image))
    .forEach(removeUpload);
  res.json({ ok: true });
}));

// Readiness probe: exposes only availability, never connection details.
app.get('/healthz', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Tidak ditemukan.' }));

function getSiteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  const host = String(req.get('host') || '');
  const safeHost = /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? host : `localhost:${PORT}`;
  return `${req.protocol === 'https' ? 'https' : 'http'}://${safeHost}`;
}

function escapeHtml(unsafe) {
  return String(unsafe || '').replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
    }
  });
}

// --- SEO: Robots.txt ---
app.get('/robots.txt', (req, res) => {
  const siteUrl = getSiteUrl(req);
  res.type('text/plain; charset=utf-8');
  res.send(
`User-agent: *
Allow: /
Disallow: /api/
Disallow: /api
Disallow: /admin/
Disallow: /admin

Sitemap: ${siteUrl}/sitemap.xml
`
  );
});

// --- SEO: Dynamic XML Sitemap ---
app.get('/sitemap.xml', asyncRoute(async (req, res) => {
  const siteUrl = getSiteUrl(req);
  const { berita } = await readState(['berita']);
  const nowIso = new Date().toISOString().split('T')[0];

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';

  xml += `  <url>\n    <loc>${siteUrl}/</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
  xml += `  <url>\n    <loc>${siteUrl}/berita.html</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
  xml += `  <url>\n    <loc>${siteUrl}/aspirasi.html</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
  xml += `  <url>\n    <loc>${siteUrl}/kebijakan.html</loc>\n    <lastmod>${nowIso}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>\n`;

  if (Array.isArray(berita)) {
    for (const b of berita) {
      if (!b || !b.id) continue;
      const bDate = b.createdAt ? b.createdAt.split('T')[0] : (b.tanggal || nowIso);
      xml += `  <url>\n    <loc>${siteUrl}/berita-detail.html?id=${encodeURIComponent(b.id)}</loc>\n    <lastmod>${bDate}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    }
  }

  xml += '</urlset>';

  res.type('application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(xml);
}));

// --- SEO: Server-Side Meta & Pre-rendering for News Articles ---
app.get(['/berita-detail.html', '/berita-detail', '/berita/:id'], asyncRoute(async (req, res, next) => {
  const id = req.query.id || req.params.id;
  if (!id) {
    return next();
  }
  const { berita } = await readState(['berita']);
  const b = Array.isArray(berita) ? berita.find((item) => item.id === id) : null;
  if (!b) {
    res.status(404);
    return res.sendFile(path.join(PUBLIC_DIR, '404.html'));
  }

  const siteUrl = getSiteUrl(req);
  const articleUrl = `${siteUrl}/berita-detail.html?id=${encodeURIComponent(b.id)}`;
  const title = `${escapeHtml(b.judul)} | Bakesbangpol Kabupaten Ponorogo`;
  const cleanIsi = String(b.isi || '').replace(/\r?\n+/g, ' ').trim();
  const rawDesc = cleanIsi.slice(0, 160) + (cleanIsi.length > 160 ? '...' : '');
  const description = escapeHtml(rawDesc);
  const imageUrl = b.gambar
    ? (b.gambar.startsWith('http') ? b.gambar : `${siteUrl}${b.gambar}`)
    : `${siteUrl}/assets/img/kantor.jpg`;
  const publishedDate = b.createdAt || `${b.tanggal}T00:00:00.000Z`;

  const schemaJson = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "NewsArticle",
        "@id": `${articleUrl}#article`,
        "isPartOf": {
          "@type": "WebPage",
          "@id": articleUrl,
          "name": b.judul,
          "url": articleUrl
        },
        "headline": b.judul,
        "description": rawDesc,
        "image": [imageUrl],
        "datePublished": publishedDate,
        "dateModified": publishedDate,
        "articleSection": b.kategori || "Pemerintahan",
        "inLanguage": "id-ID",
        "author": {
          "@type": "Organization",
          "name": "Bakesbangpol Kabupaten Ponorogo",
          "url": siteUrl
        },
        "publisher": {
          "@type": "GovernmentOrganization",
          "name": "Badan Kesatuan Bangsa dan Politik Kabupaten Ponorogo",
          "url": siteUrl,
          "logo": {
            "@type": "ImageObject",
            "url": `${siteUrl}/assets/img/logo.png`
          }
        },
        "mainEntityOfPage": {
          "@type": "WebPage",
          "@id": articleUrl
        }
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${articleUrl}#breadcrumb`,
        "itemListElement": [
          {
            "@type": "ListItem",
            "position": 1,
            "name": "Beranda",
            "item": `${siteUrl}/`
          },
          {
            "@type": "ListItem",
            "position": 2,
            "name": "Berita",
            "item": `${siteUrl}/berita.html`
          },
          {
            "@type": "ListItem",
            "position": 3,
            "name": b.judul,
            "item": articleUrl
          }
        ]
      }
    ]
  });

  const seoTags = `
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <meta name="keywords" content="${escapeHtml(b.kategori)}, bakesbangpol ponorogo, berita ponorogo, ${escapeHtml(b.judul)}" />
  <meta name="author" content="Badan Kesatuan Bangsa dan Politik Kabupaten Ponorogo" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
  <link rel="canonical" href="${articleUrl}" />
  <link rel="icon" type="image/png" href="/assets/img/logo.png" />
  <link rel="apple-touch-icon" href="/assets/img/logo.png" />
  <meta name="theme-color" content="#0284c7" />

  <!-- Open Graph / Facebook / WhatsApp -->
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="id_ID" />
  <meta property="og:site_name" content="BAKESBANGPOL Kabupaten Ponorogo" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${articleUrl}" />
  <meta property="og:image" content="${imageUrl}" />
  <meta property="article:published_time" content="${publishedDate}" />
  <meta property="article:section" content="${escapeHtml(b.kategori || '')}" />

  <!-- Twitter Cards -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${imageUrl}" />

  <!-- Schema.org JSON-LD -->
  <script type="application/ld+json">${schemaJson.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}</script>
`;

  // Server-rendered initial content for search bots
  const paragraf = escapeHtml(b.isi).split(/\r?\n{2,}/)
    .map((p) => `<p class="mb-5">${p.replace(/\r?\n/g, '<br>')}</p>`).join('');
  const wordCount = String(b.isi || '').trim().split(/\s+/).filter(Boolean).length;
  const readTimeLabel = `${Math.max(1, Math.ceil(wordCount / 190))} menit baca`;
  const prerenderedArticle = `
    <article id="artikel" class="min-w-0 lg:col-span-2">
      <header class="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" class="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
          <a href="/" class="hover:text-primary-dark">Beranda</a>
          <span aria-hidden="true">&rsaquo;</span>
          <a href="/berita.html" class="hover:text-primary-dark">Berita</a>
          <span aria-hidden="true">&rsaquo;</span>
          <a href="/berita.html?kategori=${encodeURIComponent(b.kategori || '')}" class="text-primary-dark hover:underline">${escapeHtml(b.kategori)}</a>
        </nav>
        <p class="inline-flex rounded-full bg-sky-100 px-3 py-1 text-sm font-semibold text-primary-dark">${escapeHtml(b.kategori)}</p>
        <h1 class="mt-4 text-3xl font-bold leading-[1.15] tracking-tight text-ink sm:text-4xl md:text-5xl">${escapeHtml(b.judul)}</h1>
        <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5">
          <p class="flex items-center gap-2 text-sm text-slate-500"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg><time datetime="${escapeHtml(b.tanggal)}">${escapeHtml(b.tanggal)}</time> <span aria-hidden="true">&middot;</span> <span>${readTimeLabel}</span></p>
          <div><button id="bagikan-berita" type="button" class="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-primary-dark transition hover:border-sky-300 hover:bg-sky-50"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4.4m-6.8 7 6.8 4.3"/></svg>Bagikan / Salin</button><span id="bagikan-status" class="ml-2 text-xs font-semibold text-emerald-700" role="status"></span></div>
        </div>
      </header>
      ${b.gambar ? `<img src="${escapeHtml(b.gambar)}" alt="${escapeHtml(b.judul)}" class="mt-7 max-h-[34rem] w-full rounded-2xl border border-slate-200 bg-slate-100 object-cover shadow-sm">` : ''}
      <div class="mx-auto mt-8 max-w-3xl text-base leading-8 text-slate-700 sm:text-lg sm:leading-9">${paragraf}</div>
      ${(b.galeri && b.galeri.length) ? `
        <section class="mx-auto mt-10 max-w-4xl border-t border-slate-200 pt-8">
        <h2 class="text-xl font-bold text-ink">Galeri foto kegiatan</h2>
        <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          ${b.galeri.map((src, i) => `<button type="button" data-photo-index="${(b.gambar ? 1 : 0) + i}" class="overflow-hidden rounded-xl border border-slate-200"><img src="${escapeHtml(src)}" alt="Foto ${i + 1} dari berita ${escapeHtml(b.judul)}" loading="lazy" class="h-40 w-full object-cover transition hover:scale-105"></button>`).join('')}
        </div></section>` : ''}
    </article>
  `;

  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'berita-detail.html'), 'utf8');

  // Replace <head> with complete article-specific SEO tags
  html = html.replace(/<head>[\s\S]*?<\/head>/i, `<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${seoTags}\n  <link rel="stylesheet" href="/css/output.css" />\n</head>`);

  // Replace empty article container with prerendered content
  html = html.replace(/<article id="artikel".*?<\/article>/s, prerenderedArticle.trim());

  res.type('text/html; charset=utf-8');
  res.send(html);
}));
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (filePath.startsWith(UPLOAD_DIR + path.sep)) {
      res.set('Content-Security-Policy', "default-src 'none'; sandbox");
      res.set('X-Content-Type-Options', 'nosniff');
    }
  }
}));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));
app.use((error, req, res, next) => {
  console.error(`[HTTP ${req.method} ${req.path}] ${error.message}`);
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  res.status(status).json({
    error: status === 503 ? error.message : status < 500 ? error.message : 'Terjadi kesalahan internal. Coba lagi nanti.'
  });
});

async function purgeExpiredCommentIps() {
  const cutoff = Date.now() - COMMENT_IP_RETENTION_MS;
  const deletedCutoff = Date.now() - DELETED_COMMENT_RETENTION_MS;
  await updateState(['komentar'], (state) => {
    const data = state.komentar;
    data.comments.forEach((comment) => {
      const capturedAt = Date.parse(comment.ipCapturedAt || '');
      if (comment.ipAddress && (!Number.isFinite(capturedAt) || capturedAt <= cutoff)) {
        delete comment.ipAddress;
        delete comment.ipCapturedAt;
      }
    });
    const stale = new Set(data.comments.filter((comment) => {
      const marker = Date.parse(comment.deletedAt || (comment.status === 'rejected' ? comment.reviewedAt : '') || '');
      return Number.isFinite(marker) && marker <= deletedCutoff;
    }).map((comment) => comment.id));
    if (stale.size) {
      data.comments = data.comments.filter((comment) => !stale.has(comment.id));
      data.reactions = data.reactions.filter((reaction) => !stale.has(reaction.commentId));
      data.reports = data.reports.filter((report) => !stale.has(report.commentId));
    }
  });
}
async function purgeExpiredOtpChallenges() {
  await pool.query('DELETE FROM admin_otp_challenges WHERE expires_at < ?', [new Date(Date.now() - 24 * 60 * 60 * 1000)]);
}

async function start() {
  await verifyState();
  await Promise.all([
    pool.query('DELETE FROM traffic_page_views WHERE created_at < NOW() - INTERVAL 180 DAY'),
    pool.query('DELETE FROM admin_activity WHERE created_at < NOW() - INTERVAL 180 DAY'),
    purgeExpiredOtpChallenges(),
    purgeExpiredCommentIps()
  ]);
  const trafficCleanupTimer = setInterval(() => {
    Promise.all([
      pool.query('DELETE FROM traffic_page_views WHERE created_at < NOW() - INTERVAL 180 DAY'),
      pool.query('DELETE FROM admin_activity WHERE created_at < NOW() - INTERVAL 180 DAY'),
      purgeExpiredOtpChallenges()
    ])
      .catch((error) => console.error(`[Traffic] Gagal membersihkan data kedaluwarsa: ${error.message}`));
  }, 24 * 60 * 60 * 1000);
  trafficCleanupTimer.unref();
  const commentIpCleanupTimer = setInterval(() => {
    purgeExpiredCommentIps()
      .catch((error) => console.error(`[Komentar] Gagal menghapus IP kedaluwarsa: ${error.message}`));
  }, 24 * 60 * 60 * 1000);
  commentIpCleanupTimer.unref();
  app.listen(PORT, () => console.log(`Website listening on port ${PORT} (admin: /admin/)`));
}

start().catch((error) => {
  const nestedErrors = error && Array.isArray(error.errors)
    ? error.errors.map((nested) => `${nested.code || nested.name || 'error'}: ${nested.message || String(nested)}`).join(' | ')
    : '';
  const diagnostic = nestedErrors || (error && (error.stack || error.message) ? (error.stack || error.message) : String(error));
  console.error(`[Startup] ${diagnostic || 'Penyebab tidak diketahui.'}`);
  pool.end().catch((closeError) => {
    console.error(`[MySQL] Gagal menutup koneksi: ${closeError.message}`);
  }).finally(() => {
    process.exitCode = 1;
  });
});
