CREATE TABLE IF NOT EXISTS traffic_page_views (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  visitor_id CHAR(36) NOT NULL,
  page_path VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT traffic_page_views_path_check CHECK (
    page_path IN ('/', '/berita.html', '/berita-detail.html', '/aspirasi.html', '/kebijakan.html')
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX traffic_page_views_created_at_idx
  ON traffic_page_views (created_at DESC);
CREATE INDEX traffic_page_views_path_created_at_idx
  ON traffic_page_views (page_path, created_at DESC);

ALTER TABLE admin_activity DROP CONSTRAINT admin_activity_actor_check;
ALTER TABLE admin_activity
  ADD CONSTRAINT admin_activity_actor_check
  CHECK (actor IN ('Admin', 'Tidak terautentikasi'));
