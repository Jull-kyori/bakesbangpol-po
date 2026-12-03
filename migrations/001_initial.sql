CREATE TABLE app_state (
  `key` VARCHAR(64) PRIMARY KEY,
  value LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT app_state_key_check CHECK (`key` IN ('berita', 'komentar', 'site-settings')),
  CONSTRAINT app_state_value_shape CHECK (
    JSON_VALID(value)
    AND (
      (`key` = 'berita' AND JSON_TYPE(value) = 'ARRAY')
      OR (
        `key` = 'komentar'
        AND JSON_TYPE(value) = 'OBJECT'
        AND COALESCE(JSON_TYPE(JSON_EXTRACT(value, '$.comments')) = 'ARRAY', FALSE)
        AND COALESCE(JSON_TYPE(JSON_EXTRACT(value, '$.reactions')) = 'ARRAY', FALSE)
        AND COALESCE(JSON_TYPE(JSON_EXTRACT(value, '$.reports')) = 'ARRAY', FALSE)
      )
      OR (`key` = 'site-settings' AND JSON_TYPE(value) = 'OBJECT')
    )
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
