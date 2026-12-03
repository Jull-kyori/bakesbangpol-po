UPDATE app_state
SET value = '[]',
    updated_at = NOW()
WHERE `key` = 'dokumentasi'
  AND JSON_SEARCH(value, 'one', 'berita-%', NULL, '$[*].id') IS NOT NULL;
