ALTER TABLE app_state DROP CONSTRAINT app_state_key_check;
ALTER TABLE app_state
  ADD CONSTRAINT app_state_key_check
  CHECK (`key` IN ('berita', 'komentar', 'site-settings', 'dokumentasi'));

ALTER TABLE app_state DROP CONSTRAINT app_state_value_shape;
ALTER TABLE app_state
  ADD CONSTRAINT app_state_value_shape
  CHECK (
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
      OR (`key` = 'dokumentasi' AND JSON_TYPE(value) = 'ARRAY')
    )
  );

INSERT IGNORE INTO app_state (`key`, value)
VALUES ('dokumentasi', '[]');
