ALTER TABLE admin_users DROP CONSTRAINT admin_users_totp_secret_check;
ALTER TABLE admin_users
  DROP COLUMN totp_secret_enc,
  ADD COLUMN email VARCHAR(160) NULL AFTER username,
  ADD COLUMN failed_login_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER auth_version,
  ADD COLUMN locked_until DATETIME NULL DEFAULT NULL AFTER failed_login_count,
  ADD CONSTRAINT admin_users_email_unique UNIQUE (email),
  ADD CONSTRAINT admin_users_email_check CHECK (email IS NULL OR (CHAR_LENGTH(email) BETWEEN 5 AND 160 AND email LIKE '%_@_%._%'));

CREATE TABLE IF NOT EXISTS admin_otp_challenges (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX admin_otp_challenges_user_idx (user_id, created_at DESC),
  INDEX admin_otp_challenges_expires_idx (expires_at),
  CONSTRAINT admin_otp_challenges_user_fk
    FOREIGN KEY (user_id) REFERENCES admin_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
