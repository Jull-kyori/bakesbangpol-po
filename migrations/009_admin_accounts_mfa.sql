CREATE TABLE admin_users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  username VARCHAR(32) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret_enc VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  auth_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT admin_users_username_unique UNIQUE (username),
  CONSTRAINT admin_users_username_check CHECK (username REGEXP '^[A-Za-z0-9._-]{3,32}$'),
  CONSTRAINT admin_users_password_hash_check CHECK (CHAR_LENGTH(password_hash) BETWEEN 80 AND 255),
  CONSTRAINT admin_users_totp_secret_check CHECK (CHAR_LENGTH(totp_secret_enc) BETWEEN 40 AND 255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE admin_activity DROP CONSTRAINT admin_activity_actor_check;
ALTER TABLE admin_activity MODIFY actor VARCHAR(32) NOT NULL DEFAULT 'Admin';
ALTER TABLE admin_activity
  ADD CONSTRAINT admin_activity_actor_check
  CHECK (actor = 'Admin' OR actor = 'Tidak terautentikasi' OR actor REGEXP '^[A-Za-z0-9._-]{3,32}$');
