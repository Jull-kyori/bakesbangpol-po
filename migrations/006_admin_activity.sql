CREATE TABLE IF NOT EXISTS admin_activity (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor VARCHAR(32) NOT NULL DEFAULT 'Admin',
  action VARCHAR(80) NOT NULL,
  detail VARCHAR(200) NOT NULL DEFAULT '',
  outcome VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT admin_activity_actor_check CHECK (actor = 'Admin'),
  CONSTRAINT admin_activity_action_check CHECK (CHAR_LENGTH(action) BETWEEN 1 AND 80),
  CONSTRAINT admin_activity_detail_check CHECK (CHAR_LENGTH(detail) <= 200),
  CONSTRAINT admin_activity_outcome_check CHECK (outcome IN ('berhasil', 'gagal'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX admin_activity_created_at_idx
  ON admin_activity (created_at DESC, id DESC);
