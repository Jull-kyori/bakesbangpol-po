'use strict';
require('./load-env');

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { parseDatabaseConfig } = require('../lib/storage');

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib diatur sebelum menjalankan migrasi.');

const config = parseDatabaseConfig(process.env.DATABASE_URL);
if (!config.database) throw new Error('Nama database wajib ada di DATABASE_URL.');

async function main() {
  const bootstrap = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    connectTimeout: config.connectTimeout,
    charset: config.charset
  });
  try {
    await bootstrap.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await bootstrap.end();
  }

  const connection = await mysql.createConnection({
    ...config,
    multipleStatements: true
  });
  try {
    await connection.query("SET time_zone = '+00:00'");
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(32) PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    const directory = path.join(__dirname, '..', 'migrations');
    const files = fs.readdirSync(directory).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
    for (const file of files) {
      const version = file.slice(0, file.indexOf('_'));
      const [existing] = await connection.query(
        'SELECT 1 FROM schema_migrations WHERE version = ?',
        [version]
      );
      if (existing.length) continue;

      await connection.beginTransaction();
      try {
        await connection.query(fs.readFileSync(path.join(directory, file), 'utf8'));
        await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [version]);
        await connection.commit();
        process.stdout.write(`Applied ${file}\n`);
      } catch (error) {
        try {
          await connection.rollback();
        } catch {
          // DDL di MariaDB melakukan implicit commit; abaikan error rollback.
        }
        throw error;
      }
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`[Migrasi DB] ${error.message}`);
  process.exitCode = 1;
});
