'use strict';

const mysql = require('mysql2/promise');

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error('DATABASE_URL wajib diatur sebelum menjalankan situs.');

function parseDatabaseConfig(databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['mysql:', 'mariadb:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL harus menggunakan skema mysql:// untuk XAMPP/MariaDB.');
  }
  const database = url.pathname.replace(/^\//, '');
  return {
    host: url.hostname || '127.0.0.1',
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username || 'root'),
    password: decodeURIComponent(url.password || ''),
    database: database || undefined,
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 5000,
    timezone: 'Z',
    charset: 'utf8mb4'
  };
}

const dbConfig = parseDatabaseConfig(DATABASE_URL);
const pool = mysql.createPool(dbConfig);

pool.pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

function parseJsonValue(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function readState(keys) {
  const [rows] = await pool.query(
    'SELECT `key`, value FROM app_state WHERE `key` IN (?)',
    [keys]
  );
  const state = Object.fromEntries(rows.map((row) => [row.key, parseJsonValue(row.value)]));
  const missing = keys.filter((key) => !Object.hasOwn(state, key));
  if (missing.length) {
    const error = new Error(`Data ${missing.join(', ')} belum diimpor ke database MySQL/MariaDB.`);
    error.status = 503;
    throw error;
  }
  return state;
}

async function updateState(keys, update) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      'SELECT `key`, value FROM app_state WHERE `key` IN (?) ORDER BY `key` FOR UPDATE',
      [keys]
    );
    const state = Object.fromEntries(rows.map((row) => [row.key, parseJsonValue(row.value)]));
    const missing = keys.filter((key) => !Object.hasOwn(state, key));
    if (missing.length) {
      const error = new Error(`Data ${missing.join(', ')} belum diimpor ke database MySQL/MariaDB.`);
      error.status = 503;
      throw error;
    }
    const resultValue = update(state);
    for (const key of keys) {
      await connection.query(
        'UPDATE app_state SET value = ?, updated_at = NOW() WHERE `key` = ?',
        [JSON.stringify(state[key]), key]
      );
    }
    await connection.commit();
    return resultValue;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error(`[MySQL] Gagal membatalkan transaksi: ${rollbackError.message}`);
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function verifyState() {
  await readState(['berita', 'komentar', 'site-settings', 'dokumentasi', 'struktur']);
}

module.exports = { pool, dbConfig, parseDatabaseConfig, readState, updateState, verifyState };
